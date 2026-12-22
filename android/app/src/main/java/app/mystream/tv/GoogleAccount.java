// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import android.util.Log;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.EnumMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Conta Google na TV, sem teclado: "OAuth 2.0 para TVs e dispositivos de entrada limitada".
 *
 *   1. a TV pede um código (device/code) e mostra o QR code de google.com/device + o código;
 *   2. o usuário abre no celular, digita o código e autoriza;
 *   3. a TV consulta o token a cada `interval` segundos até a autorização chegar.
 *
 * Escopos: openid/email/profile (nome e foto nos Ajustes) e drive.appdata — uma pasta OCULTA do
 * Google Drive da própria pessoa, que só este app enxerga. É lá que fica o arquivo de
 * sincronização (filmes/séries vistos, progresso, "Assistir mais tarde"). Sem servidor nosso.
 *
 * O client_id/secret vêm do build (android/google.properties ou variáveis de ambiente
 * GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET): tipo "TVs and Limited Input devices" no Google Cloud.
 */
final class GoogleAccount {
    private static final String TAG = "MyStreamGoogle";
    private static final String DEVICE_CODE_URL = "https://oauth2.googleapis.com/device/code";
    private static final String TOKEN_URL = "https://oauth2.googleapis.com/token";
    private static final String REVOKE_URL = "https://oauth2.googleapis.com/revoke";
    private static final String DRIVE_FILES = "https://www.googleapis.com/drive/v3/files";
    private static final String DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
    private static final String SCOPES = "openid email profile https://www.googleapis.com/auth/drive.appdata";
    static final String SYNC_FILE = "mystream-sync.json";

    private static GoogleAccount instance;

    private final Context context;
    private final SharedPreferences prefs;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    // login em andamento (só em memória)
    private volatile String state = "signedOut"; // signedOut | pending | signedIn | error | unconfigured
    private volatile String userCode;
    private volatile String verificationUrl;
    private volatile long expiresAt;
    private volatile String error;
    // para a tela de login decidir sozinha: expired (gera outro código), network (tenta de novo),
    // denied (espera o usuário), revoked (pede login de novo)
    private volatile String errorCode;
    private volatile int loginGeneration;

    private volatile String accessToken;
    private volatile long accessExpiresAt;

    private GoogleAccount(Context context) {
        this.context = context.getApplicationContext();
        this.prefs = this.context.getSharedPreferences("mystream.google", Context.MODE_PRIVATE);
        if (!configured()) state = "unconfigured";
        else if (prefs.getString("refreshToken", null) != null) state = "signedIn";
    }

    static synchronized GoogleAccount get(Context context) {
        if (instance == null) instance = new GoogleAccount(context);
        return instance;
    }

    private static boolean configured() {
        return BuildConfig.GOOGLE_CLIENT_ID != null && !BuildConfig.GOOGLE_CLIENT_ID.isEmpty();
    }

    // ---------------------------------------------------------------- estado para a página

    String statusJson() {
        try {
            JSONObject status = new JSONObject()
                    .put("state", state)
                    .put("email", prefs.getString("email", ""))
                    .put("name", prefs.getString("name", ""))
                    .put("picture", prefs.getString("picture", ""))
                    .put("lastSyncAt", prefs.getLong("lastSyncAt", 0));
            if ("pending".equals(state)) {
                status.put("userCode", userCode)
                        .put("verificationUrl", verificationUrl)
                        .put("expiresAt", expiresAt)
                        .put("qr", qrRows(verificationUrl));
            }
            if (error != null) status.put("error", error).put("errorCode", errorCode == null ? "" : errorCode);
            return status.toString();
        } catch (JSONException bad) {
            return "{\"state\":\"error\"}";
        }
    }

    void markSynced() {
        prefs.edit().putLong("lastSyncAt", System.currentTimeMillis()).apply();
    }

    // ---------------------------------------------------------------- login (device flow)

