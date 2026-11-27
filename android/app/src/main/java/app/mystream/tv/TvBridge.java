// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import android.app.UiModeManager;
import android.content.Context;
import android.content.res.Configuration;
import android.hardware.display.DisplayManager;
import android.view.Display;
import android.webkit.JavascriptInterface;

import java.lang.reflect.Method;

/** Informações da TV expostas ao app web como window.MyStreamTV. */
public class TvBridge {
    private final Context context;
    private final MainActivity activity;

    TvBridge(MainActivity activity) {
        this.activity = activity;
        this.context = activity.getApplicationContext();
    }

    /**
     * Abre o player nativo. JSON: { url, title, logo, startMs }.
     * Ao fechar, o app web recebe o evento "mystream-native-player" com { timeMs, durationMs, ended, error }.
     */
    @JavascriptInterface
    public void play(String json) {
        try {
            org.json.JSONObject data = new org.json.JSONObject(json);
            java.util.ArrayList<String> subtitles = new java.util.ArrayList<>();
            org.json.JSONArray list = data.optJSONArray("subtitles");
            for (int i = 0; list != null && i < list.length(); i++) {
                org.json.JSONObject item = list.optJSONObject(i);
                if (item != null && item.optString("url", "").startsWith("http")) subtitles.add(item.optString("url"));
            }
            boolean showSubtitles = data.optBoolean("showSubtitles", false);
            boolean hasNext = data.optBoolean("hasNext", false);
            java.util.ArrayList<String> audioLanguages = languages(data.optJSONArray("audioLanguages"));
            java.util.ArrayList<String> fallbacks = new java.util.ArrayList<>();
            org.json.JSONArray reserves = data.optJSONArray("fallbacks");
            for (int i = 0; reserves != null && i < reserves.length(); i++) {
                String reserve = reserves.optString(i, "");
                if (reserve.startsWith("http")) fallbacks.add(reserve);
            }
            activity.runOnUiThread(() -> activity.openPlayer(
                    data.optString("url", null),
                    data.optString("title", ""),
                    data.isNull("logo") ? null : data.optString("logo", null),
                    data.optString("episode", ""),
                    data.optLong("startMs", 0),
                    showSubtitles,
                    subtitles,
                    hasNext,
                    fallbacks,
                    audioLanguages));
        } catch (org.json.JSONException error) {
            android.util.Log.e("MyStreamTV", "play: JSON inválido", error);
        }
    }

    /**
     * Início automático: abre já a tela de carregamento do player (fundo preto, logo, loading)
     * enquanto o app escolhe a fonte. JSON: { title, logo }. A fonte chega depois por play().
     */
    @JavascriptInterface
    public void prepare(String json) {
        try {
            org.json.JSONObject data = new org.json.JSONObject(json);
            String title = data.optString("title", "");
            String logo = data.isNull("logo") ? null : data.optString("logo", null);
            String episode = data.optString("episode", "");
            activity.runOnUiThread(() -> activity.preparePlayer(title, logo, episode));
        } catch (org.json.JSONException error) {
            android.util.Log.e("MyStreamTV", "prepare: JSON inválido", error);
        }
    }

    /**
     * Abertura, resumo e créditos do episódio que está tocando. JSON:
     * { intro: {startMs, endMs}, recap: {...}, outro: {...} } (qualquer um pode faltar).
     */
    @JavascriptInterface
    public void skips(String json) {
        try {
            org.json.JSONObject data = new org.json.JSONObject(json);
            long[] intro = range(data.optJSONObject("intro"));
            long[] recap = range(data.optJSONObject("recap"));
            long[] outro = range(data.optJSONObject("outro"));
            activity.runOnUiThread(() -> PlayerActivity.setSkipsOnCurrent(intro[0], intro[1], recap[0], recap[1], outro[0]));
        } catch (org.json.JSONException error) {
            android.util.Log.e("MyStreamTV", "skips: JSON inválido", error);
        }
    }

