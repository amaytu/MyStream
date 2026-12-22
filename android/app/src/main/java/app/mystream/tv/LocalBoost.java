// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.util.Log;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Ponte para o "MyStream PC Boost" (servidor pessoal no computador, pasta boost-server/).
 *
 * O core do app instala um add-on FIXO em http://127.0.0.1:11471/manifest.json — este proxy.
 * Ele descobre o PC na rede por mDNS (_mystream._tcp, o IP pode mudar à vontade) e repassa os
 * pedidos de streams. Com o PC desligado ou fora da rede, responde {"streams":[]} na hora: o core
 * nunca espera um add-on morto e os add-ons públicos seguem normais (fallback silencioso).
 *
 * Modos (Ajustes > PC Boost):
 *   auto   — usa o primeiro PC que responder na rede (padrão, zero configuração);
 *   linked — o usuário vinculou um PC pelo nome: só ele é usado, mesmo que o IP mude;
 *   manual — endereço digitado (rede que bloqueia mDNS).
 *
 * Pareamento: o PC só atende quem tem a chave dele. Na 1ª vez a pessoa digita nos Ajustes o código
 * que aparece no PC (pair) e a TV guarda a chave. Antes de mandar a chave ou os add-ons, a TV
 * confere que o PC a conhece (HMAC do /health): outro aparelho com o mesmo nome não passa.
 *
 * Tempos: conexão com o PC 1000 ms · resposta 7000 ms · saúde a cada 20 s (5 s com os Ajustes
 * abertos, para o sinal de "conectado" reagir rápido).
 */
final class LocalBoost {
    private static final String TAG = "MyStreamBoost";
    static final int PROXY_PORT = 11471;
    private static final String SERVICE_TYPE = "_mystream._tcp.";
    private static final int CONNECT_TIMEOUT_MS = 1000;
    private static final int HEALTH_READ_TIMEOUT_MS = 1500;
    private static final int STREAM_READ_TIMEOUT_MS = 7000;
    private static final long HEALTH_EVERY_S = 20;
    private static final long RETRY_AFTER_FAIL_MS = 10_000;
    private static final String EMPTY = "{\"streams\":[]}";
    private static final String MANIFEST = "{\"id\":\"community.mystream.boost\",\"version\":\"1.2.0\","
            + "\"name\":\"MyStream PC\",\"description\":\"Seus arquivos e torrents do PC, pela rede local.\","
            + "\"resources\":[\"stream\"],\"types\":[\"movie\",\"series\",\"anime\"],\"idPrefixes\":[\"tt\",\"kitsu\"],\"catalogs\":[],"
            + "\"behaviorHints\":{\"configurable\":false,\"configurationRequired\":false}}";

    static final String MODE_AUTO = "auto";
    static final String MODE_LINKED = "linked";
    static final String MODE_MANUAL = "manual";

    private static LocalBoost instance;

    private final Context context;
    private final SharedPreferences prefs;
    private final ExecutorService workers = Executors.newFixedThreadPool(4);
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor();
    private final ArrayDeque<NsdServiceInfo> toResolve = new ArrayDeque<>();
    // PCs vistos na rede nesta sessão: nome -> endereço (e se respondeu)
    private final Map<String, String> found = new LinkedHashMap<>();
    private final Map<String, Boolean> foundOnline = new LinkedHashMap<>();
    private NsdManager nsd;
    private NsdManager.DiscoveryListener discovery;
    private WifiManager.MulticastLock multicastLock;
    private ServerSocket proxy;
    private boolean resolving;

    private volatile String server; // ex.: http://192.168.0.10:7000
    private volatile String serverName;
    private volatile boolean online;
    private volatile boolean checking;
    // o PC respondeu, mas falta digitar o código dele
    private volatile boolean needsPairing;
    // PC antigo, sem pareamento: precisa ser atualizado
    private volatile boolean outdated;
    private volatile String pairError;
    private volatile long lastFailAt;
    private volatile String token; // chave do PC atual, já conferida (null = não pareado/offline)
    private volatile String health = "{}"; // última resposta do /health do PC
    private volatile String upstreams = "[]"; // add-ons de torrent instalados nesta TV
    private volatile String upstreamsSentTo;
    private volatile long fastUntil;

