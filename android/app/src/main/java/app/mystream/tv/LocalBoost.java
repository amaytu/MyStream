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
 * Tempos:
 *   - conexão com o PC: 1000 ms (PC desligado = falha rápida, sem travar a tela);
 *   - resposta do PC: 7000 ms (ele consulta os add-ons de torrent antes de responder);
 *   - verificação de saúde: a cada 20 s.
 */
final class LocalBoost {
    private static final String TAG = "MyStreamBoost";
    static final int PROXY_PORT = 11471;
    private static final String SERVICE_TYPE = "_mystream._tcp.";
    private static final int CONNECT_TIMEOUT_MS = 1000;
    private static final int HEALTH_READ_TIMEOUT_MS = 1500;
    private static final int STREAM_READ_TIMEOUT_MS = 7000;
    private static final long HEALTH_EVERY_S = 20;
    // depois de uma falha, só tenta de novo direto no pedido de streams depois deste tempo
    private static final long RETRY_AFTER_FAIL_MS = 10_000;
    private static final String EMPTY = "{\"streams\":[]}";
    private static final String MANIFEST = "{\"id\":\"community.mystream.boost\",\"version\":\"1.0.0\","
            + "\"name\":\"MyStream PC\",\"description\":\"Seus arquivos e torrents do PC, pela rede local.\","
            + "\"resources\":[\"stream\"],\"types\":[\"movie\",\"series\"],\"idPrefixes\":[\"tt\"],\"catalogs\":[],"
            + "\"behaviorHints\":{\"configurable\":false,\"configurationRequired\":false}}";

    private static LocalBoost instance;

    private final Context context;
    private final SharedPreferences prefs;
    private final ExecutorService workers = Executors.newFixedThreadPool(4);
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor();
    private final ArrayDeque<NsdServiceInfo> toResolve = new ArrayDeque<>();
    private NsdManager nsd;
    private NsdManager.DiscoveryListener discovery;
    private WifiManager.MulticastLock multicastLock;
    private ServerSocket proxy;
    private boolean resolving;

    private volatile String server; // ex.: http://192.168.0.10:7000
    private volatile boolean online;
    private volatile long lastFailAt;

    private LocalBoost(Context context) {
        this.context = context.getApplicationContext();
        this.prefs = this.context.getSharedPreferences("mystream.boost", Context.MODE_PRIVATE);
        // último PC conhecido: já tenta antes do mDNS responder (abre o app mais rápido)
        String manual = prefs.getString("manual", null);
        this.server = manual != null ? manual : prefs.getString("server", null);
    }

    static synchronized LocalBoost get(Context context) {
        if (instance == null) instance = new LocalBoost(context);
        return instance;
    }

    synchronized void start() {
        if (proxy != null) return;
        workers.execute(this::serveProxy);
        scheduler.scheduleWithFixedDelay(this::checkHealth, 0, HEALTH_EVERY_S, TimeUnit.SECONDS);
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

    /** Endereço digitado pelo usuário (rede que bloqueia mDNS). null volta para a descoberta. */
    void setManualServer(String url) {
        if (url == null || url.trim().isEmpty()) {
            prefs.edit().remove("manual").apply();
        } else {
            String clean = url.trim().replaceAll("/+$", "").replaceAll("/manifest\\.json$", "");
            if (!clean.startsWith("http")) clean = "http://" + clean;
            prefs.edit().putString("manual", clean).apply();
            server = clean;
        }
        scheduler.execute(this::checkHealth);
    }

    String statusJson() {
        try {
            return new org.json.JSONObject()
                    .put("server", server == null ? org.json.JSONObject.NULL : server)
                    .put("online", online)
                    .toString();
        } catch (org.json.JSONException error) {
            return "{}";
        }
    }

    // ---------------------------------------------------------------- descoberta (mDNS / NSD)

    private void startDiscovery() {
        try {
            WifiManager wifi = (WifiManager) context.getSystemService(Context.WIFI_SERVICE);
            if (wifi != null) {
                // alguns chips Wi-Fi de TV descartam multicast sem este lock
                multicastLock = wifi.createMulticastLock("mystream-mdns");
                multicastLock.setReferenceCounted(false);
                multicastLock.acquire();
            }
            nsd = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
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

    private void stopDiscovery() {
        try {
            if (nsd != null && discovery != null) nsd.stopServiceDiscovery(discovery);
        } catch (RuntimeException ignored) {
            // já parado
        }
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
                    scheduler.execute(() -> adoptIfHealthy(candidate));
                }
                resolveNext();
            }
        });
    }

    private void adoptIfHealthy(String candidate) {
        if (prefs.contains("manual")) return; // endereço manual manda
        if (healthy(candidate)) {
            server = candidate;
            online = true;
            prefs.edit().putString("server", candidate).apply();
            Log.i(TAG, "PC encontrado: " + candidate);
        }
    }

    // ---------------------------------------------------------------- saúde

    private void checkHealth() {
        String current = server;
        if (current == null) {
            online = false;
            return;
        }
        boolean ok = healthy(current);
        if (ok != online) Log.i(TAG, ok ? "PC online: " + current : "PC offline: " + current);
        online = ok;
        if (!ok) lastFailAt = System.currentTimeMillis();
    }

    private static boolean healthy(String base) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(base + "/health").openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(HEALTH_READ_TIMEOUT_MS);
            return connection.getResponseCode() == 200;
        } catch (IOException error) {
            return false;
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
