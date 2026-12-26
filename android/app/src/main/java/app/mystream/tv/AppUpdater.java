// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import androidx.core.content.FileProvider;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Atualização automática pelo GitHub Releases (o mesmo lugar de onde o MyStream.apk é baixado).
 *
 *   check()   — pergunta a última Release; se a versão for maior que a instalada, fica "available";
 *   install() — baixa o MyStream.apk (mostrando o progresso) e abre o instalador do Android.
 *
 * O Android só instala por cima se o APK novo tiver a MESMA assinatura (keystore do Release).
 * No Android 8+ a TV pede, uma vez, para permitir "instalar apps desconhecidos" do MyStream.
 */
final class AppUpdater {
    private static final String TAG = "MyStreamUpdate";
    private static final long CHECK_EVERY_MS = 6L * 60 * 60 * 1000;
    private static final String ASSET = "MyStream.apk";

    private static AppUpdater instance;

    private final Context context;
    private final SharedPreferences prefs;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    // idle | checking | upToDate | available | downloading | ready | error
    private volatile String state = "idle";
    private volatile String latest;
    private volatile String notes = "";
    private volatile String apkUrl;
    private volatile long apkSize;
    private volatile int progress; // 0–100
    private volatile String error;
    // onde deu erro: "check" (silencioso) ou "install" (a pessoa pediu: a tela mostra)
    private volatile String failedAt;

    private AppUpdater(Context context) {
        this.context = context.getApplicationContext();
        this.prefs = this.context.getSharedPreferences("mystream.update", Context.MODE_PRIVATE);
        // o que a última verificação achou continua valendo até a próxima
        latest = prefs.getString("latest", null);
        apkUrl = prefs.getString("apkUrl", null);
        apkSize = prefs.getLong("apkSize", 0);
        notes = prefs.getString("notes", "");
        if (installable()) state = "available";
    }

    static synchronized AppUpdater get(Context context) {
        if (instance == null) instance = new AppUpdater(context);
        return instance;
    }

    /** "1.10.0" > "1.9.3"; aceita "v" na frente e ignora sufixos ("-beta"). */
    static boolean isNewer(String candidate, String current) {
        int[] a = parts(candidate);
        int[] b = parts(current);
        for (int i = 0; i < 3; i++) {
            if (a[i] != b[i]) return a[i] > b[i];
        }
        return false;
    }

    /** A última Release tem APK e é mais nova que a instalada? */
    private boolean installable() {
        return apkUrl != null && isNewer(latest, BuildConfig.VERSION_NAME);
    }

    private static int[] parts(String version) {
        int[] out = new int[3];
        String clean = version == null ? "" : version.trim().replaceFirst("^[vV]", "").split("[-+ ]")[0];
        String[] pieces = clean.split("\\.");
        for (int i = 0; i < 3 && i < pieces.length; i++) {
            try {
                out[i] = Integer.parseInt(pieces[i].replaceAll("\\D", ""));
            } catch (NumberFormatException ignored) {
                out[i] = 0;
            }
        }
        return out;
    }

    String statusJson() {
        try {
            JSONObject status = new JSONObject()
                    .put("state", state)
                    .put("current", BuildConfig.VERSION_NAME)
                    .put("latest", latest == null ? JSONObject.NULL : latest)
                    .put("newer", installable())
                    .put("notes", notes)
                    .put("progress", progress)
                    .put("lastCheckAt", prefs.getLong("lastCheckAt", 0));
            if (error != null) status.put("error", error).put("failedAt", failedAt);
            return status.toString();
        } catch (JSONException bad) {
            return "{\"state\":\"error\"}";
        }
    }