    private LocalBoost(Context context) {
        this.context = context.getApplicationContext();
        this.prefs = this.context.getSharedPreferences("mystream.boost", Context.MODE_PRIVATE);
        // último PC conhecido: já tenta antes do mDNS responder (abre o app mais rápido)
        this.server = MODE_MANUAL.equals(mode()) ? prefs.getString("manual", null) : prefs.getString("server", null);
        this.serverName = MODE_MANUAL.equals(mode()) ? null : prefs.getString("serverName", null);
    }

    static synchronized LocalBoost get(Context context) {
        if (instance == null) instance = new LocalBoost(context);
        return instance;
    }

    synchronized void start() {
        if (proxy != null) return;
        workers.execute(this::serveProxy);
        scheduler.scheduleWithFixedDelay(this::tick, 0, 5, TimeUnit.SECONDS);
        startDiscovery();
    }

    synchronized void stop() {
        stopDiscovery();
        scheduler.shutdownNow();
        workers.shutdownNow();
        try {
            if (proxy != null) proxy.close();
        } catch (IOException ignored) {
            // fechando
        }
        proxy = null;
        instance = null;
    }

    /** Agenda fora da thread atual; com o app fechando, não faz nada. */
    private void run(Runnable task) {
        try {
            scheduler.execute(task);
        } catch (RejectedExecutionException closing) {
            Log.d(TAG, "app fechando");
        }
    }

    private String mode() {
        return prefs.getString("mode", MODE_AUTO);
    }

    // ---------------------------------------------------------------- ações dos Ajustes

    /** Vincula um PC achado na rede (pelo nome: continua valendo se o IP mudar). */
    void link(String name, String url) {
        prefs.edit().putString("mode", MODE_LINKED).putString("linkedName", name)
                .putString("server", url).putString("serverName", name).remove("manual").apply();
        server = url;
        serverName = name;
        online = false;
        token = null;
        needsPairing = false;
        outdated = false;
        pairError = null;
        run(this::checkHealth);
    }

    /** Endereço digitado (ex.: 192.168.0.10:7000). Vazio volta para o modo automático. */
    void setManualServer(String url) {
        if (url == null || url.trim().isEmpty()) {
            unlink();
            return;
        }
        String clean = url.trim().replaceAll("/+$", "").replaceAll("/manifest\\.json$", "");
        if (!clean.startsWith("http")) clean = "http://" + clean;
        if (!clean.matches("https?://[^/]+:\\d+")) clean = clean + ":7000"; // porta padrão do servidor
        prefs.edit().putString("mode", MODE_MANUAL).putString("manual", clean).remove("linkedName").apply();
        server = clean;
        serverName = null;
        online = false;
        token = null;
        needsPairing = false;
        outdated = false;
        pairError = null;
        run(this::checkHealth);
    }

