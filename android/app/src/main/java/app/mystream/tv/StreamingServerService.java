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
            // TV com ~1 GB livre e arquivos de vários GB: guarda os pedaços só na RAM (200 MB).
            // No disco o download parava com "file already closed"/"short write".
            builder.environment().put("RIVULET_MEMORY_CACHE_SIZE", String.valueOf(200L * 1024 * 1024));
            process = builder.start();
            drainOutput(process);
            Log.i(TAG, "Streaming server iniciado.");
        } catch (IOException error) {
            Log.e(TAG, "Falha ao iniciar o streaming server", error);
            process = null;
        }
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