    /** @param force ignora o intervalo de 6 h (botão "Procurar atualização") */
    void check(boolean force) {
        if ("checking".equals(state) || "downloading".equals(state)) return;
        long last = prefs.getLong("lastCheckAt", 0);
        if (!force && System.currentTimeMillis() - last < CHECK_EVERY_MS) return;
        state = "checking";
        error = null;
        worker.execute(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL("https://api.github.com/repos/" + BuildConfig.UPDATE_REPO + "/releases/latest").openConnection();
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(15000);
                connection.setRequestProperty("Accept", "application/vnd.github+json");
                connection.setRequestProperty("User-Agent", "MyStream-TV/" + BuildConfig.VERSION_NAME);
                if (connection.getResponseCode() != 200) throw new IOException("GitHub HTTP " + connection.getResponseCode());
                JSONObject release = new JSONObject(readAll(connection.getInputStream()));
                String tag = release.optString("tag_name", "");
                String url = null;
                long size = 0;
                JSONArray assets = release.optJSONArray("assets");
                for (int i = 0; assets != null && i < assets.length(); i++) {
                    JSONObject asset = assets.getJSONObject(i);
                    if (ASSET.equals(asset.optString("name"))) {
                        url = asset.optString("browser_download_url", null);
                        size = asset.optLong("size", 0);
                    }
                }
                latest = tag.replaceFirst("^[vV]", "");
                notes = release.optString("body", "");
                if (notes.length() > 600) notes = notes.substring(0, 600) + "…";
                apkUrl = url;
                apkSize = size;
                prefs.edit().putLong("lastCheckAt", System.currentTimeMillis()).putString("latest", latest)
                        .putString("apkUrl", url).putLong("apkSize", size).putString("notes", notes).apply();
                state = installable() ? "available" : "upToDate";
                Log.i(TAG, "instalada " + BuildConfig.VERSION_NAME + ", última " + latest + " → " + state);
                if ("available".equals(state)) MainActivity.dispatchEvent("mystream-update", "{\"event\":\"available\"}");
            } catch (IOException | JSONException failure) {
                Log.w(TAG, "verificação: " + failure.getMessage());
                failedAt = "check";
                // uma versão nova que já tinha sido achada continua podendo ser instalada
                error = installable() ? null : "Não deu para procurar atualização agora. Confira a internet da TV e tente de novo.";
                state = error == null ? "available" : "error";
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    /** Baixa o APK novo e abre o instalador. */
    void install() {
        if (!"available".equals(state) && !"error".equals(state) && !"ready".equals(state)) return;
        // nunca uma versão igual ou mais antiga: o Android recusaria a instalação
        if (!installable()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.getPackageManager().canRequestPackageInstalls()) {
            // 1ª vez: a TV precisa liberar "instalar apps desconhecidos" para o MyStream
            openUnknownSourcesSettings();
            return;
        }
        File target = apkFile();
        if ("ready".equals(state) && target.exists()) {
            openInstaller(target);
            return;
        }
        state = "downloading";
        progress = 0;
        error = null;
        worker.execute(() -> {
            try {
                download(apkUrl, target);
                state = "ready";
                progress = 100;
                openInstaller(target);
            } catch (IOException failure) {
                Log.w(TAG, "download: " + failure.getMessage());
                target.delete();
                failedAt = "install";
                state = "error";
                error = "O download falhou. Tente de novo.";
            }
        });
    }

    private File apkFile() {
        File folder = new File(context.getCacheDir(), "updates");
        folder.mkdirs();
        return new File(folder, ASSET);
    }

    private void download(String url, File target) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setInstanceFollowRedirects(true); // o GitHub redireciona para o armazenamento
        connection.setConnectTimeout(10000);
        connection.setReadTimeout(30000);
        connection.setRequestProperty("User-Agent", "MyStream-TV/" + BuildConfig.VERSION_NAME);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("HTTP " + connection.getResponseCode());
            long total = apkSize > 0 ? apkSize : connection.getContentLength();
            long done = 0;
            try (InputStream input = connection.getInputStream(); OutputStream output = new FileOutputStream(target)) {
                byte[] buffer = new byte[64 * 1024];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    output.write(buffer, 0, read);
                    done += read;
                    if (total > 0) progress = (int) Math.min(99, done * 100 / total);
                }
            }
            if (apkSize > 0 && target.length() != apkSize) throw new IOException("tamanho diferente do esperado");
        } finally {
            connection.disconnect();
        }
    }

    private void openInstaller(File apk) {
        Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".updates", apk);
        Intent intent = new Intent(Intent.ACTION_INSTALL_PACKAGE)
                .setData(uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true);
        try {
            context.startActivity(intent);
        } catch (ActivityNotFoundException missing) {
            failedAt = "install";
            state = "error";
            error = "Esta TV não abriu o instalador. Use o script install-tv do repositório.";
        }
    }

    private void openUnknownSourcesSettings() {
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.getPackageName()))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            failedAt = "install";
            error = "Permita \"Instalar apps desconhecidos\" para o MyStream e toque em Atualizar de novo.";
        } catch (ActivityNotFoundException missing) {
            failedAt = "install";
            state = "error";
            error = "Libere \"Fontes desconhecidas\" para o MyStream nas configurações da TV (Segurança) e tente de novo.";
        }
    }

    private static String readAll(InputStream input) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[16 * 1024];
        int read;
        try (InputStream stream = input) {
            while ((read = stream.read(chunk)) != -1) buffer.write(chunk, 0, read);
        }
        return buffer.toString("UTF-8");
    }
}