    void startLogin() {
        if (!configured()) {
            state = "unconfigured";
            return;
        }
        final int generation = ++loginGeneration;
        error = null;
        errorCode = null;
        state = "pending";
        userCode = null;
        worker.execute(() -> {
            try {
                JSONObject codes = postForm(DEVICE_CODE_URL, "client_id=" + enc(BuildConfig.GOOGLE_CLIENT_ID) + "&scope=" + enc(SCOPES));
                if (generation != loginGeneration) return; // a pessoa desistiu ("Agora não")
                if (codes.has("error")) {
                    // ID de cliente errado, apagado ou do tipo errado: tentar de novo não resolve
                    Log.e(TAG, "login recusado pelo Google: " + codes);
                    state = "error";
                    errorCode = "config";
                    error = "O login do Google não está configurado certo neste app. Dá para usar sem conta.";
                    return;
                }
                userCode = codes.getString("user_code");
                // a resposta do Google usa "verification_url" (a RFC 8628 chama de verification_uri)
                verificationUrl = codes.optString("verification_url", codes.optString("verification_uri", "https://www.google.com/device"));
                expiresAt = System.currentTimeMillis() + codes.optLong("expires_in", 1800) * 1000L;
                poll(generation, codes.getString("device_code"), Math.max(5, codes.optInt("interval", 5)));
            } catch (IOException | JSONException failure) {
                if (generation != loginGeneration) return;
                Log.w(TAG, "login: " + failure.getMessage());
                state = "error";
                errorCode = "network";
                error = "Sem conexão com o Google. Tentando de novo…";
            }
        });
    }

    void cancelLogin() {
        loginGeneration++;
        if ("pending".equals(state) || "error".equals(state)) {
            state = prefs.getString("refreshToken", null) != null ? "signedIn" : "signedOut";
        }
        error = null;
        errorCode = null;
    }

    private void poll(int generation, String deviceCode, int intervalSeconds) throws JSONException {
        int interval = intervalSeconds;
        while (generation == loginGeneration && System.currentTimeMillis() < expiresAt) {
            try {
                Thread.sleep(interval * 1000L);
            } catch (InterruptedException stop) {
                return;
            }
            if (generation != loginGeneration) return;
            JSONObject reply;
            try {
                reply = postForm(TOKEN_URL, "client_id=" + enc(BuildConfig.GOOGLE_CLIENT_ID)
                        + "&client_secret=" + enc(BuildConfig.GOOGLE_CLIENT_SECRET)
                        + "&device_code=" + enc(deviceCode)
                        + "&grant_type=" + enc("urn:ietf:params:oauth:grant-type:device_code"));
            } catch (IOException offline) {
                continue; // rede oscilou: tenta na próxima volta
            }
            String failure = reply.optString("error", "");
            if (failure.isEmpty()) {
                signedIn(reply);
                return;
            }
            switch (failure) {
                case "authorization_pending":
                    break;
                case "slow_down":
                    interval += 5;
                    break;
                case "access_denied":
                    state = "error";
                    errorCode = "denied";
                    error = "O acesso foi recusado no celular.";
                    return;
                default: // expired_token, invalid_grant…
                    state = "error";
                    errorCode = "expired";
                    error = "O código expirou. Gere outro.";
                    return;
            }
        }
        if (generation == loginGeneration && "pending".equals(state)) {
            state = "error";
            errorCode = "expired";
            error = "O código expirou. Gere outro.";
        }
    }

    private void signedIn(JSONObject tokens) throws JSONException {
        accessToken = tokens.getString("access_token");
        accessExpiresAt = System.currentTimeMillis() + (tokens.optLong("expires_in", 3600) - 60) * 1000L;
        SharedPreferences.Editor edit = prefs.edit().putString("refreshToken", tokens.getString("refresh_token"));
        JSONObject profile = idTokenPayload(tokens.optString("id_token", ""));
        edit.putString("email", profile.optString("email", ""))
                .putString("name", profile.optString("name", profile.optString("email", "")))
                .putString("picture", profile.optString("picture", ""))
                .apply();
        state = "signedIn";
        error = null;
        errorCode = null;
        Log.i(TAG, "conta conectada");
        MainActivity.dispatchEvent("mystream-google", "{\"event\":\"signedIn\"}");
    }