    /** Código de 6 dígitos mostrado no PC: troca pela chave dele e guarda. */
    void pair(String code) {
        final String current = server;
        if (current == null || code == null) return;
        pairError = null;
        checking = true;
        run(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(current + "/pair").openConnection();
                connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
                connection.setReadTimeout(3000);
                connection.setRequestMethod("POST");
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setDoOutput(true);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(new org.json.JSONObject().put("code", code.trim()).toString().getBytes(StandardCharsets.UTF_8));
                }
                int status = connection.getResponseCode();
                if (status == 200) {
                    org.json.JSONObject reply = new org.json.JSONObject(readAll(connection.getInputStream()));
                    prefs.edit().putString("token." + reply.getString("id"), reply.getString("token")).apply();
                } else {
                    pairError = status == 429 ? "locked" : status == 403 ? "wrong" : "failed";
                }
            } catch (IOException | org.json.JSONException error) {
                pairError = "failed";
            } finally {
                if (connection != null) connection.disconnect();
            }
            checkHealth();
        });
    }

    /** Volta ao automático: usa qualquer PC com o MyStream PC Boost na rede. */
    void unlink() {
        prefs.edit().putString("mode", MODE_AUTO).remove("linkedName").remove("manual").apply();
        rescan();
    }

    /** Procura de novo na rede (lista dos Ajustes). */
    void rescan() {
        synchronized (found) {
            found.clear();
            foundOnline.clear();
        }
        stopDiscovery();
        startDiscovery();
        run(this::checkHealth);
    }

    /** Ajustes abertos: verifica a cada 5 s por 2 min (o sinal de conectado reage rápido). */
    void watchClosely() {
        fastUntil = System.currentTimeMillis() + 120_000;
    }

    /** Add-ons de torrent instalados na TV (JSON array de URLs de manifest): o PC passa eles na frente. */
    void setUpstreams(String json) {
        if (json == null || json.equals(upstreams)) return;
        upstreams = json;
        upstreamsSentTo = null;
        if (online) run(this::pushUpstreams);
    }

    String statusJson() {
        try {
            org.json.JSONArray list = new org.json.JSONArray();
            synchronized (found) {
                for (Map.Entry<String, String> item : found.entrySet()) {
                    list.put(new org.json.JSONObject()
                            .put("name", item.getKey())
                            .put("url", item.getValue())
                            .put("online", Boolean.TRUE.equals(foundOnline.get(item.getKey()))));
                }
            }
            org.json.JSONObject info;
            try {
                info = new org.json.JSONObject(health);
            } catch (org.json.JSONException bad) {
                info = new org.json.JSONObject();
            }
            return new org.json.JSONObject()
                    .put("mode", mode())
                    .put("server", server == null ? org.json.JSONObject.NULL : server)
                    .put("name", serverName == null ? org.json.JSONObject.NULL : serverName)
                    .put("linkedName", prefs.getString("linkedName", null) == null ? org.json.JSONObject.NULL : prefs.getString("linkedName", null))
                    .put("online", online)
                    .put("checking", checking)
                    .put("needsPairing", needsPairing)
                    .put("outdated", outdated)
                    .put("pairError", pairError == null ? org.json.JSONObject.NULL : pairError)
                    .put("library", info.optInt("library", 0))
                    .put("version", info.optString("version", ""))
                    .put("found", list)
                    .toString();
        } catch (org.json.JSONException error) {
            return "{}";
        }
    }

    // ---------------------------------------------------------------- descoberta (mDNS / NSD)

    private synchronized void startDiscovery() {
        try {
            WifiManager wifi = (WifiManager) context.getSystemService(Context.WIFI_SERVICE);
            if (wifi != null && multicastLock == null) {
                // alguns chips Wi-Fi de TV descartam multicast sem este lock
                multicastLock = wifi.createMulticastLock("mystream-mdns");
                multicastLock.setReferenceCounted(false);
            }
            if (multicastLock != null && !multicastLock.isHeld()) multicastLock.acquire();
            nsd = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
            // listener novo a cada busca (o Android recusa reaproveitar um listener ativo)
            discovery = new NsdManager.DiscoveryListener() {
                @Override public void onDiscoveryStarted(String type) { Log.d(TAG, "procurando o PC na rede"); }
                @Override public void onDiscoveryStopped(String type) { }
                @Override public void onStartDiscoveryFailed(String type, int code) { Log.w(TAG, "mDNS falhou: " + code); }
                @Override public void onStopDiscoveryFailed(String type, int code) { }
                @Override public void onServiceLost(NsdServiceInfo info) { }
                @Override public void onServiceFound(NsdServiceInfo info) { enqueueResolve(info); }
            };
            nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discovery);
        } catch (RuntimeException error) {
            Log.w(TAG, "mDNS indisponível; usando só o último endereço conhecido", error);
        }
    }

    private synchronized void stopDiscovery() {
        try {
            if (nsd != null && discovery != null) nsd.stopServiceDiscovery(discovery);
        } catch (RuntimeException ignored) {
            // já parado
        }
        discovery = null;
        if (multicastLock != null && multicastLock.isHeld()) multicastLock.release();
    }

    // Android < 14 só resolve um serviço por vez: fila
    private synchronized void enqueueResolve(NsdServiceInfo info) {
        toResolve.add(info);
        if (!resolving) resolveNext();
    }

    private synchronized void resolveNext() {
        NsdServiceInfo next = toResolve.poll();
        resolving = next != null;
        if (next == null || nsd == null) return;
        nsd.resolveService(next, new NsdManager.ResolveListener() {
            @Override
            public void onResolveFailed(NsdServiceInfo info, int code) {
                resolveNext();
            }

            @Override
            public void onServiceResolved(NsdServiceInfo info) {
                InetAddress host = info.getHost();
                if (host != null) {
                    String address = host.getHostAddress();
                    if (address != null && address.contains(":")) address = "[" + address + "]";
                    String candidate = "http://" + address + ":" + info.getPort();
                    String name = info.getServiceName();
                    run(() -> onFound(name, candidate));
                }
                resolveNext();
            }
        });
    }

    private void onFound(String name, String url) {
        Health answer = askHealth(url);
        boolean ok = answer != null;
        synchronized (found) {
            found.put(name, url);
            foundOnline.put(name, ok);
        }
        if (!ok) return;
        String mode = mode();
        if (MODE_MANUAL.equals(mode)) return; // endereço digitado manda
        if (MODE_LINKED.equals(mode) && !name.equals(prefs.getString("linkedName", null))) return;
        // automático: fica com o PC atual enquanto ele responde (não pula de um PC para outro)
        if (MODE_AUTO.equals(mode) && online && serverName != null && !serverName.equals(name)) return;
        // e não troca o PC já pareado (agora desligado) por um que nunca foi pareado
        if (MODE_AUTO.equals(mode) && answer.token == null && server != null && !name.equals(serverName) && prefs.getBoolean("paired", false)) return;
        server = url;
        serverName = name;
        prefs.edit().putString("server", url).putString("serverName", name).apply();
        Log.i(TAG, "PC: " + name + " em " + url);
        checkHealth();
    }

    // ---------------------------------------------------------------- saúde

    private long lastHealthAt;

    private void tick() {
        long now = System.currentTimeMillis();
        long every = now < fastUntil ? 5_000 : HEALTH_EVERY_S * 1000;
        if (now - lastHealthAt >= every) checkHealth();
    }

    private void checkHealth() {
        lastHealthAt = System.currentTimeMillis();
        String current = server;
        if (current == null) {
            online = false;
            return;
        }
        checking = true;
        Health answer = askHealth(current);
        String body = answer != null && answer.token != null ? fullHealth(current, answer.token) : null;
        checking = false;
        if (!current.equals(server)) return; // trocou de PC no meio
        needsPairing = answer != null && answer.token == null && !answer.outdated;
        outdated = answer != null && answer.outdated;
        boolean ok = body != null;
        token = ok ? answer.token : null;
        if (ok) {
            pairError = null;
            if (!prefs.getBoolean("paired", false)) prefs.edit().putBoolean("paired", true).apply();
        }
        if (ok != online) Log.i(TAG, ok ? "PC online: " + current : "PC offline: " + current);
        online = ok;
        if (ok) {
            health = body;
            if (!current.equals(upstreamsSentTo)) pushUpstreams();
        } else {
            lastFailAt = System.currentTimeMillis();
        }
    }

    /** Resposta do /health: token só vem se o PC provou que conhece a chave guardada. */
    private static final class Health {
        String token;
        boolean outdated;
    }

    /** @return null se o PC não respondeu */
    private Health askHealth(String base) {
        byte[] random = new byte[16];
        new SecureRandom().nextBytes(random);
        String nonce = hex(random);
        String body = get(base + "/health?nonce=" + nonce, null);
        if (body == null) return null;
        Health health = new Health();
        try {
            org.json.JSONObject reply = new org.json.JSONObject(body);
            String id = reply.optString("id", "");
            health.outdated = id.isEmpty();
            String saved = prefs.getString("token." + id, null);
            if (saved != null && proof(saved, nonce).equals(reply.optString("proof", ""))) health.token = saved;
            return health;
        } catch (org.json.JSONException notBoost) {
            return null; // outro servidor nessa porta
        }
    }

    private static String fullHealth(String base, String token) {
        return get(base + "/health", token);
    }

    /** HMAC-SHA256(chave, nonce) em hexadecimal: o mesmo cálculo de boost-server/src/pairing.js. */
    static String proof(String token, String nonce) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(token.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return hex(mac.doFinal(nonce.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) out.append(Character.forDigit((value >> 4) & 15, 16)).append(Character.forDigit(value & 15, 16));
        return out.toString();
    }

    private static String get(String url, String token) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(HEALTH_READ_TIMEOUT_MS);
            if (token != null) connection.setRequestProperty("Authorization", "Bearer " + token);
            if (connection.getResponseCode() != 200) return null;
            return readAll(connection.getInputStream());
        } catch (IOException error) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    /** Manda ao PC os add-ons de torrent desta TV (POST /upstreams). */
    private void pushUpstreams() {
        String current = server;
        String list = upstreams;
        String key = token;
        if (current == null || key == null || "[]".equals(list)) return;
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(current + "/upstreams").openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(3000);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("Authorization", "Bearer " + key);
            connection.setDoOutput(true);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(("{\"addons\":" + list + "}").getBytes(StandardCharsets.UTF_8));
            }
            if (connection.getResponseCode() == 200) upstreamsSentTo = current;
        } catch (IOException error) {
            // tenta de novo na próxima verificação
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    // ---------------------------------------------------------------- proxy local (127.0.0.1)

    private void serveProxy() {
        try (ServerSocket socket = new ServerSocket(PROXY_PORT, 16, InetAddress.getByName("127.0.0.1"))) {
            synchronized (this) {
                proxy = socket;
            }
            Log.i(TAG, "proxy do add-on em http://127.0.0.1:" + PROXY_PORT);
            while (!socket.isClosed()) {
                Socket client = socket.accept();
                try {
                    workers.execute(() -> handle(client));
                } catch (RejectedExecutionException closing) {
                    client.close();
                }
            }
        } catch (IOException error) {
            if (proxy != null) Log.w(TAG, "proxy parou", error);
        }
    }

    private void handle(Socket client) {
        try (Socket socket = client) {
            socket.setSoTimeout(5000);
            BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
            String requestLine = reader.readLine();
            if (requestLine == null) return;
            // ignora os cabeçalhos (o pedido do core é um GET simples)
            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) { /* descarta */ }
            String[] parts = requestLine.split(" ");
            String method = parts.length > 0 ? parts[0] : "";
            String path = parts.length > 1 ? parts[1] : "/";
            OutputStream out = socket.getOutputStream();
            if ("OPTIONS".equals(method)) {
                respond(out, 204, "");
            } else if (path.startsWith("/manifest.json")) {
                respond(out, 200, MANIFEST);
            } else if (path.startsWith("/stream/")) {
                respond(out, 200, forwardStreams(path));
            } else if (path.startsWith("/health")) {
                respond(out, 200, statusJson());
            } else {
                respond(out, 404, "{}");
            }
        } catch (IOException ignored) {
            // cliente desistiu
        }
    }

    /** Streams do PC, ou lista vazia na hora se ele não estiver disponível. */
    private String forwardStreams(String path) {
        String current = server;
        String key = token;
        if (current == null) return EMPTY;
        if (key == null) { // ainda não conferido nesta sessão, ou não pareado
            if (needsPairing || outdated || !prefs.getBoolean("paired", false)) return EMPTY;
            Health answer = askHealth(current);
            key = answer != null ? answer.token : null;
            if (key == null) return EMPTY;
        }
        boolean recentlyFailed = !online && System.currentTimeMillis() - lastFailAt < RETRY_AFTER_FAIL_MS;
        if (recentlyFailed) return EMPTY;
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(current + path).openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(STREAM_READ_TIMEOUT_MS);
            connection.setRequestProperty("Authorization", "Bearer " + key);
            int code = connection.getResponseCode();
            if (code == 401) token = null; // chave trocada no PC: a próxima verificação pede o código
            if (code != 200) return EMPTY;
            String body = readAll(connection.getInputStream());
            online = true;
            return body;
        } catch (IOException error) {
            // PC desligou / saiu da rede: marca e responde vazio (o app segue com os add-ons públicos)
            online = false;
            lastFailAt = System.currentTimeMillis();
            return EMPTY;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static String readAll(InputStream input) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[16 * 1024];
        int read;
        while ((read = input.read(chunk)) != -1) {
            buffer.write(chunk, 0, read);
            if (buffer.size() > 4 * 1024 * 1024) break; // resposta absurda: corta
        }
        return buffer.toString("UTF-8");
    }

    private static void respond(OutputStream out, int code, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        String status = code == 200 ? "OK" : code == 204 ? "No Content" : "Not Found";
        String head = "HTTP/1.1 " + code + " " + status + "\r\n"
                + "Content-Type: application/json; charset=utf-8\r\n"
                + "Access-Control-Allow-Origin: https://appassets.androidplatform.net\r\n"
                + "Access-Control-Allow-Headers: *\r\n"
                + "Cache-Control: no-store\r\n"
                + "Content-Length: " + bytes.length + "\r\n"
                + "Connection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.UTF_8));
        out.write(bytes);
        out.flush();
    }
}
