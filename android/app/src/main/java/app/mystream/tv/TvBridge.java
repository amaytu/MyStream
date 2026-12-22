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
     * PC Boost (Ajustes): estado atual. JSON:
     * { mode: auto|linked|manual, server, name, linkedName, online, checking, library, version,
     *   needsPairing, outdated, pairError: null|wrong|locked|failed, found: [{ name, url, online }] }
     */
    @JavascriptInterface
    public String boostStatus() {
        return LocalBoost.get(context).statusJson();
    }

    /** Vincula um PC da lista. JSON: { name, url }. */
    @JavascriptInterface
    public void boostLink(String json) {
        try {
            org.json.JSONObject data = new org.json.JSONObject(json);
            String name = data.optString("name", "");
            String url = data.optString("url", "");
            if (!name.isEmpty() && url.startsWith("http")) LocalBoost.get(context).link(name, url);
        } catch (org.json.JSONException error) {
            android.util.Log.e("MyStreamTV", "boostLink: JSON inválido", error);
        }
    }

    /** Endereço digitado (rede sem mDNS), ex.: "192.168.0.10" ou "192.168.0.10:7000". */
    @JavascriptInterface
    public void setBoostServer(String url) {
        LocalBoost.get(context).setManualServer(url);
    }

    /** Código de 6 dígitos que aparece no PC (uma vez por PC). O resultado vem no boostStatus. */
    @JavascriptInterface
    public void boostPair(String code) {
        LocalBoost.get(context).pair(code);
    }

    /** Desvincula: volta a usar qualquer PC da rede automaticamente. */
    @JavascriptInterface
    public void boostUnlink() {
        LocalBoost.get(context).unlink();
    }

    /** Procura PCs na rede de novo. */
    @JavascriptInterface
    public void boostRescan() {
        LocalBoost.get(context).rescan();
    }

    /** Tela de Ajustes aberta: verifica a conexão com mais frequência. */
    @JavascriptInterface
    public void boostWatch() {
        LocalBoost.get(context).watchClosely();
    }

    /** Add-ons instalados (JSON array de URLs de manifest): o PC também passa as fontes deles. */
    @JavascriptInterface
    public void boostUpstreams(String json) {
        LocalBoost.get(context).setUpstreams(json);
    }

    /**
     * Conta Google (Ajustes). JSON: { state: signedOut|pending|signedIn|error|unconfigured,
     *   email, name, picture, lastSyncAt, userCode?, verificationUrl?, expiresAt?, qr?: ["0101…"], error? }
     */
    @JavascriptInterface
    public String googleStatus() {
        return GoogleAccount.get(context).statusJson();
    }

    /** Gera o código + QR code para entrar pelo celular. */
    @JavascriptInterface
    public void googleLogin() {
        GoogleAccount.get(context).startLogin();
    }

    @JavascriptInterface
    public void googleCancel() {
        GoogleAccount.get(context).cancelLogin();
    }

    /** Sai da conta (revoga o acesso no Google). Os dados desta TV continuam aqui. */
    @JavascriptInterface
    public void googleLogout() {
        GoogleAccount.get(context).logout();
    }

    /**
     * Baixa o arquivo de sincronização do Drive (pasta oculta do app). Resposta pelo evento
     * "mystream-google": { id, ok, data | error }.
     */
    @JavascriptInterface
    public void googlePull(String requestId) {
        GoogleAccount account = GoogleAccount.get(context);
        account.runAsync(requestId, account::download);
    }

    /** Envia o arquivo de sincronização. Resposta pelo evento "mystream-google": { id, ok }. */
    @JavascriptInterface
    public void googlePush(String requestId, String json) {
        GoogleAccount account = GoogleAccount.get(context);
        account.runAsync(requestId, () -> {
            account.upload(json);
            return "";
        });
    }

    /**
     * Atualização automática. JSON: { state: idle|checking|upToDate|available|downloading|ready|error,
     *   current, latest, notes, progress (0–100), lastCheckAt, error? }
     */
    @JavascriptInterface
    public String updateStatus() {
        return AppUpdater.get(context).statusJson();
    }

    /** Procura versão nova. force=false respeita o intervalo de 6 h. */
    @JavascriptInterface
    public void updateCheck(boolean force) {
        AppUpdater.get(context).check(force);
    }

    /** Baixa o APK novo e abre o instalador do Android. */
    @JavascriptInterface
    public void updateInstall() {
        AppUpdater.get(context).install();
    }

    /**
     * Abre o player nativo. JSON: { url, title, logo, startMs }.
     * Ao fechar, o app web recebe o evento "mystream-native-player" com { timeMs, durationMs, ended, error }.
     */
    @JavascriptInterface
    public void play(String json) {
        try {
            PlayRequest request = new PlayRequest(new org.json.JSONObject(json));
            activity.runOnUiThread(() -> activity.openPlayer(request));
        } catch (org.json.JSONException error) {
            android.util.Log.e("MyStreamTV", "play: JSON inválido", error);
        }
    }

    /**
     * Próximo episódio já escolhido (mesmo JSON do play), mandado enquanto o atual toca. O player
     * aquece a fonte perto do fim e, no "Próximo episódio" ou quando este acaba, toca direto —
     * sem esperar a página, que fica em segundo plano (e lenta) enquanto o vídeo está na tela.
     */
    @JavascriptInterface
    public void prepareNext(String json) {
        try {
            PlayRequest request = new PlayRequest(new org.json.JSONObject(json));
            if (!request.playable()) return;
            activity.runOnUiThread(() -> PlayerActivity.queueNextOnCurrent(request));
        } catch (org.json.JSONException error) {
            android.util.Log.e("MyStreamTV", "prepareNext: JSON inválido", error);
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
            String episodeTitle = data.optString("episodeTitle", "");
            activity.runOnUiThread(() -> activity.preparePlayer(title, logo, episode, episodeTitle));
        } catch (org.json.JSONException error) {
            android.util.Log.e("MyStreamTV", "prepare: JSON inválido", error);
        }
    }

    /**
     * Nome do episódio que está tocando, quando chega depois de abrir (tradução do TMDB).
     * JSON: { episode: "T1EP1", episodeTitle: "Piloto" }. Não abre player.
     */
    @JavascriptInterface
    public void episodeTitle(String json) {
        try {
            org.json.JSONObject data = new org.json.JSONObject(json);
            String episode = data.optString("episode", "");
            String episodeTitle = data.optString("episodeTitle", "");
            activity.runOnUiThread(() -> PlayerActivity.setEpisodeTitleOnCurrent(episode, episodeTitle));
        } catch (org.json.JSONException error) {
            android.util.Log.e("MyStreamTV", "episodeTitle: JSON inválido", error);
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
     * fonte). JSON: [{ url, lang, shift? }] (shift: acerto pela régua). O player tenta uma a uma
     * até alguma funcionar.
     */
    @JavascriptInterface
    public void subtitles(String json) {
        try {
            org.json.JSONArray list = new org.json.JSONArray(json);
            java.util.ArrayList<String> urls = new java.util.ArrayList<>();
            for (int i = 0; i < list.length(); i++) {
                String url = SubtitleLoader.accept(list.optJSONObject(i));
                if (url != null) urls.add(url);
            }
            if (!urls.isEmpty()) activity.runOnUiThread(() -> PlayerActivity.offerSubtitlesToCurrent(urls));
        } catch (org.json.JSONException error) {
            android.util.Log.e("MyStreamTV", "subtitles: JSON inválido", error);
        }
    }

    /**
     * Contas de legenda (Ajustes). JSON: { legendas: { state: off|checking|on|error, account,
     * error, limited }, subsource: { state, error, limited } }
     */
    @JavascriptInterface
    public String subtitleAccounts() {
        return SubtitleAccounts.get(context).statusJson();
    }

    /** Abre a janela para digitar a conta ("legendas" ou "subsource"); a senha não passa pela página. */
    @JavascriptInterface
    public void subtitleAccountLogin(String name) {
        activity.runOnUiThread(() -> SubtitleAccounts.get(context).openDialog(activity, name));
    }

    @JavascriptInterface
    public void subtitleAccountRemove(String name) {
        SubtitleAccounts.get(context).remove(name);
    }

    /** Procura nas contas; responde com o evento mystream-account-subtitles { requestId, subtitles }. */
    @JavascriptInterface
    public void searchAccountSubtitles(int requestId, String videoId) {
        SubtitleAccounts.get(context).search(requestId, videoId);
    }

    /**
     * Vídeo que esta TV decodifica no hardware (o que o player nativo usa). A WebView responde
     * canPlayType de outro jeito, então o AutoSource pergunta aqui.
     * @return JSON { hevc, hevc10, av1, dolbyVision }
     */
    @JavascriptInterface
    public String videoCodecs() {
        boolean hevc = false, hevc10 = false, av1 = false, dolbyVision = false;
        try {
            for (android.media.MediaCodecInfo info : new android.media.MediaCodecList(android.media.MediaCodecList.ALL_CODECS).getCodecInfos()) {
                if (info.isEncoder()) continue;
                for (String type : info.getSupportedTypes()) {
                    if (type.equalsIgnoreCase("video/hevc")) {
                        hevc = true;
                        for (android.media.MediaCodecInfo.CodecProfileLevel level : info.getCapabilitiesForType(type).profileLevels) {
                            if (level.profile == android.media.MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10
                                || level.profile == android.media.MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10HDR10) hevc10 = true;
                        }
                    } else if (type.equalsIgnoreCase("video/av01")) {
                        av1 = true;
                    } else if (type.equalsIgnoreCase("video/dolby-vision")) {
                        dolbyVision = true;
                    }
                }
            }
        } catch (RuntimeException error) {
            android.util.Log.w("MyStreamTV", "videoCodecs", error);
        }
        return "{\"hevc\":" + hevc + ",\"hevc10\":" + hevc10 + ",\"av1\":" + av1 + ",\"dolbyVision\":" + dolbyVision + "}";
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
        // o fabricante informou o painel: é a resolução real (num painel 720p um 1080p só gasta banda)
        if (height > 0) return height;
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
