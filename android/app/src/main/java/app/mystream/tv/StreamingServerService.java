// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import android.app.Service;
import android.content.Intent;
import android.os.IBinder;
import android.util.Log;

import java.io.File;
import java.io.IOException;

/**
 * Roda o streaming server (Rivulet Engine, MIT, compatível com o server.js do Stremio) embutido, em http://127.0.0.1:11470, enquanto o app
 * está aberto. Sem ele, só tocam fontes HTTP/debrid; torrents precisam do servidor.
 *
 * O binário vai em app/src/main/jniLibs/<abi>/libstremioserver.so (nome .so para o Android
 * instalá-lo como executável). Se não existir, o serviço só registra e não faz nada.
 */
public class StreamingServerService extends Service {
    private static final String TAG = "MyStreamServer";
    private static final String BINARY = "libstremioserver.so";

    private Process process;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // processo caiu (ou nunca subiu): liga de novo; o player chama isto quando o servidor não responde
        if (!alive()) start();
        return START_STICKY;
    }

    // Process.isAlive() só existe no Android 8+; o app roda no 7
    private boolean alive() {
        if (process == null) return false;
        try {
            process.exitValue();
            return false;
        } catch (IllegalThreadStateException running) {
            return true;
        }
    }

    private void start() {
        File binary = new File(getApplicationInfo().nativeLibraryDir, BINARY);
        if (!binary.canExecute()) {
            Log.i(TAG, "Streaming server não empacotado (" + binary + "); só fontes HTTP/debrid.");
            return;
        }
        File home = new File(getFilesDir(), "server");
        File cache = new File(getCacheDir(), "torrents");
        home.mkdirs();
        cache.mkdirs();
        try {
            ProcessBuilder builder = new ProcessBuilder(binary.getAbsolutePath())
                    .directory(home)
                    .redirectErrorStream(true);
            // Rivulet Engine (MIT): variáveis documentadas em docs/CONFIGURATION.md do projeto
            builder.environment().put("HOME", home.getAbsolutePath());
            builder.environment().put("APP_PATH", home.getAbsolutePath());
            builder.environment().put("RIVULET_CACHE_ROOT", cache.getAbsolutePath());
            // só a própria TV acessa o servidor (ele não tem autenticação)
            builder.environment().put("BIND_ADDRESS", "127.0.0.1");
            builder.environment().put("HTTP_PORT", "11470");
            builder.environment().put("HTTPS_PORT", "0");
            // a página do app vem desta origem (WebViewAssetLoader)
            builder.environment().put("RIVULET_ALLOWED_ORIGINS", "https://appassets.androidplatform.net");
            builder.environment().put("RIVULET_LOG_LEVEL", "info");
            // Perfil do motor conforme a TV (RAM) e a rede (cabo × Wi-Fi). Detalhes e o porquê de
            // cada número: docs/PC-BOOST.md, seção "Tuning do motor da TV".
            EngineProfile profile = EngineProfile.detect(this);
            Log.i(TAG, "Perfil do motor: " + profile);
            // Pedaços só na RAM (buffer circular): a flash da TV é lenta, gasta com escrita e
            // tem ~1 GB livre — no disco o download parava com "file already closed"/"short write".
            builder.environment().put("RIVULET_MEMORY_CACHE_SIZE", String.valueOf(profile.cacheBytes));
            // teto suave de memória do servidor: o coletor do Go trabalha antes de estourar
            builder.environment().put("RIVULET_MEM_LIMIT", String.valueOf(profile.memLimitBytes));
            // conexões por torrent (meia-abertas = n/2): no Wi-Fi da TV, poucas e boas
            builder.environment().put("RIVULET_PEERS_PER_TORRENT", String.valueOf(profile.peers));
            if (profile.seedRatio > 0) builder.environment().put("RIVULET_MAX_SEED_RATIO", String.valueOf(profile.seedRatio));
            // torrent sem metadados em 30 s dificilmente toca: libera as conexões para a reserva
            builder.environment().put("RIVULET_CREATE_METADATA_TIMEOUT", "30");
            // mais trackers públicos (padrão 5): acha peers mais rápido no começo do torrent
            builder.environment().put("RIVULET_TRACKERS_MAX", "15");
            process = builder.start();
            drainOutput(process);
            Log.i(TAG, "Streaming server iniciado.");
            removeSpeedLimits();
        } catch (IOException error) {
            Log.e(TAG, "Falha ao iniciar o streaming server", error);
            process = null;
        }
    }

    /**
     * Sem limitador de velocidade. O padrão do servidor (perfil "Default" do Stremio) trava em
     * 3,5 MiB/s e, ao passar de 2,5 MiB/s com 5 peers, para de procurar peers — numa TV no cabo
     * isso deixava o torrent com ~10 conexões. Aplicado a cada início (a API grava no arquivo de
     * configurações do servidor).
     */
    private static void removeSpeedLimits() {
        Thread worker = new Thread(() -> {
            String body = "{\"btDownloadSpeedHardLimit\":0,\"btDownloadSpeedSoftLimit\":0,\"btMinPeersForStable\":0}";
            for (int attempt = 0; attempt < 40; attempt++) {
                try {
                    java.net.HttpURLConnection connection = (java.net.HttpURLConnection) new java.net.URL("http://127.0.0.1:11470/settings").openConnection();
                    connection.setConnectTimeout(1000);
                    connection.setReadTimeout(3000);
                    connection.setRequestMethod("POST");
                    connection.setRequestProperty("Content-Type", "application/json");
                    connection.setDoOutput(true);
                    try (java.io.OutputStream output = connection.getOutputStream()) {
                        output.write(body.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    }
                    int code = connection.getResponseCode();
                    connection.disconnect();
                    if (code >= 200 && code < 300) {
                        Log.i(TAG, "Limites de velocidade removidos.");
                        return;
                    }
                } catch (IOException starting) {
                    // servidor ainda subindo
                }
                try {
                    Thread.sleep(500);
                } catch (InterruptedException stop) {
                    return;
                }
            }
            Log.w(TAG, "Não foi possível remover os limites de velocidade.");
        }, "server-settings");
        worker.setDaemon(true);
        worker.start();
    }

    // o processo trava se ninguém ler a saída dele
    private static void drainOutput(final Process process) {
        Thread reader = new Thread(() -> {
            try (java.io.BufferedReader input = new java.io.BufferedReader(
                    new java.io.InputStreamReader(process.getInputStream()))) {
                String line;
                while ((line = input.readLine()) != null) Log.d(TAG, line);
            } catch (IOException ignored) {
                // processo encerrado
            }
        }, "stremio-server-log");
        reader.setDaemon(true);
        reader.start();
    }

    @Override
    public void onDestroy() {
        if (process != null) {
            process.destroy();
            process = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