    /** Payload do id_token (JWT). Só lê nome/e-mail/foto para mostrar: não é usado para autenticar nada. */
    static JSONObject idTokenPayload(String jwt) {
        try {
            String[] parts = jwt.split("\\.");
            if (parts.length < 2) return new JSONObject();
            byte[] json = Base64.decode(parts[1], Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
            return new JSONObject(new String(json, StandardCharsets.UTF_8));
        } catch (IllegalArgumentException | JSONException bad) {
            return new JSONObject();
        }
    }

    void logout() {
        cancelLogin();
        final String refresh = prefs.getString("refreshToken", null);
        prefs.edit().clear().apply();
        accessToken = null;
        state = configured() ? "signedOut" : "unconfigured";
        MainActivity.dispatchEvent("mystream-google", "{\"event\":\"signedOut\"}");
        if (refresh != null) {
            worker.execute(() -> {
                try {
                    postForm(REVOKE_URL, "token=" + enc(refresh));
                } catch (IOException | JSONException ignored) {
                    // sem rede: o token some daqui de qualquer forma
                }
            });
        }
    }

    private synchronized String token() throws IOException {
        if (accessToken != null && System.currentTimeMillis() < accessExpiresAt) return accessToken;
        String refresh = prefs.getString("refreshToken", null);
        if (refresh == null) throw new IOException("sem conta");
        try {
            JSONObject reply = postForm(TOKEN_URL, "client_id=" + enc(BuildConfig.GOOGLE_CLIENT_ID)
                    + "&client_secret=" + enc(BuildConfig.GOOGLE_CLIENT_SECRET)
                    + "&refresh_token=" + enc(refresh) + "&grant_type=refresh_token");
            if (reply.has("error")) {
                if ("invalid_grant".equals(reply.optString("error"))) {
                    // acesso revogado em myaccount.google.com (ou app em "teste" por 7 dias)
                    prefs.edit().remove("refreshToken").apply();
                    state = "signedOut";
                    errorCode = "revoked";
                    error = "A conta foi desconectada. Entre de novo.";
                    MainActivity.dispatchEvent("mystream-google", "{\"event\":\"signedOut\"}");
                }
                throw new IOException(reply.optString("error"));
            }
            accessToken = reply.getString("access_token");
            accessExpiresAt = System.currentTimeMillis() + (reply.optLong("expires_in", 3600) - 60) * 1000L;
            return accessToken;
        } catch (JSONException bad) {
            throw new IOException(bad);
        }
    }

    // ---------------------------------------------------------------- Drive (pasta appData)

    /**
     * Conteúdo do arquivo de sincronização, ou "" SÓ se ele ainda não existe. Qualquer erro vira
     * exceção: a página entende "" como "nuvem vazia" e grava os dados desta TV por cima.
     */
    String download() throws IOException {
        for (int attempt = 0; ; attempt++) {
            String id = fileId();
            if (id == null) return "";
            HttpURLConnection connection = open(DRIVE_FILES + "/" + id + "?alt=media", "GET");
            try {
                int code = connection.getResponseCode();
                if (code == 404 && attempt == 0) {
                    // o id guardado não vale mais (arquivo recriado por outra TV): procura de novo
                    prefs.edit().remove("fileId").apply();
                    continue;
                }
                return readOk(connection);
            } finally {
                connection.disconnect();
            }
        }
    }

    /** Corpo da resposta; erro do Drive (401, 403 de cota, 5xx…) vira exceção. */
    private String readOk(HttpURLConnection connection) throws IOException {
        int code = connection.getResponseCode();
        String body = read(connection);
        if (code >= 200 && code < 300) return body;
        if (code == 401) accessToken = null; // a próxima chamada pega um token novo
        throw new IOException("Drive HTTP " + code + ": " + body);
    }

    void upload(String json) throws IOException {
        String id = fileId();
        byte[] body;
        HttpURLConnection connection;
        if (id != null) {
            // HttpURLConnection não tem PATCH: as APIs do Google aceitam o override
            connection = open(DRIVE_UPLOAD + "/" + id + "?uploadType=media", "POST");
            connection.setRequestProperty("X-HTTP-Method-Override", "PATCH");
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            body = json.getBytes(StandardCharsets.UTF_8);
        } else {
            String boundary = "mystream" + System.currentTimeMillis();
            connection = open(DRIVE_UPLOAD + "?uploadType=multipart", "POST");
            connection.setRequestProperty("Content-Type", "multipart/related; boundary=" + boundary);
            String meta = "{\"name\":\"" + SYNC_FILE + "\",\"parents\":[\"appDataFolder\"]}";
            body = ("--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + meta + "\r\n"
                    + "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + json + "\r\n"
                    + "--" + boundary + "--").getBytes(StandardCharsets.UTF_8);
        }
        connection.setDoOutput(true);
        try (OutputStream output = connection.getOutputStream()) {
            output.write(body);
        }
        try {
            readOk(connection);
        } finally {
            connection.disconnect();
        }
        markSynced();
    }

    private String fileId() throws IOException {
        String cached = prefs.getString("fileId", null);
        if (cached != null) return cached;
        String query = enc("name='" + SYNC_FILE + "' and trashed=false");
        HttpURLConnection connection = open(DRIVE_FILES + "?spaces=appDataFolder&fields=files(id)&orderBy=modifiedTime%20desc&q=" + query, "GET");
        try {
            JSONObject list = new JSONObject(readOk(connection));
            if (list.getJSONArray("files").length() == 0) return null;
            String id = list.getJSONArray("files").getJSONObject(0).getString("id");
            prefs.edit().putString("fileId", id).apply();
            return id;
        } catch (JSONException bad) {
            throw new IOException(bad);
        } finally {
            connection.disconnect();
        }
    }

    private HttpURLConnection open(String url, String method) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(8000);
        connection.setReadTimeout(15000);
        connection.setRequestMethod(method);
        connection.setRequestProperty("Authorization", "Bearer " + token());
        return connection;
    }

