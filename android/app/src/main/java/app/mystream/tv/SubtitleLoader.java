// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.media3.common.MimeTypes;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.GZIPInputStream;

/**
 * Baixa as legendas em ordem e devolve a primeira que funciona. Se uma falha (rede, arquivo vazio,
 * formato desconhecido), passa para a próxima. Corrige a codificação: muitas legendas PT-BR vêm em
 * Windows-1252 e o ExoPlayer espera UTF-8 (sem isso os acentos viram "�").
 */
final class SubtitleLoader {
    private static final String TAG = "MyStreamSubtitles";
    private static final int MAX_BYTES = 4 * 1024 * 1024;

    static final class Result {
        final File file;
        final String mimeType;

        Result(File file, String mimeType) {
            this.file = file;
            this.mimeType = mimeType;
        }
    }

    interface Callback {
        /** Chamado uma vez, na thread principal: a legenda válida ou null (nenhuma serviu / tempo esgotado). */
        void done(Result result);
    }

    private SubtitleLoader() {
    }

    static void firstValid(Context context, List<String> urls, long timeoutMs, Callback callback) {
        Handler main = new Handler(Looper.getMainLooper());
        AtomicBoolean delivered = new AtomicBoolean(false);
        // não segura o vídeo para sempre: depois do limite começa sem legenda
        main.postDelayed(() -> {
            if (delivered.compareAndSet(false, true)) {
                Log.w(TAG, "tempo esgotado esperando legenda; começando sem");
                callback.done(null);
            }
        }, timeoutMs);
        File dir = new File(context.getCacheDir(), "subtitles");
        dir.mkdirs();
        new Thread(() -> {
            Result found = null;
            for (int i = 0; i < urls.size() && found == null && !delivered.get(); i++) {
                try {
                    found = load(urls.get(i), new File(dir, "sub" + i + ".txt"));
                    if (found == null) Log.w(TAG, "legenda inválida, tentando a próxima: " + urls.get(i));
                } catch (Exception error) {
                    Log.w(TAG, "legenda falhou, tentando a próxima: " + urls.get(i), error);
                }
            }
            Result result = found;
            main.post(() -> {
                if (delivered.compareAndSet(false, true)) callback.done(result);
            });
        }, "subtitle-loader").start();
    }

    private static Result load(String url, File target) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(4000);
        connection.setReadTimeout(4000);
        connection.setInstanceFollowRedirects(true);
        byte[] bytes;
        try (InputStream raw = connection.getInputStream()) {
            InputStream input = "gzip".equalsIgnoreCase(connection.getContentEncoding()) || url.endsWith(".gz") ? new GZIPInputStream(raw) : raw;
            bytes = readAll(input);
        } finally {
            connection.disconnect();
        }
        if (bytes.length < 16) return null;

        String text = decode(bytes);
        String mimeType;
        String head = text.trim().replace("﻿", "");
        if (head.startsWith("WEBVTT")) mimeType = MimeTypes.TEXT_VTT;
        else if (head.contains("[Script Info]") || head.contains("Dialogue:")) mimeType = MimeTypes.TEXT_SSA;
        else if (head.contains("-->")) mimeType = MimeTypes.APPLICATION_SUBRIP;
        else return null; // não é legenda (ex.: página de erro)

        try (FileOutputStream out = new FileOutputStream(target)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
        return new Result(target, mimeType);
    }

    private static byte[] readAll(InputStream input) throws Exception {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[16 * 1024];
        int read;
        while ((read = input.read(chunk)) != -1) {
            buffer.write(chunk, 0, read);
            if (buffer.size() > MAX_BYTES) throw new IllegalStateException("legenda grande demais");
        }
        return buffer.toByteArray();
    }

    // UTF-8 válido fica como está; senão assume Windows-1252 (padrão das legendas PT-BR antigas)
    private static String decode(byte[] bytes) {
        try {
            return StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes)).toString();
        } catch (CharacterCodingException notUtf8) {
            return new String(bytes, Charset.forName("windows-1252"));
        }
    }
}