    /**
     * Abertura/resumo/créditos pela IntroDB (introdb.app). A API só libera CORS para o próprio
     * site, então a página não consegue ler; aqui (fora do navegador) não há essa restrição.
     * JSON: { imdbId, season, episode }.
     */
    @JavascriptInterface
    public void introDb(String json) {
        final String imdbId;
        final int season;
        final int episode;
        try {
            org.json.JSONObject data = new org.json.JSONObject(json);
            imdbId = data.optString("imdbId", "");
            season = data.optInt("season", -1);
            episode = data.optInt("episode", -1);
        } catch (org.json.JSONException error) {
            return;
        }
        if (!imdbId.matches("tt\\d+") || season < 1 || episode < 1) return;
        new Thread(() -> {
            String url = "https://api.introdb.app/segments?imdb_id=" + imdbId + "&season=" + season + "&episode=" + episode;
            try {
                java.net.HttpURLConnection connection = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                connection.setConnectTimeout(6000);
                connection.setReadTimeout(6000);
                if (connection.getResponseCode() != 200) return;
                StringBuilder body = new StringBuilder();
                try (java.io.BufferedReader reader = new java.io.BufferedReader(new java.io.InputStreamReader(connection.getInputStream(), java.nio.charset.StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null && body.length() < 64 * 1024) body.append(line);
                } finally {
                    connection.disconnect();
                }
                org.json.JSONObject data = new org.json.JSONObject(body.toString());
                long[] intro = segment(data.optJSONObject("intro"));
                long[] recap = segment(data.optJSONObject("recap"));
                long[] outro = segment(data.optJSONObject("outro"));
                android.util.Log.i("MyStreamTV", "IntroDB " + imdbId + " T" + season + "E" + episode + ": abertura " + intro[0] + "-" + intro[1]);
                activity.runOnUiThread(() -> PlayerActivity.setSkipsOnCurrent(intro[0], intro[1], recap[0], recap[1], outro[0]));
            } catch (Exception error) {
                android.util.Log.w("MyStreamTV", "IntroDB indisponível", error);
            }
        }, "introdb").start();
    }

    // trecho da IntroDB (ms); curto demais ou ausente = sem dado
    private static long[] segment(org.json.JSONObject value) {
        if (value == null) return new long[] { -1, -1 };
        long start = value.optLong("start_ms", -1);
        long end = value.optLong("end_ms", -1);
        return start >= 0 && end - start >= 5000 ? new long[] { start, end } : new long[] { -1, -1 };
    }

    /** Idiomas de áudio preferidos (ex.: ["ja"] no legendado de anime), trocados durante a reprodução. */
    @JavascriptInterface
    public void audioLanguages(String json) {
        try {
            java.util.ArrayList<String> list = languages(new org.json.JSONArray(json));
            activity.runOnUiThread(() -> PlayerActivity.setAudioLanguagesOnCurrent(list));
        } catch (org.json.JSONException error) {
            android.util.Log.e("MyStreamTV", "audioLanguages: JSON inválido", error);
        }
    }

    private static java.util.ArrayList<String> languages(org.json.JSONArray list) {
        java.util.ArrayList<String> result = new java.util.ArrayList<>();
        for (int i = 0; list != null && i < list.length(); i++) {
            String language = list.optString(i, "");
            if (language.matches("[A-Za-z]{2,3}(-[A-Za-z]{2})?")) result.add(language);
        }
        return result;
    }

    private static long[] range(org.json.JSONObject value) {
        if (value == null) return new long[] { -1, -1 };
        return new long[] { value.optLong("startMs", -1), value.optLong("endMs", -1) };
    }

    /** Fecha o player aberto por prepare() que ainda não recebeu fonte (sem avisar a página). */
    @JavascriptInterface
    public void cancel() {
        activity.runOnUiThread(activity::cancelPreparedPlayer);
    }

    /**
     * Legendas que chegaram depois que o player abriu (os addons de legenda respondem depois da
     * fonte). JSON: [{ url, lang }]. O player tenta uma a uma até alguma funcionar.
     */
    @JavascriptInterface
    public void subtitles(String json) {
        try {
            org.json.JSONArray list = new org.json.JSONArray(json);
            java.util.ArrayList<String> urls = new java.util.ArrayList<>();
            for (int i = 0; i < list.length(); i++) {
                org.json.JSONObject item = list.optJSONObject(i);
                if (item != null && item.optString("url", "").startsWith("http")) urls.add(item.optString("url"));
            }
            if (!urls.isEmpty()) activity.runOnUiThread(() -> PlayerActivity.offerSubtitlesToCurrent(urls));
        } catch (org.json.JSONException error) {
            android.util.Log.e("MyStreamTV", "subtitles: JSON inválido", error);
        }
    }

    /**
     * Altura (linhas) do painel físico. A interface pode rodar em 720p num painel 1080p/4K,
     * então tenta: propriedade do fabricante → modos do display → mínimo de 1080 em TVs.
     */
    @JavascriptInterface
    public int panelHeight() {
        int height = 0;
        for (String prop : new String[] { "ro.boot.mi.panel_resolution", "vendor.mitv.mi.panel_resolution", "ro.vendor.panel.resolution" }) {
            height = Math.max(height, parseHeight(systemProperty(prop)));
        }
        DisplayManager displays = (DisplayManager) context.getSystemService(Context.DISPLAY_SERVICE);
        Display display = displays != null ? displays.getDisplay(Display.DEFAULT_DISPLAY) : null;
        if (display != null) {
            for (Display.Mode mode : display.getSupportedModes()) {
                height = Math.max(height, Math.min(mode.getPhysicalWidth(), mode.getPhysicalHeight()));
            }
        }
        UiModeManager uiMode = (UiModeManager) context.getSystemService(Context.UI_MODE_SERVICE);
        boolean isTv = uiMode != null && uiMode.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
        return isTv ? Math.max(height, 1080) : height;
    }

    // "1920x1080" -> 1080
    private static int parseHeight(String value) {
        if (value == null) return 0;
        String[] parts = value.toLowerCase().split("x");
        if (parts.length != 2) return 0;
        try {
            return Math.min(Integer.parseInt(parts[0].trim()), Integer.parseInt(parts[1].trim()));
        } catch (NumberFormatException error) {
            return 0;
        }
    }

    private static String systemProperty(String name) {
        try {
            Class<?> properties = Class.forName("android.os.SystemProperties");
            Method get = properties.getMethod("get", String.class);
            return (String) get.invoke(null, name);
        } catch (Exception error) {
            return null; // API oculta indisponível: usa os outros caminhos
        }
    }
}