    /** Executa o trabalho de rede fora da thread da ponte e avisa a página no fim. */
    void runAsync(String requestId, Task task) {
        worker.execute(() -> {
            JSONObject detail = new JSONObject();
            try {
                detail.put("id", requestId);
                try {
                    detail.put("ok", true).put("data", task.run());
                } catch (IOException failure) {
                    if (failure.getMessage() != null && failure.getMessage().startsWith("Drive HTTP 404")) prefs.edit().remove("fileId").apply();
                    detail.put("ok", false).put("error", String.valueOf(failure.getMessage()));
                }
            } catch (JSONException ignored) {
                // não acontece com estes valores
            }
            MainActivity.dispatchEvent("mystream-google", detail.toString());
        });
    }

    interface Task {
        String run() throws IOException;
    }

    // ---------------------------------------------------------------- QR code

    /** Matriz do QR code como linhas de "0"/"1" (a página desenha em SVG). */
    static org.json.JSONArray qrRows(String text) {
        org.json.JSONArray rows = new org.json.JSONArray();
        if (text == null || text.isEmpty()) return rows;
        try {
            Map<EncodeHintType, Object> hints = new EnumMap<>(EncodeHintType.class);
            hints.put(EncodeHintType.MARGIN, 1);
            hints.put(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M);
            BitMatrix matrix = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, hints);
            for (int y = 0; y < matrix.getHeight(); y++) {
                StringBuilder row = new StringBuilder(matrix.getWidth());
                for (int x = 0; x < matrix.getWidth(); x++) row.append(matrix.get(x, y) ? '1' : '0');
                rows.put(row.toString());
            }
        } catch (WriterException failure) {
            Log.w(TAG, "QR: " + failure.getMessage());
        }
        return rows;
    }

    // ---------------------------------------------------------------- HTTP

    private static JSONObject postForm(String url, String form) throws IOException, JSONException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(8000);
        connection.setReadTimeout(15000);
        connection.setRequestMethod("POST");
        connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
        connection.setDoOutput(true);
        try (OutputStream output = connection.getOutputStream()) {
            output.write(form.getBytes(StandardCharsets.UTF_8));
        }
        try {
            String body = read(connection);
            return body.isEmpty() ? new JSONObject() : new JSONObject(body);
        } finally {
            connection.disconnect();
        }
    }

    /** Corpo da resposta, inclusive de erro (o Google explica o erro em JSON). */
    private static String read(HttpURLConnection connection) throws IOException {
        int code = connection.getResponseCode();
        InputStream input = code >= 400 ? connection.getErrorStream() : connection.getInputStream();
        if (input == null) return "";
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[16 * 1024];
        int read;
        try (InputStream stream = input) {
            while ((read = stream.read(chunk)) != -1) buffer.write(chunk, 0, read);
        }
        return buffer.toString("UTF-8");
    }

    private static String enc(String value) {
        try {
            return URLEncoder.encode(value, "UTF-8");
        } catch (java.io.UnsupportedEncodingException impossible) {
            return value;
        }
    }
}
