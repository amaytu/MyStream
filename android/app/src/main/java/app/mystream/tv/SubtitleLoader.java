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
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.GZIPInputStream;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Baixa as legendas em ordem e devolve a primeira que funciona. Se uma falha (rede, arquivo vazio,
 * formato desconhecido), passa para a próxima. Corrige a codificação: muitas legendas PT-BR vêm em
 * Windows-1252 e o ExoPlayer espera UTF-8 (sem isso os acentos viram "�"). Se a página mediu um
 * acerto para a legenda (régua de outra língua feita para esta versão do vídeo), desloca os tempos.
 */
final class SubtitleLoader {
    private static final String TAG = "MyStreamSubtitles";
    private static final int MAX_BYTES = 4 * 1024 * 1024;
    private static final int MAX_SHIFTS = 64;

    // acerto de cada legenda (url → [instante, ms, ...]), mandado pela página junto com ela
    private static final Map<String, long[]> SHIFTS = Collections.synchronizedMap(new LinkedHashMap<String, long[]>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, long[]> eldest) {
            return size() > MAX_SHIFTS;
        }
    });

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

    /**
     * Endereço de uma legenda mandada pela página ({ url, lang, shift? }), guardando o acerto dela
     * para quando for baixada; null se não serve.
     */
    static String accept(JSONObject item) {
        if (item == null) return null;
        String url = item.optString("url", "");
        if (!url.startsWith("http") && !SubtitleProviders.handles(url)) return null;
        long[] shift = parseShift(item.optJSONArray("shift"));
        if (shift != null) SHIFTS.put(url, shift);
        else SHIFTS.remove(url);
        return url;
    }

    // [[instante, ms], ...] → [instante, ms, ...]; null se faltar ou estiver malformado
    private static long[] parseShift(JSONArray list) {
        if (list == null || list.length() == 0) return null;
        long[] pairs = new long[list.length() * 2];
        for (int i = 0; i < list.length(); i++) {
            JSONArray point = list.optJSONArray(i);
            if (point == null || point.length() < 2) return null;
            double at = point.optDouble(0, Double.NaN);
            double delta = point.optDouble(1, Double.NaN);
            if (Double.isNaN(at) || Double.isNaN(delta) || Double.isInfinite(at) || Double.isInfinite(delta)) return null;
            pairs[2 * i] = Math.round(at);
            pairs[2 * i + 1] = Math.round(delta);
        }
        return SubtitleShift.of(pairs);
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
                    found = load(context, urls.get(i), new File(dir, "sub" + i + ".txt"));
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

    private static Result load(Context context, String url, File target) throws Exception {
        byte[] bytes = SubtitleProviders.handles(url) ? SubtitleAccounts.get(context).download(url) : fetch(url);
        if (bytes.length < 16) return null;

        String text = decode(bytes);
        String mimeType;
        String head = text.trim().replace("\uFEFF", "");
        if (head.startsWith("WEBVTT")) mimeType = MimeTypes.TEXT_VTT;
        else if (head.contains("[Script Info]") || head.contains("Dialogue:")) mimeType = MimeTypes.TEXT_SSA;
        else if (head.contains("-->")) mimeType = MimeTypes.APPLICATION_SUBRIP;
        else return null; // não é legenda (ex.: página de erro)

        long[] shift = SHIFTS.get(url);
        if (shift != null) {
            text = MimeTypes.TEXT_SSA.equals(mimeType) ? SubtitleShift.dialogues(text, shift) : SubtitleShift.cues(text, shift);
            Log.i(TAG, "legenda acertada pela régua (" + SubtitleShift.describe(shift) + "): " + url);
        }

        try (FileOutputStream out = new FileOutputStream(target)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
        return new Result(target, mimeType);
    }

    private static byte[] fetch(String url) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(4000);
        connection.setReadTimeout(4000);
        connection.setInstanceFollowRedirects(true);
        try (InputStream raw = connection.getInputStream()) {
            InputStream input = "gzip".equalsIgnoreCase(connection.getContentEncoding()) || url.endsWith(".gz") ? new GZIPInputStream(raw) : raw;
            return readAll(input);
        } finally {
            connection.disconnect();
        }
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
