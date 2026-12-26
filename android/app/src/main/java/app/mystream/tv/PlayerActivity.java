// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.OptIn;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

import org.json.JSONObject;

/**
 * Player minimalista inspirado na Netflix:
 *  - carregando: fundo preto + logo do título (sem imagem de fundo) e uma frase de cinema que
 *    troca sozinha ("Calibrando o projetor…"); troca de fonte não aparece como erro;
 *  - tocando: só o vídeo; OK mostra a barra de tempo, OK de novo pausa/continua;
 *  - pausado: fica o quadro onde parou, com título (canto superior esquerdo) e barra (embaixo);
 *  - ◀/▶ segurado: anda 10 s, 20 s, 30 s… até 2 min por passo; o vídeo salta ao soltar;
 *  - série: "Próximo episódio" no canto superior direito (▲ seleciona, OK abre). Aparece sozinho
 *    no último minuto e, quando o episódio acaba, o próximo começa automaticamente.
 * Usa o ExoPlayer (decodificadores de hardware: AC3/E-AC3/DTS que o WebView não toca).
 */
@OptIn(markerClass = UnstableApi.class)
public class PlayerActivity extends Activity {
    public static final String EXTRA_URL = "url";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_LOGO = "logo";
    public static final String EXTRA_START_MS = "startMs";
    public static final String EXTRA_SHOW_SUBTITLES = "showSubtitles";
    public static final String EXTRA_SUBTITLES = "subtitles";
    public static final String EXTRA_HAS_NEXT = "hasNext";
    // "T2EP4": qual episódio está tocando (ao lado do nome / embaixo da logo)
    public static final String EXTRA_EPISODE = "episode";
    // nome do episódio ("Piloto"): aparece depois da etiqueta, "T1EP1 · Piloto"
    public static final String EXTRA_EPISODE_TITLE = "episodeTitle";
    // fontes reserva (mesmo áudio), em ordem
    public static final String EXTRA_FALLBACKS = "fallbacks";
    // idiomas de áudio preferidos: dublado = português; legendado = o original (anime: japonês)
    public static final String EXTRA_AUDIO_LANGUAGES = "audioLanguages";
    // sem imagem neste tempo: a fonte é lenta demais, troca para a reserva
    private static final long STARTUP_TIMEOUT_MS = 15000;
    private static final long FALLBACK_TIMEOUT_MS = 20000;
    // fonte que já está recebendo dados ganha mais tempo (verifica de novo a cada 10 s, até 45 s)
    private static final long PROGRESS_RECHECK_MS = 10000;
    private static final long MAX_PATIENCE_MS = 45000;
    // torrent com peers ganha mais tempo que um link direto, mas não a vida toda
    private static final long TORRENT_PATIENCE_MS = 90000;
    // travou no meio do filme: sem receber nada por 45 s, ou 2 min sem voltar a tocar
    private static final long STALL_NO_DATA_MS = 45000;
    private static final long STALL_MAX_MS = 120000;
    private static final java.util.regex.Pattern LOCAL_TORRENT = java.util.regex.Pattern.compile("^(http://127\\.0\\.0\\.1:\\d+/)([0-9a-f]{40})/");
    // Legendado: o vídeo já carrega enquanto a legenda baixa; só dá play sem legenda depois disso
    private static final long SUBTITLE_WAIT_MS = 7000;
    private static final long SUBTITLE_LOAD_MS = 8000;
    // tocando há um tempo e nada de legenda: avisa (antes o filme seguia sem ela, calado)
    private static final long MISSING_SUBTITLE_MS = 20000;
    // marca a legenda baixada nas faixas do player (para não confundir com a embutida no arquivo)
    private static final String DOWNLOADED_SUBTITLE_ID = "mystream-baixada";
    // últimos 60 s do episódio: o botão "Próximo episódio" aparece sozinho, já selecionado
    private static final long NEXT_PROMPT_MS = 60000;
    public static final String RESULT_TIME_MS = "timeMs";
    public static final String RESULT_DURATION_MS = "durationMs";
    public static final String RESULT_ENDED = "ended";
    public static final String RESULT_ERROR = "error";
    public static final String RESULT_NEXT = "next";
    // Voltar enquanto ainda esperava a fonte (início automático / próximo episódio)
    public static final String RESULT_CANCELLED = "cancelled";
    // fechado pelo app (o início automático desistiu): não avisa a página
    public static final String RESULT_SILENT = "silent";
    // o próximo episódio não chegou a tempo (a página não mandou a fonte)
    public static final String RESULT_TIMED_OUT = "timedOut";
    // progresso mandado para a página enquanto toca (Continuar assistindo), sem fechar o player:
    // assim Home, desligar a TV ou o sistema matar o app não perdem o ponto onde parou
    private static final long PROGRESS_EVERY_MS = 15000;
    // "Próximo episódio" sem fonte pronta: espera a página escolher no máximo isto
    private static final long NEXT_WAIT_MS = 45000;

    // player aberto agora (para receber as legendas que chegam depois pela ponte JS)
    private static java.lang.ref.WeakReference<PlayerActivity> current;
    // startActivity já pedido e a tela ainda não foi criada: o que chegar nesse meio-tempo espera aqui
    private static long launchingSince;
    private static PlayRequest pendingRequest;
    private static final long LAUNCH_GRACE_MS = 8000;

    private static final long OVERLAY_TIMEOUT_MS = 4000;
    // frases da tela de carregamento: brincadeiras de cinema no lugar de avisos como "Fonte lenta.
    // Trocando para outra…". O motivo da troca de fonte fica só no log.
    private static final String[] LOADING_JOKES = {
        "Calibrando o projetor…",
        "Estourando a pipoca…",
        "Apagando as luzes da sala…",
        "Ajustando o foco…",
        "Rebobinando a fita…",
        "Pulando os trailers…",
        "Acordando o projecionista…",
        "Limpando a lente…",
        "Pedindo silêncio na sala…",
        "Arrumando as poltronas…",
        "Batendo a claquete…",
        "Afinando o som da sala…",
    };
    private static final long JOKE_MS = 2800;
    private static final long JOKE_FADE_MS = 180;
    // passos ao segurar ◀▶ (segundos); sobe um degrau a cada segundo segurando
    private static final int[] SEEK_STEPS_S = { 10, 20, 30, 45, 60, 90, 120 };
    private static final long STEP_INTERVAL_MS = 350;
    // identidade "Cinema Tátil": champagne no progresso, off-white no texto, titanium no secundário
    private static final int ACCENT = 0xFFD8D2C7;
    private static final int TEXT = 0xFFF4F4F6;
    private static final int MUTED = 0xFF8E929F;
    private static final int OBSIDIAN = 0xFF0C0D10;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private ExoPlayer player;
    private View loading;
    private View buffering;
    private View overlay;
    private TimeBar timeBar;
    private TextView currentText;
    private TextView remainingText;
    private PlayState playState;
    private Typeface sansFont;
    private Typeface displayFont;
    private Typeface monoFont;
    private TextView message;
    private boolean ended;
    private String error;

    // próximo episódio
    private boolean hasNext;
    // próximo episódio já escolhido pela página (toca direto) e se já foi aquecido
    private PlayRequest queuedNext;
    private boolean nextWarmed;
    // tocando o próximo que estava pronto (a página ainda vai mandar o mesmo episódio)
    private String playingQueued;
    private String currentEpisode = "";
    private long lastProgressAt;
    private boolean timedOut;
    private static final long WARM_NEXT_BEFORE_END_MS = 120000;
    private static final int WARM_HEAD_BYTES = 8 * 1024 * 1024;
    private static final int WARM_TAIL_BYTES = 2 * 1024 * 1024;
    private boolean nextSelected;
    private boolean nextPrompted;
    private boolean nextDismissed;
    private boolean goNext;
    private TextView nextButton;

    // tela de carregamento (logo/nome) e título da barra; trocam quando chega outro episódio
    private TextView brandName;
    private ImageView brandImage;
    private TextView overlayTitle;
    private TextView brandEpisode;
    private String brandLogo;
    // cada fonte carregada ganha um número: respostas atrasadas da fonte anterior são ignoradas
    private int generation;
    private boolean silent;

    // troca automática de fonte
    private final androidx.media3.datasource.DefaultHttpDataSource.Factory http = new androidx.media3.datasource.DefaultHttpDataSource.Factory();
    private final HlsRedirect hls = new HlsRedirect();
    private final java.util.ArrayList<String> fallbackUrls = new java.util.ArrayList<>();
    private boolean sourceReady;
    private long sourceStartedAt;
    private boolean serverRetried;
    // travada no meio do filme: desde quando, até onde o buffer foi e quando ele andou
    private long stallSince;
    private long stallBuffered;
    private long stallProgressAt;
    // fora da frente (Home, outro app): nada pode começar a tocar atrás da tela
    private boolean stopped;
    // a fonte atual já foi conferida: tem vídeo que esta TV decodifica
    private boolean videoChecked;
    // as faixas desta fonte já foram conferidas atrás de legenda do Brasil embutida
    private boolean embeddedChecked;
    private SubtitleLoader.Result currentSubtitle;
    // baixada e deixada de lado porque o vídeo já tem a do Brasil embutida; vale se a fonte trocar
    private SubtitleLoader.Result skippedSubtitle;
    private TextView loadingHint;
    private int jokeIndex;

    // painel "Áudio e legendas"
    private android.widget.ScrollView tracksPanel;
    private LinearLayout tracksList;
    private final java.util.ArrayList<TrackRow> trackRows = new java.util.ArrayList<>();
    private int trackFocus;

    // pular abertura/resumo e hora dos créditos (ms; -1 = sem dado)
    private long introStart = -1, introEnd = -1, recapStart = -1, recapEnd = -1, outroStart = -1;
    private long skippedSegment = -1;
    private TextView skipButton;

    // legendas (Legendado)
    private String url;
    private long startMs;
    private boolean showSubtitles;
    private boolean playStarted;
    private boolean subtitleApplied;
    private boolean subtitlesChosen; // a pessoa escolheu a legenda no painel
    private boolean loadingSubtitles;
    private final java.util.ArrayList<String> subtitleQueue = new java.util.ArrayList<>();
    private final java.util.HashSet<String> triedSubtitles = new java.util.HashSet<>();

    // busca segurando ◀▶
    private int seekDirection;
    private long seekStartedAt;
    private long lastStepAt;
    private long seekTarget = -1;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        Intent intent = getIntent();
        String title = intent.getStringExtra(EXTRA_TITLE);
        String logo = intent.getStringExtra(EXTRA_LOGO);
        current = new java.lang.ref.WeakReference<>(this);
        launchingSince = 0;
        PlayRequest request = pendingRequest;
        pendingRequest = null;

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        PlayerView video = new PlayerView(this);
        video.setUseController(false);
        video.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        video.setShutterBackgroundColor(Color.BLACK);
        video.setKeepContentOnPlayerReset(true);
        root.addView(video, match());

