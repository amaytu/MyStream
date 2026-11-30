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
import java.util.ArrayDeque;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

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
    private static final String MANIFEST = "{\"id\":\"community.mystream.boost\",\"version\":\"1.1.0\","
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
    private volatile long lastFailAt;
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
        scheduler.execute(this::checkHealth);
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
        scheduler.execute(this::checkHealth);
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
        scheduler.execute(this::checkHealth);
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
        if (online) scheduler.execute(this::pushUpstreams);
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
                    scheduler.execute(() -> onFound(name, candidate));
                }
                resolveNext();
            }
        });
    }

    private void onFound(String name, String url) {
        boolean ok = healthy(url) != null;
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
        String body = healthy(current);
        checking = false;
        boolean ok = body != null;
        if (ok != online) Log.i(TAG, ok ? "PC online: " + current : "PC offline: " + current);
        online = ok;
        if (ok) {
            health = body;
            if (!current.equals(upstreamsSentTo)) pushUpstreams();
        } else {
            lastFailAt = System.currentTimeMillis();
        }
    }

    /** @return corpo do /health, ou null se o PC não respondeu */
    private static String healthy(String base) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(base + "/health").openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(HEALTH_READ_TIMEOUT_MS);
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
        if (current == null || "[]".equals(list)) return;
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(current + "/upstreams").openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(3000);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json");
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
                workers.execute(() -> handle(client));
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
        if (current == null) return EMPTY;
        boolean recentlyFailed = !online && System.currentTimeMillis() - lastFailAt < RETRY_AFTER_FAIL_MS;
        if (recentlyFailed) return EMPTY;
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(current + path).openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(STREAM_READ_TIMEOUT_MS);
            if (connection.getResponseCode() != 200) return EMPTY;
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
                + "Access-Control-Allow-Origin: *\r\n"
                + "Access-Control-Allow-Headers: *\r\n"
                + "Cache-Control: no-store\r\n"
                + "Content-Length: " + bytes.length + "\r\n"
                + "Connection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.UTF_8));
        out.write(bytes);
        out.flush();
    }
}
