// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import android.app.Service;
import android.content.Intent;
import android.os.IBinder;
import android.util.Log;

import java.io.File;
import java.io.IOException;

/**
 * Roda o streaming server (stremio-server-go) embutido, em http://127.0.0.1:11470, enquanto o app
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
        if (process == null) start();
        return START_STICKY;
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
            builder.environment().put("HOME", home.getAbsolutePath());
            builder.environment().put("APP_PATH", home.getAbsolutePath());
            builder.environment().put("CACHE_PATH", cache.getAbsolutePath());
            builder.environment().put("NO_CORS", "1");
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