        buffering = spinner();
        buffering.setVisibility(View.GONE);
        root.addView(buffering, new FrameLayout.LayoutParams(dp(52), dp(52), Gravity.CENTER));
        loading = buildLoading();
        root.addView(loading, match());
        overlay = buildOverlay();
        overlay.setVisibility(View.GONE);
        root.addView(overlay, match());
        nextButton = buildNextButton();
        nextButton.setVisibility(View.GONE);
        FrameLayout.LayoutParams nextParams = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.END);
        nextParams.setMargins(0, dp(30), dp(48), 0);
        root.addView(nextButton, nextParams);
        skipButton = buildNextButton();
        skipButton.setVisibility(View.GONE);
        FrameLayout.LayoutParams skipParams = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.END);
        skipParams.setMargins(0, 0, dp(48), dp(96));
        root.addView(skipButton, skipParams);
        tracksPanel = buildTracksPanel();
        root.addView(tracksPanel, new FrameLayout.LayoutParams(dp(380), ViewGroup.LayoutParams.MATCH_PARENT, Gravity.END));
        message = text(18, Color.WHITE, false);
        message.setGravity(Gravity.CENTER);
        message.setVisibility(View.GONE);
        root.addView(message, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        setContentView(root);

        // Começa a tocar com 1 s de vídeo no buffer (padrão: 2,5 s). Em torrent isso é o que mais
        // pesa no tempo até a primeira imagem; depois o buffer cresce normalmente até 50 s.
        player = new ExoPlayer.Builder(this)
                .setLoadControl(new androidx.media3.exoplayer.DefaultLoadControl.Builder()
                        .setBufferDurationsMs(15000, 50000, 1000, 6000)
                        // depois de travar, só volta com 6 s guardados: com 2 s um torrent fraco
                        // tocava e parava de novo em seguida (engasgos em série)
                        // O buffer fica na memória do app (teto de 160–256 MB nesta TV). O padrão
                        // (~128 MB de vídeo) enchia com 1080p HEVC de Blu-ray: o Android passava a
                        // limpar memória sem parar e o controle deixava de responder (até o Voltar).
                        .setTargetBufferBytes(48 * 1024 * 1024)
                        .setPrioritizeTimeOverSizeThresholds(false)
                        .build())
                // Torrent novo: o servidor local só responde quando acha peers e o começo do
                // arquivo; o padrão (8 s) desistia antes disso e mostrava erro.
                .setMediaSourceFactory(new androidx.media3.exoplayer.source.DefaultMediaSourceFactory(
                        new androidx.media3.datasource.DefaultDataSource.Factory(this, http
                                .setConnectTimeoutMs(15000)
                                .setReadTimeoutMs(45000)
                                .setTransferListener(hls)
                                .setAllowCrossProtocolRedirects(true))))
                // pausa quando outro app (ou o Assistente) toma o áudio e quando o fone desconecta
                .setAudioAttributes(new androidx.media3.common.AudioAttributes.Builder()
                        .setUsage(androidx.media3.common.C.USAGE_MEDIA)
                        .setContentType(androidx.media3.common.C.AUDIO_CONTENT_TYPE_MOVIE)
                        .build(), true)
                .setHandleAudioBecomingNoisy(true)
                .build();
        video.setPlayer(player);
        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY && !sourceReady && url != null) {
                    sourceReady = true;
                    handler.removeCallbacks(startupWatchdog);
                }
                // legendado esperando a legenda: o vídeo já está pronto, mas o loading continua
                // (playStarted sem playWhenReady: outro app ficou com o áudio; aparece pausado)
                if (state == Player.STATE_READY && (player.getPlayWhenReady() || playStarted && !stopped)) loading.setVisibility(View.GONE);
                // travou para carregar no meio do filme: loading no centro, por cima da imagem
                buffering.setVisibility(state == Player.STATE_BUFFERING && loading.getVisibility() != View.VISIBLE ? View.VISIBLE : View.GONE);
                if (state == Player.STATE_ENDED && url != null) {
                    ended = true;
                    // série: o próximo episódio começa sozinho, sem sair desta tela
                    if (hasNext) startNext();
                    else finish();
                }
                refresh();
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (isPlaying) loading.setVisibility(View.GONE);
                // só pausa de verdade (OK): recarregar a fonte para pôr a legenda não mostra a barra
                if (!isPlaying && !player.getPlayWhenReady() && playStarted && player.getPlaybackState() == Player.STATE_READY) showOverlay(false);
                else if (isPlaying) scheduleHide();
                refresh();
            }

            @Override
            public void onTracksChanged(androidx.media3.common.Tracks tracks) {
                // diagnóstico: qual áudio tocou (ex.: "áudio: ja" no legendado de anime)
                for (androidx.media3.common.Tracks.Group group : tracks.getGroups()) {
                    if (group.getType() != androidx.media3.common.C.TRACK_TYPE_AUDIO) continue;
                    for (int i = 0; i < group.length; i++) {
                        if (group.isTrackSelected(i)) android.util.Log.i("MyStreamPlayer", "áudio: " + group.getTrackFormat(i).language + " (de " + audioTrackList(tracks) + ")");
                    }
                }
                avoidPortugalSubtitle(tracks);
                preferEmbeddedBrazil(tracks);
                logSubtitle(tracks);
                checkVideoDecodable(tracks);
            }

            @Override
            public void onPlayerError(PlaybackException exception) {
                if (url == null) return;
                handlePlaybackError(exception);
            }
        });
        video.getSubtitleView().setStyle(new androidx.media3.ui.CaptionStyleCompat(
                Color.WHITE, Color.TRANSPARENT, Color.TRANSPARENT,
                androidx.media3.ui.CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW, Color.BLACK, Typeface.DEFAULT_BOLD));
        video.getSubtitleView().setFractionalTextSize(0.055f);
        setBrand(title, logo, intent.getStringExtra(EXTRA_EPISODE), intent.getStringExtra(EXTRA_EPISODE_TITLE));
        // Sem fonte: abriu só a tela de carregamento (início automático); a fonte chega por load()
        if (request != null) load(request);
        handler.post(ticker);
    }

    /** O app pediu para abrir o player (a tela ainda vai ser criada). */
    static void launching(PlayRequest request) {
        launchingSince = System.currentTimeMillis();
        pendingRequest = request;
    }

    static boolean isLaunching() {
        return launchingSince > 0 && System.currentTimeMillis() - launchingSince < LAUNCH_GRACE_MS;
    }

    /** Entrega a fonte ao player aberto ou abrindo. false = não há player: o app abre um. */
    static boolean deliver(PlayRequest request) {
        PlayerActivity open = currentActivity();
        if (open != null) {
            open.load(request);
            return true;
        }
        if (isLaunching()) {
            pendingRequest = request;
            return true;
        }
        return false;
    }

    /**
     * Ponte JS: o nome do episódio chegou (traduzido) depois de o player abrir. Só troca se ainda
     * é o mesmo episódio; nunca abre um player.
     */
    static void setEpisodeTitleOnCurrent(String episode, String episodeTitle) {
        PlayerActivity activity = currentActivity();
        if (activity == null || activity.url == null || episode == null || !episode.equals(activity.currentEpisode)) return;
        activity.setBrand(null, null, episode, episodeTitle);
    }

    /** Ponte JS: o próximo episódio já escolhido (toca direto no "Próximo" / no fim deste). */
    static void queueNextOnCurrent(PlayRequest request) {
        PlayerActivity activity = currentActivity();
        if (activity == null || activity.url == null || !activity.hasNext) return;
        if (request.url.equals(activity.url)) return;
        activity.queuedNext = request;
        activity.nextWarmed = false;
        android.util.Log.i("MyStreamPlayer", "próximo pronto: " + request.episode + " " + request.url);
    }

    private void load(PlayRequest request) {
        // A página chegou ao episódio que já está tocando (veio do "Próximo" pronto): não reinicia
        // o vídeo; só aproveita o que ela trouxe a mais (reservas, legendas, próximo do próximo).
        if (playingQueued != null && playingQueued.equals(url) && request.episode.equals(currentEpisode)) {
            playingQueued = null;
            hasNext = request.hasNext;
            // a página pode trazer o nome do episódio já traduzido
            setBrand(request.title, request.logo, request.episode, request.episodeTitle);
            // a fonte que a página acabou de escolher (corrida recente) vira a 1ª reserva: a
            // pronta foi escolhida há muitos minutos e pode ter ficado sem conexões
            if (!sourceReady && !request.url.equals(url) && !fallbackUrls.contains(request.url)) fallbackUrls.add(0, request.url);
            for (String reserve : request.fallbacks) {
                if (!reserve.equals(url) && !fallbackUrls.contains(reserve)) fallbackUrls.add(reserve);
            }
            // ainda sem imagem e antes sem reservas (watchdog parado): vigia com o tempo que resta
            if (!sourceReady && !fallbackUrls.isEmpty()) {
                long left = STARTUP_TIMEOUT_MS - (System.currentTimeMillis() - sourceStartedAt);
                handler.removeCallbacks(startupWatchdog);
                handler.postDelayed(startupWatchdog, Math.max(0, left));
            }
            if (!request.audioLanguages.isEmpty()) setAudioLanguagesOnCurrent(request.audioLanguages);
            if (!request.subtitles.isEmpty()) offerSubtitles(request.subtitles);
            updateNext();
            return;
        }
        playingQueued = null;
        load(request.url, request.title, request.logo, request.episode, request.episodeTitle, request.startMs, request.showSubtitles,
                request.subtitles, request.hasNext, request.fallbacks, request.audioLanguages);
    }

    /** Player aberto agora (ou null). */
    static PlayerActivity currentActivity() {
        PlayerActivity activity = current != null ? current.get() : null;
        return activity != null && !activity.isFinishing() ? activity : null;
    }

    /** Esperando a fonte (tela de carregamento, sem vídeo)? */
    boolean isWaiting() {
        return url == null;
    }

    /** O app desistiu do início automático (ex.: o episódio não tem o áudio escolhido). */
    void closeSilently() {
        silent = true;
        finish();
    }

    /** Toca uma fonte. Chamado ao abrir e quando chega o próximo episódio (mesma tela). */
    void load(String url, String title, String logo, String episode, String episodeTitle, long startMs, boolean showSubtitles, java.util.List<String> subtitles, boolean hasNext, java.util.List<String> fallbacks, java.util.List<String> audioLanguages) {
        if (player == null || url == null) return;
        android.util.Log.i("MyStreamPlayer", "abrindo " + url + " em " + startMs + " ms");
        generation++;
        handler.removeCallbacks(subtitleDeadline);
        handler.removeCallbacks(missingSubtitle);
        handler.removeCallbacks(nextTimeout);
        lastProgressAt = System.currentTimeMillis();
        setBrand(title, logo, episode, episodeTitle);
        this.url = url;
        currentEpisode = episode != null ? episode : "";
        queuedNext = null;
        nextWarmed = false;
        this.startMs = startMs;
        this.showSubtitles = showSubtitles;
        this.hasNext = hasNext;
        ended = false;
        goNext = false;
        error = null;
        playStarted = false;
        subtitleApplied = false;
        subtitlesChosen = false;
        loadingSubtitles = false;
        subtitleQueue.clear();
        triedSubtitles.clear();
        nextSelected = false;
        nextPrompted = false;
        nextDismissed = false;
        message.setVisibility(View.GONE);
        handler.removeCallbacks(closeAfterMessage);
        closeTracks();
        stallSince = 0;
        startJokes();
        fallbackUrls.clear();
        if (fallbacks != null) fallbackUrls.addAll(fallbacks);
        sourceReady = false;
        sourceStartedAt = System.currentTimeMillis();
        serverRetried = false;
        videoChecked = false;
        currentSubtitle = null;
        skippedSubtitle = null;
        introStart = introEnd = recapStart = recapEnd = outroStart = -1;
        skippedSegment = -1;
        skipButton.setVisibility(View.GONE);
        handler.removeCallbacks(startupWatchdog);
        handler.postDelayed(startupWatchdog, STARTUP_TIMEOUT_MS);
        // Legendado: português (embutido no vídeo ou baixado). Dublado: sem legenda.
        // Áudio: dublado = português; legendado = o original. Sem isso, arquivo "Dual Audio" tocava
        // a faixa marcada como padrão (ex.: anime em inglês).
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setPreferredTextLanguages("pt-BR", "pob", "pt", "por")
                .setPreferredAudioLanguages(audioPreference(audioLanguages, showSubtitles))
                .setTrackTypeDisabled(androidx.media3.common.C.TRACK_TYPE_TEXT, !showSubtitles)
                .clearOverridesOfType(androidx.media3.common.C.TRACK_TYPE_AUDIO)
                .clearOverridesOfType(androidx.media3.common.C.TRACK_TYPE_TEXT)
                .build());
        // O vídeo começa a carregar já. Legendado: o play espera a legenda (que baixa em
        // paralelo) até SUBTITLE_WAIT_MS; o tempo de início é o maior dos dois, não a soma.
        prepare(null, startMs, !showSubtitles);
        if (showSubtitles) {
            handler.postDelayed(subtitleDeadline, SUBTITLE_WAIT_MS);
            handler.postDelayed(missingSubtitle, MISSING_SUBTITLE_MS);
            if (subtitles != null) offerSubtitles(subtitles);
        }
        updateNext();
    }

    /**
     * Próximo episódio sem sair do player: avisa o app (salva o progresso e escolhe a fonte do
     * próximo) e fica na tela de carregamento até ela chegar por load().
     */
    private void startNext() {
        if (player == null) return;
        PlayRequest ready = queuedNext;
        JSONObject detail = progress();
        try {
            detail.put("next", true);
            // a página vai direto para o player do próximo (a fonte que ela mesma preparou)
            detail.put("queued", ready != null);
        } catch (org.json.JSONException ignored) {
            // campo simples
        }
        MainActivity.dispatchPlayerEvent(detail);
        if (ready != null) {
            // já escolhido e aquecido: toca agora; a página alcança depois (load acima não reinicia)
            overlay.setVisibility(View.GONE);
            nextButton.setVisibility(View.GONE);
            buffering.setVisibility(View.GONE);
            loading.setVisibility(View.VISIBLE);
            player.stop();
            player.clearMediaItems();
            load(ready.url, ready.title, ready.logo, ready.episode, ready.episodeTitle, 0, ready.showSubtitles,
                    ready.subtitles, ready.hasNext, ready.fallbacks, ready.audioLanguages);
            playingQueued = ready.url;
            return;
        }
        url = null;
        generation++;
        handler.removeCallbacks(subtitleDeadline);
        handler.removeCallbacks(missingSubtitle);
        handler.removeCallbacks(hideOverlay);
        handler.removeCallbacks(startupWatchdog);
        skipButton.setVisibility(View.GONE);
        seekDirection = 0;
        seekTarget = -1;
        hasNext = false;
        nextSelected = false;
        player.stop();
        player.clearMediaItems();
        overlay.setVisibility(View.GONE);
        nextButton.setVisibility(View.GONE);
        buffering.setVisibility(View.GONE);
        loading.setVisibility(View.VISIBLE);
        startJokes();
        // A página escolhe a fonte do próximo e manda por load(). Se ela não mandar (addon que
        // não responde, tela que não começou sozinha…), não fica carregando para sempre.
        handler.removeCallbacks(nextTimeout);
        handler.postDelayed(nextTimeout, NEXT_WAIT_MS);
    }

    // a fonte do próximo episódio não chegou: avisa e volta para a tela do episódio
    private final Runnable nextTimeout = () -> {
        if (url != null || isFinishing()) return;
        android.util.Log.w("MyStreamPlayer", "próximo episódio sem fonte depois de " + NEXT_WAIT_MS + " ms");
        message.setText("Não foi possível abrir o próximo episódio agora.");
        message.setVisibility(View.VISIBLE);
        handler.postDelayed(() -> {
            if (url != null || isFinishing()) return; // a fonte chegou nesse meio-tempo
            timedOut = true;
            finish();
        }, 2500);
    };

    // ---------- frases da tela de carregamento ----------

    /** Começa as frases, de um ponto sorteado, enquanto a tela de carregamento estiver na frente. */
    private void startJokes() {
        handler.removeCallbacks(rotateJoke);
        jokeIndex = (int) (Math.random() * LOADING_JOKES.length);
        loadingHint.animate().cancel();
        loadingHint.setAlpha(1f);
        loadingHint.setText(LOADING_JOKES[jokeIndex]);
        loadingHint.setVisibility(View.VISIBLE);
        handler.postDelayed(rotateJoke, JOKE_MS);
    }

    /** Trocou de fonte ou religou o servidor: passa já para a próxima frase, sem aviso de erro. */
    private void nextJoke() {
        handler.removeCallbacks(rotateJoke);
        rotateJoke.run();
    }

    // próxima frase com fade (só opacidade); para sozinha quando o vídeo começa
    private final Runnable rotateJoke = new Runnable() {
        @Override
        public void run() {
            if (loading.getVisibility() != View.VISIBLE) return;
            jokeIndex = (jokeIndex + 1) % LOADING_JOKES.length;
            final String next = LOADING_JOKES[jokeIndex];
            loadingHint.setVisibility(View.VISIBLE);
            loadingHint.animate().cancel();
            loadingHint.animate().alpha(0f).setDuration(JOKE_FADE_MS).withEndAction(() -> {
                loadingHint.setText(next);
                loadingHint.animate().alpha(1f).setDuration(JOKE_FADE_MS);
            });
            handler.postDelayed(this, JOKE_MS);
        }
    };

    // ---------- troca automática de fonte / erros ----------

    // A fonte não ficou pronta a tempo: tenta a reserva (sem sair da tela de carregamento). Sem
    // reserva, espera até o limite e avisa: a tela de carregamento nunca fica para sempre.
    private final Runnable startupWatchdog = () -> {
        if (url == null || sourceReady) return;
        final String checking = url;
        final long elapsed = System.currentTimeMillis() - sourceStartedAt;
        java.util.regex.Matcher torrent = LOCAL_TORRENT.matcher(checking);
        if (torrent.find()) {
            // Torrent: pergunta ao servidor local se ele achou peers / está baixando
            final String stats = torrent.group(1) + torrent.group(2) + "/stats.json";
            new Thread(() -> {
                boolean alive = torrentAlive(stats);
                handler.post(() -> {
                    if (url == null || !checking.equals(url) || sourceReady) return;
                    // vivo (peers/baixando): continua esperando — trocar recomeçaria do zero numa
                    // fonte quase sempre pior. Só troca torrent morto (sem peers e sem download).
                    if (keepWaiting(alive, elapsed, TORRENT_PATIENCE_MS, !fallbackUrls.isEmpty())) handler.postDelayed(this.startupWatchdog, PROGRESS_RECHECK_MS);
                    else giveUpSource(alive ? "torrent lento demais" : "torrent sem conexões");
                });
            }, "torrent-stats").start();
            return;
        }
        // Link direto (debrid/HTTP): já chegando dados? espera mais um pouco
        boolean receiving = player.getTotalBufferedDuration() > 0 || player.getBufferedPosition() > player.getCurrentPosition();
        if (keepWaiting(receiving, elapsed, MAX_PATIENCE_MS, !fallbackUrls.isEmpty())) {
            handler.postDelayed(this.startupWatchdog, PROGRESS_RECHECK_MS);
            return;
        }
        giveUpSource("fonte lenta");
    };

    /** Vale esperar mais? Fonte viva, até o limite dela; morta, só se não há outra para tentar. */
    static boolean keepWaiting(boolean alive, long elapsedMs, long patienceMs, boolean hasReserve) {
        if (alive) return elapsedMs < patienceMs;
        return !hasReserve && elapsedMs < MAX_PATIENCE_MS;
    }

    private void giveUpSource(String reason) {
        stallSince = 0;
        if (!fallbackUrls.isEmpty()) {
            switchSource(reason);
            return;
        }
        android.util.Log.w("MyStreamPlayer", reason + "; sem reserva");
        error = "SOURCE_TIMEOUT";
        showFatal("Esta fonte parou de responder. Tente de novo em instantes.");
    }

    /** Travou no meio do filme e não volta: troca de fonte no mesmo ponto (ou avisa e fecha). */
    private void checkStall() {
        boolean stalled = player != null && url != null && sourceReady && !stopped && player.getPlayWhenReady()
                && player.getPlaybackState() == Player.STATE_BUFFERING && message.getVisibility() != View.VISIBLE;
        if (!stalled) {
            stallSince = 0;
            return;
        }
        long now = System.currentTimeMillis();
        long buffered = player.getBufferedPosition();
        if (stallSince == 0) {
            stallSince = now;
            stallProgressAt = now;
            stallBuffered = buffered;
        } else if (buffered > stallBuffered) {
            stallProgressAt = now;
            stallBuffered = buffered;
        }
        if (now - stallProgressAt >= STALL_NO_DATA_MS || now - stallSince >= STALL_MAX_MS) giveUpSource("travou no meio do vídeo");
    }

    // peers conectados ou download andando segundo o servidor local
    private static boolean torrentAlive(String statsUrl) {
        try {
            HttpURLConnection connection = (HttpURLConnection) new URL(statsUrl).openConnection();
            connection.setConnectTimeout(2000);
            connection.setReadTimeout(3000);
            try (InputStream input = connection.getInputStream()) {
                java.io.ByteArrayOutputStream body = new java.io.ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int read;
                while ((read = input.read(buffer)) != -1 && body.size() < 256 * 1024) body.write(buffer, 0, read);
                JSONObject stats = new JSONObject(body.toString("UTF-8"));
                return stats.optInt("peers", 0) > 0 || stats.optDouble("downloadSpeed", 0) > 0 || stats.optLong("downloaded", 0) > 0;
            } finally {
                connection.disconnect();
            }
        } catch (Exception error) {
            return false; // sem resposta: trata como sem conexões
        }
    }

    private void switchSource(String reason) {
        if (fallbackUrls.isEmpty()) return;
        String reserve = fallbackUrls.remove(0);
        android.util.Log.i("MyStreamPlayer", reason + "; trocando para a reserva " + reserve);
        url = reserve;
        sourceReady = false;
        if (showSubtitles) subtitlesChosen = false; // a faixa escolhida era do outro arquivo
        videoChecked = false; // outro arquivo: confere de novo se esta TV decodifica o vídeo
        stallSince = 0;
        sourceStartedAt = System.currentTimeMillis();
        long position = playStarted && player.getCurrentPosition() > 0 ? player.getCurrentPosition() : startMs;
        nextJoke();
        if (loading.getVisibility() != View.VISIBLE) buffering.setVisibility(View.VISIBLE);
        message.setVisibility(View.GONE);
        if (currentSubtitle == null && skippedSubtitle != null) {
            // a embutida era do arquivo anterior; a outra fonte pode não ter: entra a baixada
            currentSubtitle = skippedSubtitle;
            skippedSubtitle = null;
            player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                    .clearOverridesOfType(androidx.media3.common.C.TRACK_TYPE_TEXT)
                    .build());
        }
        prepare(currentSubtitle, position, playStarted || !showSubtitles);
        handler.removeCallbacks(startupWatchdog);
        handler.postDelayed(startupWatchdog, FALLBACK_TIMEOUT_MS);
    }

    private void handlePlaybackError(PlaybackException exception) {
        error = exception.getErrorCodeName();
        android.util.Log.w("MyStreamPlayer", "erro na fonte: " + error, exception);
        if (!isOnline()) {
            showFatal("Sem conexão com a internet. Verifique a rede e tente de novo.");
            return;
        }
        // o servidor de torrents local caiu: liga de novo e tenta a mesma fonte uma vez
        if (url != null && url.startsWith("http://127.0.0.1") && causedBy(exception, java.net.ConnectException.class) && !serverRetried) {
            serverRetried = true;
            android.util.Log.i("MyStreamPlayer", "servidor de streaming caiu; ligando de novo");
            nextJoke();
            MainActivity.startStreamingServer(this);
            final String retrying = url;
            final long position = playStarted ? player.getCurrentPosition() : startMs;
            handler.postDelayed(() -> {
                if (retrying.equals(url)) prepare(currentSubtitle, position, playStarted || !showSubtitles);
            }, 3000);
            return;
        }
        // o link não dizia que era HLS (só o endereço para onde ele redireciona): abre como HLS
        if (exception.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED && hls.playlistFor(url) == null && hls.accept(url)) {
            android.util.Log.i("MyStreamPlayer", "a fonte é HLS; abrindo a lista");
            prepare(currentSubtitle, playStarted ? player.getCurrentPosition() : startMs, playStarted || !showSubtitles);
            return;
        }
        if (!fallbackUrls.isEmpty()) {
            switchSource("erro na fonte");
            return;
        }
        showFatal("Não foi possível tocar este título agora. Tente de novo em instantes.");
    }

    /**
     * O arquivo tem vídeo, mas nenhuma faixa de vídeo que esta TV decodifica (ex.: Dolby Vision
     * perfil 5 numa TV sem Dolby Vision, AV1 sem decodificador). O ExoPlayer não dá erro: toca só
     * o áudio com a tela preta. Trata como fonte com problema e troca para a reserva.
     */
    private void checkVideoDecodable(androidx.media3.common.Tracks tracks) {
        if (videoChecked || url == null) return;
        boolean hasVideo = false;
        boolean playable = false;
        StringBuilder formats = new StringBuilder();
        for (androidx.media3.common.Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != androidx.media3.common.C.TRACK_TYPE_VIDEO) continue;
            hasVideo = true;
            for (int i = 0; i < group.length; i++) {
                androidx.media3.common.Format format = group.getTrackFormat(i);
                formats.append(format.sampleMimeType).append(' ').append(format.codecs).append("; ");
                // "excede a capacidade" (ex.: nível HEVC acima do anunciado) ainda toca: o
                // ExoPlayer seleciona essas faixas; só "sem decodificador" é tela preta
                if (group.isTrackSupported(i, true)) playable = true;
            }
        }
        if (!hasVideo) return; // ainda lendo o arquivo
        videoChecked = true;
        if (playable) return;
        android.util.Log.w("MyStreamPlayer", "vídeo sem decodificador nesta TV: " + formats);
        error = "VIDEO_UNSUPPORTED";
        if (!fallbackUrls.isEmpty()) {
            switchSource("vídeo sem decodificador nesta TV");
            return;
        }
        showFatal("Esta TV não consegue mostrar o vídeo desta fonte. Tente a outra opção de áudio.");
    }

    private void showFatal(String text) {
        handler.removeCallbacks(startupWatchdog);
        message.setText(text);
        message.setVisibility(View.VISIBLE);
        handler.removeCallbacks(closeAfterMessage);
        handler.postDelayed(closeAfterMessage, 3500);
    }

    private final Runnable closeAfterMessage = this::finish;

    private boolean isOnline() {
        android.net.ConnectivityManager connectivity = (android.net.ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        if (connectivity == null) return true;
        android.net.NetworkInfo info = connectivity.getActiveNetworkInfo();
        return info != null && info.isConnected();
    }

    private static boolean causedBy(Throwable error, Class<? extends Throwable> type) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (type.isInstance(cause)) return true;
        }
        return false;
    }

    // ---------- pular abertura / resumo ----------

    /** Ponte JS: tempos da abertura/resumo/créditos deste episódio (ms; -1 = sem dado). */
    static void setSkipsOnCurrent(long introStartMs, long introEndMs, long recapStartMs, long recapEndMs, long outroStartMs) {
        PlayerActivity activity = currentActivity();
        if (activity == null || activity.url == null) return;
        activity.introStart = introStartMs;
        activity.introEnd = introEndMs;
        activity.recapStart = recapStartMs;
        activity.recapEnd = recapEndMs;
        activity.outroStart = outroStartMs;
    }

    // segmento em que o vídeo está agora: [início, fim] ou null
    private long[] currentSkip() {
        if (player == null || url == null || seekDirection != 0) return null;
        long position = player.getCurrentPosition();
        // some 2 s antes do fim do trecho (não vale mais a pena pular)
        if (introStart >= 0 && position >= introStart && position < introEnd - 2000) return new long[] { introStart, introEnd, 0 };
        if (recapStart >= 0 && position >= recapStart && position < recapEnd - 2000) return new long[] { recapStart, recapEnd, 1 };
        return null;
    }

    private void updateSkip() {
        if (skipButton == null) return;
        long[] skip = currentSkip();
        boolean show = skip != null && skip[0] != skippedSegment && loading.getVisibility() != View.VISIBLE;
        if (show) {
            skipButton.setText(skip[2] == 0 ? "Pular abertura  ›" : "Pular resumo  ›");
            // fica sempre selecionado: OK pula
            GradientDrawable background = (GradientDrawable) skipButton.getBackground();
            background.setColor(TEXT);
            background.setStroke(dp(1), TEXT);
            skipButton.setTextColor(OBSIDIAN);
        }
        skipButton.setVisibility(show ? View.VISIBLE : View.GONE);
    }

    private boolean skipNow() {
        long[] skip = currentSkip();
        if (skip == null || skipButton.getVisibility() != View.VISIBLE) return false;
        skippedSegment = skip[0];
        player.seekTo(skip[1]);
        skipButton.setVisibility(View.GONE);
        return true;
    }

    private JSONObject progress() {
        JSONObject detail = new JSONObject();
        try {
            detail.put("timeMs", player != null ? player.getCurrentPosition() : 0);
            detail.put("durationMs", player != null ? Math.max(0, player.getDuration()) : 0);
            detail.put("ended", ended);
            // a página só salva o tempo no episódio certo (o player pode já estar no próximo)
            detail.put("episode", currentEpisode);
        } catch (org.json.JSONException ignored) {
            // campos simples
        }
        return detail;
    }

    /** Ponto atual para a página salvar (Continuar assistindo) sem fechar o player. */
    private void reportProgress() {
        if (player == null || url == null || !playStarted || player.getCurrentPosition() <= 0) return;
        lastProgressAt = System.currentTimeMillis();
        MainActivity.dispatchEvent("mystream-native-progress", progress().toString());
    }

    /** Etiqueta mostrada: "T1EP1 · Piloto" com o nome; só "T1EP1" sem ele (ou se o nome é a etiqueta). */
    static String episodeLabel(String episode, String episodeTitle) {
        String tag = episode != null ? episode.trim() : "";
        String name = episodeTitle != null ? episodeTitle.trim() : "";
        if (tag.isEmpty()) return name;
        if (name.isEmpty() || name.equalsIgnoreCase(tag)) return tag;
        return tag + " · " + name;
    }

    /** Nome/logo da tela de carregamento e título da barra. */
    void setBrand(String title, String logo, String episode, String episodeTitle) {
        String name = title != null ? title : "";
        if (name.length() > 0 || brandName.getText().length() == 0) brandName.setText(name);
        if (episode != null) {
            String label = episodeLabel(episode, episodeTitle);
            brandEpisode.setText(label);
            brandEpisode.setVisibility(label.isEmpty() ? View.GONE : View.VISIBLE);
        }
        String tag = brandEpisode.getVisibility() == View.VISIBLE ? brandEpisode.getText().toString() : "";
        String shown = name.length() > 0 ? name : overlayTitle.getText().toString().split("   ")[0];
        // "Breaking Bad   T2EP4 · Piloto": o episódio em cinza, depois do nome
        android.text.SpannableString text = new android.text.SpannableString(tag.isEmpty() ? shown : shown + "   " + tag);
        if (!tag.isEmpty()) {
            text.setSpan(new android.text.style.ForegroundColorSpan(MUTED), shown.length(), text.length(), 0);
        }
        overlayTitle.setText(text);
        if (logo == null || !logo.startsWith("http") || logo.equals(brandLogo)) return;
        brandLogo = logo;
        // logo baixada em segundo plano; enquanto isso (ou se falhar) fica o nome em texto
        new Thread(() -> {
            Bitmap bitmap = download(logo);
            if (bitmap != null) handler.post(() -> {
                if (!logo.equals(brandLogo)) return;
                brandImage.setImageBitmap(bitmap);
                brandName.setVisibility(View.GONE);
            });
        }, "player-logo").start();
    }

    // ---------- faixa de áudio ----------

    private static String audioTrackList(androidx.media3.common.Tracks tracks) {
        StringBuilder list = new StringBuilder();
        for (androidx.media3.common.Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != androidx.media3.common.C.TRACK_TYPE_AUDIO) continue;
            for (int i = 0; i < group.length; i++) list.append(list.length() > 0 ? "," : "").append(group.getTrackFormat(i).language);
        }
        return list.toString();
    }

    private static String[] audioPreference(java.util.List<String> languages, boolean subtitled) {
        if (languages != null && !languages.isEmpty()) return languages.toArray(new String[0]);
        return subtitled ? new String[] { "en" } : new String[] { "pt-BR", "pt" };
    }

    /** Ponte JS: idioma original descoberto depois de o vídeo abrir (troca a faixa na hora). */
    static void setAudioLanguagesOnCurrent(java.util.List<String> languages) {
        PlayerActivity activity = currentActivity();
        if (activity == null || activity.player == null || languages == null || languages.isEmpty()) return;
        activity.player.setTrackSelectionParameters(activity.player.getTrackSelectionParameters().buildUpon()
                .setPreferredAudioLanguages(languages.toArray(new String[0]))
                .build());
    }

    // ---------- painel "Áudio e legendas" ----------

    /** Uma opção do painel: faixa de áudio, faixa de legenda ou "Desligada" (group = null). */
    private static final class TrackRow {
        TextView view;
        int type;
        androidx.media3.common.Tracks.Group group;
        int index;
        boolean selected;
    }

    private android.widget.ScrollView buildTracksPanel() {
        android.widget.ScrollView panel = new android.widget.ScrollView(this);
        panel.setBackgroundColor(0xF214161A);
        panel.setFocusable(false);
        panel.setVisibility(View.GONE);
        tracksList = new LinearLayout(this);
        tracksList.setOrientation(LinearLayout.VERTICAL);
        tracksList.setPadding(dp(28), dp(34), dp(40), dp(34));
        panel.addView(tracksList, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return panel;
    }

    private boolean tracksOpen() {
        return tracksPanel != null && tracksPanel.getVisibility() == View.VISIBLE;
    }

    private void openTracks() {
        if (player == null || url == null) return;
        fillTracks();
        if (trackRows.isEmpty()) return;
        trackFocus = 0;
        for (int i = trackRows.size() - 1; i >= 0; i--) if (trackRows.get(i).selected) trackFocus = i;
        styleTracks();
        overlay.setVisibility(View.GONE);
        nextSelected = false;
        updateNext();
        tracksPanel.scrollTo(0, 0);
        tracksPanel.setVisibility(View.VISIBLE);
    }

    private void closeTracks() {
        if (tracksPanel != null) tracksPanel.setVisibility(View.GONE);
    }

    private void fillTracks() {
        trackRows.clear();
        tracksList.removeAllViews();
        androidx.media3.common.Tracks tracks = player.getCurrentTracks();
        addTrackTitle("Áudio");
        addTracks(tracks, androidx.media3.common.C.TRACK_TYPE_AUDIO);
        addTrackTitle("Legendas");
        boolean noText = !tracks.isTypeSelected(androidx.media3.common.C.TRACK_TYPE_TEXT);
        addTrackRow("Desligadas", androidx.media3.common.C.TRACK_TYPE_TEXT, null, 0, noText);
        addTracks(tracks, androidx.media3.common.C.TRACK_TYPE_TEXT);
    }

    private void addTracks(androidx.media3.common.Tracks tracks, int type) {
        for (androidx.media3.common.Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != type) continue;
            for (int i = 0; i < group.length; i++) {
                if (!group.isTrackSupported(i)) continue; // esta TV não toca
                androidx.media3.common.Format format = group.getTrackFormat(i);
                String detail = isDownloadedSubtitle(format) ? "baixada" : format.label;
                addTrackRow(trackLabel(format.language, detail, format.channelCount), type, group, i, group.isTrackSelected(i));
            }
        }
    }

    /** "Português (Brasil) · 5.1 · Comentários do diretor" */
    static String trackLabel(String language, String detail, int channels) {
        String name = "Sem nome";
        if (language != null && !language.isEmpty() && !"und".equals(language)) {
            // "pob" é como os arquivos marcam o português do Brasil
            Locale locale = Locale.forLanguageTag("pob".equals(language) ? "pt-BR" : language.replace('_', '-'));
            String shown = locale.getDisplayName(new Locale("pt", "BR"));
            name = shown.isEmpty() ? language : shown.substring(0, 1).toUpperCase(Locale.ROOT) + shown.substring(1);
        } else if (detail != null && !detail.trim().isEmpty()) {
            name = detail.trim();
            detail = null;
        }
        if (channels >= 6) name += channels >= 8 ? " · 7.1" : " · 5.1";
        if (detail != null && !detail.trim().isEmpty() && !detail.trim().equalsIgnoreCase(name)) name += " · " + detail.trim();
        return name;
    }

    private void addTrackTitle(String title) {
        TextView view = text(14, MUTED, true);
        view.setText(title);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        params.topMargin = trackRows.isEmpty() ? 0 : dp(22);
        params.bottomMargin = dp(8);
        tracksList.addView(view, params);
    }

    private void addTrackRow(String label, int type, androidx.media3.common.Tracks.Group group, int index, boolean selected) {
        TrackRow row = new TrackRow();
        row.type = type;
        row.group = group;
        row.index = index;
        row.selected = selected;
        row.view = text(17, TEXT, true);
        row.view.setText((selected ? "✓  " : "") + label);
        row.view.setMaxLines(2);
        row.view.setEllipsize(android.text.TextUtils.TruncateAt.END);
        row.view.setPadding(dp(14), dp(11), dp(14), dp(11));
        GradientDrawable background = new GradientDrawable();
        background.setCornerRadius(dp(8));
        row.view.setBackground(background);
        tracksList.addView(row.view, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        trackRows.add(row);
    }

    private void styleTracks() {
        for (int i = 0; i < trackRows.size(); i++) {
            TextView view = trackRows.get(i).view;
            boolean focused = i == trackFocus;
            ((GradientDrawable) view.getBackground()).setColor(focused ? TEXT : Color.TRANSPARENT);
            view.setTextColor(focused ? OBSIDIAN : TEXT);
        }
        View focused = trackRows.get(trackFocus).view;
        focused.post(() -> tracksPanel.requestChildRectangleOnScreen(tracksList,
                new android.graphics.Rect(focused.getLeft(), focused.getTop() - dp(40), focused.getRight(), focused.getBottom() + dp(40)), true));
    }

    private boolean onTracksKey(int keyCode, KeyEvent event) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_UP:
                trackFocus = Math.max(0, trackFocus - 1);
                styleTracks();
                return true;
            case KeyEvent.KEYCODE_DPAD_DOWN:
                trackFocus = Math.min(trackRows.size() - 1, trackFocus + 1);
                styleTracks();
                return true;
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
                if (event.getRepeatCount() == 0) chooseTrack(trackRows.get(trackFocus));
                return true;
            case KeyEvent.KEYCODE_BACK:
            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_CAPTIONS:
            case KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK:
            case KeyEvent.KEYCODE_MENU:
                closeTracks();
                return true;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                closeTracks();
                togglePause();
                return true;
            default:
                return isPlayerKey(keyCode) || super.onKeyDown(keyCode, event);
        }
    }

    /** Vale para o vídeo aberto; Dublado/Legendado do título continua o que a pessoa escolheu. */
    private void chooseTrack(TrackRow row) {
        closeTracks();
        if (player == null) return;
        boolean text = row.type == androidx.media3.common.C.TRACK_TYPE_TEXT;
        androidx.media3.common.TrackSelectionParameters.Builder params = player.getTrackSelectionParameters().buildUpon();
        params.setTrackTypeDisabled(row.type, row.group == null);
        if (row.group == null) params.clearOverridesOfType(row.type);
        else params.setOverrideForType(new androidx.media3.common.TrackSelectionOverride(row.group.getMediaTrackGroup(), row.index));
        player.setTrackSelectionParameters(params.build());
        if (text) {
            // escolha da pessoa: as regras automáticas (Brasil, Portugal, baixada atrasada) não mexem mais
            showSubtitles = row.group != null;
            subtitlesChosen = true;
            subtitleApplied = true;
        }
    }

    // ---------- legendas ----------

    // Português de Portugal: "pt-PT", ou "pt"/"por" com Portugal/Europeu no nome da faixa
    private static boolean isPortugalSubtitle(androidx.media3.common.Format format) {
        String language = format.language != null ? format.language.toLowerCase(java.util.Locale.ROOT) : "";
        String label = format.label != null ? format.label.toLowerCase(java.util.Locale.ROOT) : "";
        if (language.startsWith("pt-pt") || language.startsWith("pt_pt")) return true;
        boolean portuguese = language.startsWith("pt") || language.startsWith("por") || label.contains("portugu");
        return portuguese && (label.contains("portugal") || label.contains("europe") || label.contains("pt-pt")
                || label.contains("(pt)") || label.contains("[pt]"));
    }

    private static boolean isBrazilSubtitle(androidx.media3.common.Format format) {
        String language = format.language != null ? format.language.toLowerCase(java.util.Locale.ROOT) : "";
        String label = format.label != null ? format.label.toLowerCase(java.util.Locale.ROOT) : "";
        return language.startsWith("pt-br") || language.startsWith("pt_br") || language.equals("pob")
                || label.contains("brasil") || label.contains("brazil") || label.contains("pt-br");
    }

    /**
     * Legenda embutida de Portugal selecionada: troca por uma do Brasil. Sem nenhuma do Brasil no
     * arquivo, desliga; a baixada, quando chega, liga de novo. A de Portugal só entra se a pessoa
     * escolher no painel.
     */
    private void avoidPortugalSubtitle(androidx.media3.common.Tracks tracks) {
        if (player == null || !showSubtitles || subtitlesChosen) return;
        androidx.media3.common.Tracks.Group brazil = null;
        int brazilIndex = -1;
        boolean portugalSelected = false;
        for (androidx.media3.common.Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != androidx.media3.common.C.TRACK_TYPE_TEXT) continue;
            for (int i = 0; i < group.length; i++) {
                androidx.media3.common.Format format = group.getTrackFormat(i);
                if (group.isTrackSelected(i) && isPortugalSubtitle(format)) portugalSelected = true;
                if (brazil == null && group.isTrackSupported(i) && isBrazilSubtitle(format) && !isForcedSubtitle(format)) {
                    brazil = group;
                    brazilIndex = i;
                }
            }
        }
        if (!portugalSelected) return;
        android.util.Log.i("MyStreamPlayer", "legenda de Portugal evitada" + (brazil != null ? "; usando a do Brasil" : ""));
        androidx.media3.common.TrackSelectionParameters.Builder params = player.getTrackSelectionParameters().buildUpon();
        if (brazil != null) {
            params.setOverrideForType(new androidx.media3.common.TrackSelectionOverride(brazil.getMediaTrackGroup(), brazilIndex));
        } else {
            params.setTrackTypeDisabled(androidx.media3.common.C.TRACK_TYPE_TEXT, true);
        }
        player.setTrackSelectionParameters(params.build());
    }

    // "Forçada" só traduz placas e falas em outra língua: não serve como legenda do episódio
    private static boolean isForcedSubtitle(androidx.media3.common.Format format) {
        String label = format.label != null ? format.label.toLowerCase(java.util.Locale.ROOT) : "";
        return (format.selectionFlags & androidx.media3.common.C.SELECTION_FLAG_FORCED) != 0
                || label.contains("forced") || label.contains("forçad") || label.contains("forcad");
    }

    private static boolean isDownloadedSubtitle(androidx.media3.common.Format format) {
        return format.id != null && format.id.contains(DOWNLOADED_SUBTITLE_ID);
    }

    /** Seleciona a legenda completa do Brasil embutida no vídeo, se houver. */
    private boolean useEmbeddedBrazil(androidx.media3.common.Tracks tracks) {
        if (player == null) return false;
        for (androidx.media3.common.Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != androidx.media3.common.C.TRACK_TYPE_TEXT) continue;
            for (int i = 0; i < group.length; i++) {
                androidx.media3.common.Format format = group.getTrackFormat(i);
                if (isDownloadedSubtitle(format) || !group.isTrackSupported(i) || !isBrazilSubtitle(format) || isForcedSubtitle(format)) continue;
                android.util.Log.i("MyStreamPlayer", "legenda do Brasil embutida no vídeo (" + format.label + "); usando ela");
                player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                        .setTrackTypeDisabled(androidx.media3.common.C.TRACK_TYPE_TEXT, false)
                        .setOverrideForType(new androidx.media3.common.TrackSelectionOverride(group.getMediaTrackGroup(), i))
                        .build());
                return true;
            }
        }
        return false;
    }

    /**
     * Quando as faixas do vídeo chegam, a legenda do Brasil completa embutida no arquivo ganha.
     * Cobre a baixada que entrou antes de o vídeo dizer quais faixas tem (comum em torrent: a
     * legenda chega antes do cabeçalho do arquivo; ela continua carregada, só não aparece) e o
     * arquivo com a "forçada" e a completa (o ExoPlayer podia escolher a forçada).
     */
    private void preferEmbeddedBrazil(androidx.media3.common.Tracks tracks) {
        if (player == null || !showSubtitles || subtitlesChosen || embeddedChecked) return;
        if (!tracks.containsType(androidx.media3.common.C.TRACK_TYPE_VIDEO)) return; // faixas do vídeo ainda não chegaram
        embeddedChecked = true;
        if (!useEmbeddedBrazil(tracks) && currentSubtitle != null) useDownloaded(tracks);
    }

    // O arquivo só tem a "forçada" do Brasil: sem isto o ExoPlayer podia ficar com ela (só placas)
    // no lugar da baixada, e o filme parecia estar sem legenda.
    private void useDownloaded(androidx.media3.common.Tracks tracks) {
        for (androidx.media3.common.Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != androidx.media3.common.C.TRACK_TYPE_TEXT || group.length == 0) continue;
            if (!isDownloadedSubtitle(group.getTrackFormat(0)) || group.isTrackSelected(0)) continue;
            player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                    .setOverrideForType(new androidx.media3.common.TrackSelectionOverride(group.getMediaTrackGroup(), 0))
                    .build());
            return;
        }
    }

    // diagnóstico: qual legenda está na tela (embutida ou baixada)
    private void logSubtitle(androidx.media3.common.Tracks tracks) {
        if (!showSubtitles) return;
        for (androidx.media3.common.Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != androidx.media3.common.C.TRACK_TYPE_TEXT) continue;
            for (int i = 0; i < group.length; i++) {
                if (!group.isTrackSelected(i)) continue;
                androidx.media3.common.Format format = group.getTrackFormat(i);
                android.util.Log.i("MyStreamPlayer", "legenda: " + (isDownloadedSubtitle(format) ? "baixada" : "embutida")
                        + " (" + format.language + (format.label != null ? ", " + format.label : "") + ")");
            }
        }
    }

    /** Ponte JS: legendas que os addons devolveram depois que o player abriu. */
    static void offerSubtitlesToCurrent(java.util.List<String> urls) {
        PlayerActivity activity = current != null ? current.get() : null;
        if (activity != null && !activity.isFinishing()) activity.offerSubtitles(urls);
    }

    private void offerSubtitles(java.util.List<String> urls) {
        if (!showSubtitles || subtitleApplied || player == null) return;
        for (String candidate : urls) {
            if (!triedSubtitles.contains(candidate) && !subtitleQueue.contains(candidate)) subtitleQueue.add(candidate);
        }
        if (!loadingSubtitles) loadNextSubtitles();
    }

    // tenta o lote da fila; se nenhuma servir, tenta as que chegaram enquanto isso
    private void loadNextSubtitles() {
        if (subtitleQueue.isEmpty()) return;
        java.util.ArrayList<String> batch = new java.util.ArrayList<>(subtitleQueue);
        subtitleQueue.clear();
        triedSubtitles.addAll(batch);
        loadingSubtitles = true;
        final int forGeneration = generation;
        SubtitleLoader.firstValid(this, batch, SUBTITLE_LOAD_MS, (subtitle) -> {
            if (forGeneration != generation) return; // era do episódio anterior
            loadingSubtitles = false;
            if (player == null || subtitleApplied) return;
            if (subtitle != null) applySubtitle(subtitle);
            else loadNextSubtitles();
        });
    }

    private void applySubtitle(SubtitleLoader.Result subtitle) {
        subtitleApplied = true;
        handler.removeCallbacks(subtitleDeadline);
        // O arquivo já tem legenda do Brasil: ela foi feita para ele e nunca fica adiantada nem
        // atrasada. A baixada (que pode ser de outra versão do vídeo) fica de reserva.
        if (useEmbeddedBrazil(player.getCurrentTracks())) {
            skippedSubtitle = subtitle;
            if (!playStarted) startPlaying();
            return;
        }
        currentSubtitle = subtitle;
        // já tocando (a legenda chegou atrasada): recarrega no mesmo ponto; o servidor já tem os dados
        long position = playStarted ? player.getCurrentPosition() : startMs;
        // a embutida de Portugal pode ter desligado as legendas: a baixada (do Brasil) entra
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setTrackTypeDisabled(androidx.media3.common.C.TRACK_TYPE_TEXT, false)
                .clearOverridesOfType(androidx.media3.common.C.TRACK_TYPE_TEXT)
                .build());
        prepare(subtitle, position, true);
    }

    // a legenda demorou demais: começa sem; se ela chegar depois, entra no mesmo ponto
    private final Runnable subtitleDeadline = () -> {
        if (player != null && !playStarted) startPlaying();
    };

    private final Runnable missingSubtitle = this::checkMissingSubtitle;

    private void checkMissingSubtitle() {
        if (player == null || !showSubtitles || subtitlesChosen) return;
        if (!player.isPlaying() || loadingSubtitles) { // ainda carregando: confere depois
            handler.postDelayed(missingSubtitle, 5000);
            return;
        }
        if (player.getCurrentTracks().isTypeSelected(androidx.media3.common.C.TRACK_TYPE_TEXT)) return;
        android.util.Log.w("MyStreamPlayer", "nenhuma legenda do Brasil");
        android.widget.Toast.makeText(this, "Ainda não há legenda em português do Brasil para este vídeo.", android.widget.Toast.LENGTH_LONG).show();
    }

    /** Dá o play, a não ser que o app esteja fora da frente (aí começa na volta: onStart). */
    private void startPlaying() {
        playStarted = true;
        player.setPlayWhenReady(!stopped);
    }

    private void prepare(SubtitleLoader.Result subtitle, long positionMs, boolean play) {
        if (player == null || url == null) return;
        embeddedChecked = false; // fonte nova (ou a mesma recarregada): confere as faixas de novo
        // Referer/User-Agent que este link pede (vazio para os outros); vale também para os
        // redirecionamentos e os pedaços do HLS
        http.setDefaultRequestProperties(StreamHeaders.of(url));
        String playlist = hls.playlistFor(url);
        MediaItem.Builder item = new MediaItem.Builder().setUri(Uri.parse(playlist != null ? playlist : url));
        if (playlist != null) item.setMimeType(androidx.media3.common.MimeTypes.APPLICATION_M3U8);
        if (subtitle != null) {
            item.setSubtitleConfigurations(java.util.Collections.singletonList(
                    new MediaItem.SubtitleConfiguration.Builder(Uri.fromFile(subtitle.file))
                            .setId(DOWNLOADED_SUBTITLE_ID)
                            .setMimeType(subtitle.mimeType)
                            .setLanguage("pt-BR")
                            .setSelectionFlags(androidx.media3.common.C.SELECTION_FLAG_DEFAULT)
                            .build()));
        }
        player.setMediaItem(item.build(), Math.max(0, positionMs));
        player.prepare();
        if (play) startPlaying();
        else player.setPlayWhenReady(false);
    }

    // ---------- teclas ----------

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        // esperando a fonte ou a primeira imagem: só Voltar funciona
        // (volume, mudo e desligar seguem para o sistema)
        if ((url == null || loading.getVisibility() == View.VISIBLE) && isPlayerKey(keyCode)) return true;
        if (tracksOpen()) return onTracksKey(keyCode, event);
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
                if (event.getRepeatCount() > 0) return true;
                if (!nextSelected && skipNow()) return true;
                if (nextSelected && hasNext && nextButton.getVisibility() == View.VISIBLE) {
                    startNext();
                    return true;
                }
                // 1º OK mostra a barra; com a barra visível, OK pausa/continua
                if (overlay.getVisibility() != View.VISIBLE) showOverlay(true);
                else togglePause();
                return true;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_HEADSETHOOK:
                togglePause();
                return true;
            case KeyEvent.KEYCODE_MEDIA_PLAY:
                if (!player.getPlayWhenReady()) togglePause();
                return true;
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
                if (player.getPlayWhenReady()) togglePause();
                return true;
            case KeyEvent.KEYCODE_MEDIA_STOP:
                finish();
                return true;
            case KeyEvent.KEYCODE_CAPTIONS:
            case KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK:
            case KeyEvent.KEYCODE_MENU:
                openTracks();
                return true;
            case KeyEvent.KEYCODE_MEDIA_NEXT:
                if (hasNext) startNext();
                return true;
            case KeyEvent.KEYCODE_DPAD_RIGHT:
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                selectNext(false);
                holdSeek(1, event);
                return true;
            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_MEDIA_REWIND:
                selectNext(false);
                holdSeek(-1, event);
                return true;
            case KeyEvent.KEYCODE_DPAD_UP:
                // ▲ leva ao "Próximo episódio" (canto superior direito)
                showOverlay(true);
                selectNext(hasNext);
                return true;
            case KeyEvent.KEYCODE_DPAD_DOWN:
                // com a barra na tela, ▼ abre "Áudio e legendas"
                if (!nextSelected && overlay.getVisibility() == View.VISIBLE) {
                    openTracks();
                    return true;
                }
                if (nextSelected && isNearEnd()) nextDismissed = true; // não quer o próximo agora
                selectNext(false);
                showOverlay(true);
                return true;
            default:
                return super.onKeyDown(keyCode, event);
        }
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        if (url != null && seekDirection != 0 && (keyCode == KeyEvent.KEYCODE_DPAD_RIGHT || keyCode == KeyEvent.KEYCODE_DPAD_LEFT
                || keyCode == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD || keyCode == KeyEvent.KEYCODE_MEDIA_REWIND)) {
            if (seekTarget >= 0) player.seekTo(seekTarget);
            seekDirection = 0;
            seekTarget = -1;
            scheduleHide();
            refresh();
            return true;
        }
        return super.onKeyUp(keyCode, event);
    }

    /** Teclas que o player usa (e ignora enquanto carrega); as outras são do sistema. */
    static boolean isPlayerKey(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_DPAD_RIGHT:
            case KeyEvent.KEYCODE_DPAD_UP:
            case KeyEvent.KEYCODE_DPAD_DOWN:
            case KeyEvent.KEYCODE_HEADSETHOOK:
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_PLAY:
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_NEXT:
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
            case KeyEvent.KEYCODE_MEDIA_REWIND:
            case KeyEvent.KEYCODE_CAPTIONS:
            case KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK:
            case KeyEvent.KEYCODE_MENU:
                return true;
            default:
                return false;
        }
    }

    private void holdSeek(int direction, KeyEvent event) {
        long now = System.currentTimeMillis();
        if (seekDirection != direction || event.getRepeatCount() == 0) {
            seekDirection = direction;
            seekStartedAt = now;
            lastStepAt = 0;
            seekTarget = player.getCurrentPosition();
        }
        if (now - lastStepAt < STEP_INTERVAL_MS) return;
        lastStepAt = now;
        int tier = (int) Math.min(SEEK_STEPS_S.length - 1, (now - seekStartedAt) / 1000);
        long duration = Math.max(0, player.getDuration());
        long next = seekTarget + direction * SEEK_STEPS_S[tier] * 1000L;
        seekTarget = Math.max(0, duration > 0 ? Math.min(next, duration - 1000) : next);
        showOverlay(false);
        refresh();
    }

    private void togglePause() {
        if (player.getPlayWhenReady()) {
            player.pause();
            showOverlay(false);
        } else {
            player.play();
            scheduleHide();
        }
        refresh();
    }

    // ---------- overlay ----------

    private void showOverlay(boolean autoHide) {
        overlay.setVisibility(View.VISIBLE);
        overlay.animate().alpha(1f).setDuration(150).start();
        refresh();
        if (autoHide) scheduleHide();
        else handler.removeCallbacks(hideOverlay);
    }

    private void scheduleHide() {
        handler.removeCallbacks(hideOverlay);
        if (player.isPlaying() && seekDirection == 0) handler.postDelayed(hideOverlay, OVERLAY_TIMEOUT_MS);
    }

    private final Runnable hideOverlay = () -> {
        if (player.isPlaying() && seekDirection == 0) {
            overlay.animate().alpha(0f).setDuration(200).withEndAction(() -> {
                overlay.setVisibility(View.GONE);
                updateNext();
            }).start();
        }
    };

    // ---------- próximo episódio ----------

    private boolean isNearEnd() {
        if (player == null) return false;
        long duration = player.getDuration();
        long position = player.getCurrentPosition();
        if (player.getPlaybackState() != Player.STATE_READY || duration <= 5 * NEXT_PROMPT_MS || position <= duration / 2) return false;
        // créditos conhecidos (IntroDB/AniSkip): o botão aparece quando eles começam
        if (outroStart > duration / 2 && outroStart < duration) return position >= outroStart;
        // só com a duração real conhecida (no começo ela pode vir errada) e já na segunda metade
        return duration - position <= NEXT_PROMPT_MS;
    }

    /**
     * Nos 2 últimos minutos, pede ao servidor o começo e o fim do arquivo do próximo episódio.
     * Mais cedo não adianta: torrent parado é descartado pelo servidor em 5 min, e o cache em
     * memória (128 MB) é dividido com o episódio que está tocando.
     */
    private void warmNextIfNearEnd() {
        if (queuedNext == null || nextWarmed || player == null || url == null) return;
        long duration = player.getDuration();
        if (duration <= 0 || player.getPlaybackState() != Player.STATE_READY) return;
        if (duration - player.getCurrentPosition() > WARM_NEXT_BEFORE_END_MS && !isNearEnd()) return;
        nextWarmed = true;
        final String target = queuedNext.url;
        android.util.Log.i("MyStreamPlayer", "aquecendo o próximo: " + target);
        new Thread(() -> {
            warmRange(target, "bytes=0-" + (WARM_HEAD_BYTES - 1), WARM_HEAD_BYTES);
            warmRange(target, "bytes=-" + WARM_TAIL_BYTES, WARM_TAIL_BYTES);
        }, "warm-next").start();
    }

    // lê (e descarta) um trecho: o servidor baixa essas peças e o arquivo abre na hora
    private static void warmRange(String target, String range, int limit) {
        java.net.HttpURLConnection connection = null;
        try {
            connection = (java.net.HttpURLConnection) new java.net.URL(target).openConnection();
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(60000);
            connection.setRequestProperty("Range", range);
            // servidor que ignora o Range manda o arquivo inteiro (200): não aquece, seria baixar tudo
            if (connection.getResponseCode() != 206) return;
            byte[] buffer = new byte[64 * 1024];
            try (java.io.InputStream input = connection.getInputStream()) {
                int total = 0;
                int read;
                while (total < limit && (read = input.read(buffer)) >= 0) total += read; // só puxa os bytes
            }
        } catch (Exception error) {
            android.util.Log.w("MyStreamPlayer", "aquecer " + range + " falhou: " + error.getMessage());
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void selectNext(boolean selected) {
        if (nextButton == null || !hasNext) return;
        nextSelected = selected;
        updateNext();
    }

    private void updateNext() {
        if (nextButton == null || player == null) return;
        if (!hasNext || url == null) {
            nextButton.setVisibility(View.GONE);
            nextSelected = false;
            return;
        }
        boolean nearEnd = isNearEnd() && !nextDismissed;
        // último minuto (créditos): aparece sozinho e já selecionado, OK abre o próximo
        if (nearEnd && !nextPrompted) {
            nextPrompted = true;
            nextSelected = true;
        }
        boolean show = overlay.getVisibility() == View.VISIBLE || nearEnd;
        if (!show) nextSelected = false;
        nextButton.setVisibility(show ? View.VISIBLE : View.GONE);
        GradientDrawable background = (GradientDrawable) nextButton.getBackground();
        background.setColor(nextSelected ? TEXT : 0xE614161A);
        background.setStroke(dp(1), nextSelected ? TEXT : 0x3DFFFFFF);
        nextButton.setTextColor(nextSelected ? OBSIDIAN : TEXT);
        nextButton.setScaleX(nextSelected ? 1.04f : 1f);
        nextButton.setScaleY(nextSelected ? 1.04f : 1f);
    }

    private TextView buildNextButton() {
        // compacto: não compete com o vídeo
        TextView button = text(14, Color.WHITE, true);
        button.setText("Próximo episódio  ›");
        button.setPadding(dp(14), dp(7), dp(14), dp(7));
        GradientDrawable background = new GradientDrawable();
        background.setCornerRadius(dp(8));
        background.setColor(0xE614161A);
        background.setStroke(dp(1), 0x3DFFFFFF);
        button.setBackground(background);
        return button;
    }

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            updateNext();
            updateSkip();
            checkStall();
            warmNextIfNearEnd();
            if (player != null && player.isPlaying() && System.currentTimeMillis() - lastProgressAt >= PROGRESS_EVERY_MS) reportProgress();
            if (overlay.getVisibility() == View.VISIBLE) refresh();
            handler.postDelayed(this, 500);
        }
    };

    private void refresh() {
        if (player == null) return;
        long duration = Math.max(0, player.getDuration());
        long position = seekTarget >= 0 ? seekTarget : player.getCurrentPosition();
        timeBar.set(position, player.getBufferedPosition(), duration, seekDirection != 0);
        playState.set(player.getPlayWhenReady());
        currentText.setText(format(position));
        if (duration <= 0) {
            remainingText.setText("");
            return;
        }
        long left = Math.max(0, duration - position);
        // "-42:10 · termina às 22:14": quanto falta e a hora em que acaba (no ritmo normal)
        java.util.Calendar end = java.util.Calendar.getInstance();
        end.setTimeInMillis(System.currentTimeMillis() + left);
        remainingText.setText(String.format(Locale.ROOT, "-%s  ·  termina às %02d:%02d",
                format(left), end.get(java.util.Calendar.HOUR_OF_DAY), end.get(java.util.Calendar.MINUTE)));
    }

    private static String format(long ms) {
        long total = Math.max(0, ms / 1000);
        long h = total / 3600, m = (total % 3600) / 60, s = total % 60;
        return h > 0 ? String.format(Locale.ROOT, "%d:%02d:%02d", h, m, s) : String.format(Locale.ROOT, "%d:%02d", m, s);
    }

    // ---------- views ----------

    private View buildLoading() {
        // fundo preto; no meio, a logo do título e embaixo dela o loading circular
        FrameLayout box = new FrameLayout(this);
        box.setBackgroundColor(OBSIDIAN);
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        FrameLayout brand = new FrameLayout(this);
        brandImage = new ImageView(this);
        brandImage.setAdjustViewBounds(true);
        brandImage.setScaleType(ImageView.ScaleType.FIT_CENTER);
        brandName = text(30, TEXT, false);
        brandName.setTypeface(display());
        brandName.setGravity(Gravity.CENTER);
        brand.addView(brandName, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        brand.addView(brandImage, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, Gravity.CENTER));
        column.addView(brand, new LinearLayout.LayoutParams(dp(380), dp(140)));
        brandEpisode = text(22, MUTED, true);
        brandEpisode.setGravity(Gravity.CENTER);
        // nome de episódio comprido: no máximo 2 linhas embaixo da logo
        brandEpisode.setMaxLines(2);
        brandEpisode.setEllipsize(android.text.TextUtils.TruncateAt.END);
        brandEpisode.setVisibility(View.GONE);
        LinearLayout.LayoutParams episodeParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        episodeParams.topMargin = dp(16);
        column.addView(brandEpisode, episodeParams);
        LinearLayout.LayoutParams spinnerParams = new LinearLayout.LayoutParams(dp(44), dp(44));
        spinnerParams.topMargin = dp(28);
        column.addView(spinner(), spinnerParams);
        loadingHint = text(16, 0xFF8E929F, false);
        loadingHint.setGravity(Gravity.CENTER);
        loadingHint.setVisibility(View.GONE);
        LinearLayout.LayoutParams hintParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hintParams.topMargin = dp(16);
        column.addView(loadingHint, hintParams);
        box.addView(column, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        return box;
    }

    /** Loading circular moderno: anel fino girando na cor da marca. */
    private android.widget.ProgressBar spinner() {
        android.widget.ProgressBar bar = new android.widget.ProgressBar(this, null, android.R.attr.progressBarStyleLarge);
        bar.setIndeterminate(true);
        bar.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(ACCENT));
        return bar;
    }

    private View buildOverlay() {
        FrameLayout box = new FrameLayout(this);

        // painel de baixo: título, barra e, numa linha só deles, os tempos (nunca disputam espaço
        // com a barra, então não cortam nem com 1:59:59). Margens dentro da área segura da TV.
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(56), dp(96), dp(56), dp(34));
        // a barra entra meio marcador na margem (barParams abaixo). Sem isto o Android corta o que
        // passa da margem, e a bolinha aparecia pela metade no 00:00 e no fim.
        panel.setClipToPadding(false);
        panel.setBackground(new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP,
                new int[] { 0xF00C0D10, 0xB30C0D10, 0x000C0D10 }));

        overlayTitle = text(26, TEXT, false);
        overlayTitle.setTypeface(display());
        overlayTitle.setLetterSpacing(-0.02f);
        overlayTitle.setSingleLine(true);
        overlayTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        titleParams.bottomMargin = dp(16);
        panel.addView(overlayTitle, titleParams);

        timeBar = new TimeBar(this);
        // o trilho começa recuado meio marcador: a margem negativa alinha a ponta com o texto
        LinearLayout.LayoutParams barParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(22));
        barParams.leftMargin = -dp(11);
        barParams.rightMargin = -dp(11);
        panel.addView(timeBar, barParams);

        FrameLayout times = new FrameLayout(this);
        LinearLayout left = new LinearLayout(this);
        left.setOrientation(LinearLayout.HORIZONTAL);
        left.setGravity(Gravity.CENTER_VERTICAL);
        playState = new PlayState(this);
        left.addView(playState, new LinearLayout.LayoutParams(dp(14), dp(14)));
        currentText = text(16, TEXT, false);
        currentText.setTypeface(mono());
        currentText.setSingleLine(true);
        LinearLayout.LayoutParams currentParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        currentParams.leftMargin = dp(12);
        left.addView(currentText, currentParams);
        times.addView(left, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.START | Gravity.CENTER_VERTICAL));
        remainingText = text(16, MUTED, false);
        remainingText.setTypeface(mono());
        remainingText.setSingleLine(true);
        times.addView(remainingText, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.END | Gravity.CENTER_VERTICAL));
        LinearLayout.LayoutParams timesParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        timesParams.topMargin = dp(10);
        panel.addView(times, timesParams);

        TextView tracksHint = text(14, MUTED, false);
        tracksHint.setTypeface(sans());
        tracksHint.setText("▼  Áudio e legendas");
        times.addView(tracksHint, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));

        box.addView(panel, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        return box;
    }

    // fontes da marca (assets/fonts); se faltar alguma, a do sistema
    private Typeface sans() {
        if (sansFont == null) sansFont = font("fonts/PlusJakartaSans.ttf", 600);
        return sansFont;
    }

    private Typeface display() {
        if (displayFont == null) displayFont = font("fonts/BricolageGrotesque-Bold.ttf", 0);
        return displayFont;
    }

    private Typeface mono() {
        if (monoFont == null) monoFont = font("fonts/JetBrainsMono-Medium.ttf", 0);
        return monoFont;
    }

    private Typeface font(String path, int weight) {
        try {
            if (weight > 0 && android.os.Build.VERSION.SDK_INT >= 26) {
                return new Typeface.Builder(getAssets(), path).setFontVariationSettings("'wght' " + weight).build();
            }
            return Typeface.createFromAsset(getAssets(), path);
        } catch (RuntimeException error) {
            return Typeface.DEFAULT_BOLD;
        }
    }

    private TextView text(int sp, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        view.setTextColor(color);
        view.setIncludeFontPadding(false);
        if (bold) view.setTypeface(sans());
        return view;
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private static FrameLayout.LayoutParams match() {
        return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    }

    private static Bitmap download(String url) {
        try {
            HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(5000);
            try (InputStream input = connection.getInputStream()) {
                // logo reduzida ao tamanho de tela (as de 2000+ px ocupavam ~16 MB de memória)
                byte[] data = readAll(input, 8 * 1024 * 1024);
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(data, 0, data.length, bounds);
                BitmapFactory.Options options = new BitmapFactory.Options();
                options.inSampleSize = 1;
                while (bounds.outWidth / (options.inSampleSize * 2) >= 760) options.inSampleSize *= 2;
                return BitmapFactory.decodeByteArray(data, 0, data.length, options);
            } finally {
                connection.disconnect();
            }
        } catch (Exception error) {
            return null;
        }
    }

    private static byte[] readAll(InputStream input, int max) throws java.io.IOException {
        java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
        byte[] buffer = new byte[16 * 1024];
        int read;
        while ((read = input.read(buffer)) != -1 && output.size() < max) output.write(buffer, 0, read);
        return output.toByteArray();
    }

    // ---------- resultado para o app web (progresso / continuar assistindo) ----------

    @Override
    public void finish() {
        Intent result = new Intent();
        if (player != null) {
            result.putExtra(RESULT_TIME_MS, player.getCurrentPosition());
            result.putExtra(RESULT_DURATION_MS, Math.max(0, player.getDuration()));
        }
        result.putExtra(RESULT_ENDED, ended);
        result.putExtra(RESULT_NEXT, goNext);
        result.putExtra(RESULT_CANCELLED, url == null);
        result.putExtra(RESULT_SILENT, silent);
        result.putExtra(RESULT_TIMED_OUT, timedOut);
        if (error != null) result.putExtra(RESULT_ERROR, error);
        setResult(RESULT_OK, result);
        super.finish();
        overridePendingTransition(0, 0); // volta sem animação: a tela anterior aparece na hora
    }

    @Override
    protected void onPause() {
        super.onPause();
        // Home, desligar a TV, outro app por cima: salva já (o sistema pode matar o app depois)
        if (!isFinishing()) reportProgress();
    }

    @Override
    protected void onStart() {
        super.onStart();
        stopped = false;
        // o Android derruba o servidor de torrents com o app em segundo plano
        if (url != null && url.startsWith("http://127.0.0.1")) MainActivity.startStreamingServer(this);
        // Saiu enquanto carregava: na volta começa sozinho. No meio do filme, volta pausado.
        if (player != null && url != null && playStarted && loading.getVisibility() == View.VISIBLE) player.setPlayWhenReady(true);
    }

    @Override
    protected void onStop() {
        super.onStop();
        stopped = true;
        if (player != null) player.pause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (current != null && current.get() == this) current = null;
        if (player != null) {
            player.release();
            player = null;
        }
        super.onDestroy();
    }

    /**
     * Barra de tempo: trilho arredondado, parte carregada e parte assistida em champagne, com o
     * marcador off-white. As pontas ficam recuadas pelo raio do marcador: no 0% e no 100% ele
     * aparece inteiro (antes metade sumia na borda). Seguindo ◀▶ o marcador cresce.
     */
    static class TimeBar extends View {
        private final android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.RectF rect = new android.graphics.RectF();
        private long position;
        private long buffered;
        private long duration;
        private boolean seeking;

        TimeBar(android.content.Context context) {
            super(context);
        }

        void set(long position, long buffered, long duration, boolean seeking) {
            this.position = position;
            this.buffered = buffered;
            this.duration = duration;
            this.seeking = seeking;
            invalidate();
        }

        @Override
        protected void onDraw(android.graphics.Canvas canvas) {
            float h = getHeight();
            float w = getWidth();
            float thumb = h * (seeking ? 0.5f : 0.36f);
            float line = h * (seeking ? 0.3f : 0.24f);
            float left = h * 0.5f;
            float span = Math.max(0, w - 2 * left);
            float top = (h - line) / 2f;
            float played = left + (duration > 0 ? span * Math.min(1f, position / (float) duration) : 0);
            float loaded = left + (duration > 0 ? span * Math.min(1f, buffered / (float) duration) : 0);
            float round = line / 2f;
            paint.setColor(0x24F4F4F6);
            rect.set(left, top, left + span, top + line);
            canvas.drawRoundRect(rect, round, round, paint);
            paint.setColor(0x40F4F4F6);
            rect.set(left, top, Math.max(left, loaded), top + line);
            canvas.drawRoundRect(rect, round, round, paint);
            paint.setColor(ACCENT);
            rect.set(left, top, Math.max(left, played), top + line);
            canvas.drawRoundRect(rect, round, round, paint);
            paint.setColor(TEXT);
            canvas.drawCircle(played, h / 2f, thumb, paint);
        }
    }

    /** Ícone de estado ao lado do tempo: ❚❚ tocando, ▶ pausado (desenhado, sem fonte de ícones). */
    static class PlayState extends View {
        private final android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Path path = new android.graphics.Path();
        private boolean playing = true;

        PlayState(android.content.Context context) {
            super(context);
            paint.setColor(TEXT);
        }

        void set(boolean playing) {
            if (this.playing == playing) return;
            this.playing = playing;
            invalidate();
        }

        @Override
        protected void onDraw(android.graphics.Canvas canvas) {
            float w = getWidth();
            float h = getHeight();
            if (playing) {
                float bar = w * 0.3f;
                canvas.drawRoundRect(w * 0.1f, 0, w * 0.1f + bar, h, bar / 3, bar / 3, paint);
                canvas.drawRoundRect(w * 0.9f - bar, 0, w * 0.9f, h, bar / 3, bar / 3, paint);
            } else {
                path.reset();
                path.moveTo(w * 0.15f, 0);
                path.lineTo(w, h / 2f);
                path.lineTo(w * 0.15f, h);
                path.close();
                canvas.drawPath(path, paint);
            }
        }
    }
}
