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

/**
 * Player minimalista inspirado na Netflix:
 *  - carregando: fundo preto + logo do título (sem imagem de fundo);
 *  - tocando: só o vídeo; OK mostra a barra de tempo, OK de novo pausa/continua;
 *  - pausado: fica o quadro onde parou, com título (canto superior esquerdo) e barra (embaixo);
 *  - ◀/▶ segurado: anda 10 s, 20 s, 30 s… até 2 min por passo; o vídeo salta ao soltar.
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
    // espera as legendas no máximo isso antes de começar (o torrent costuma demorar mais)
    private static final long SUBTITLE_WAIT_MS = 8000;
    public static final String RESULT_TIME_MS = "timeMs";
    public static final String RESULT_DURATION_MS = "durationMs";
    public static final String RESULT_ENDED = "ended";
    public static final String RESULT_ERROR = "error";

    private static final long OVERLAY_TIMEOUT_MS = 4000;
    // passos ao segurar ◀▶ (segundos); sobe um degrau a cada segundo segurando
    private static final int[] SEEK_STEPS_S = { 10, 20, 30, 45, 60, 90, 120 };
    private static final long STEP_INTERVAL_MS = 350;
    private static final int ACCENT = 0xFF7B61FF;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private ExoPlayer player;
    private View loading;
    private View buffering;
    private View overlay;
    private TimeBar timeBar;
    private TextView currentText;
    private TextView remainingText;
    private TextView message;
    private boolean ended;
    private String error;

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
        String url = intent.getStringExtra(EXTRA_URL);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String logo = intent.getStringExtra(EXTRA_LOGO);
        long startMs = intent.getLongExtra(EXTRA_START_MS, 0);
        android.util.Log.i("MyStreamPlayer", "abrindo " + url + " em " + startMs + " ms");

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
        loading = buildLoading(title, logo);
        root.addView(loading, match());
        overlay = buildOverlay(title);
        overlay.setVisibility(View.GONE);
        root.addView(overlay, match());
        message = text(18, Color.WHITE, false);
        message.setGravity(Gravity.CENTER);
        message.setVisibility(View.GONE);
        root.addView(message, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        setContentView(root);

        player = new ExoPlayer.Builder(this).build();
        video.setPlayer(player);
        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY) loading.setVisibility(View.GONE);
                // travou para carregar no meio do filme: loading no centro, por cima da imagem
                buffering.setVisibility(state == Player.STATE_BUFFERING && loading.getVisibility() != View.VISIBLE ? View.VISIBLE : View.GONE);
                if (state == Player.STATE_ENDED) {
                    ended = true;
                    finish();
                }
                refresh();
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (!isPlaying && player.getPlaybackState() == Player.STATE_READY) showOverlay(false);
                else if (isPlaying) scheduleHide();
                refresh();
            }

            @Override
            public void onPlayerError(PlaybackException exception) {
                error = exception.getErrorCodeName();
                message.setText("Não foi possível tocar esta fonte.");
                message.setVisibility(View.VISIBLE);
                handler.postDelayed(PlayerActivity.this::finish, 2500);
            }
        });
        boolean showSubtitles = intent.getBooleanExtra(EXTRA_SHOW_SUBTITLES, false);
        java.util.ArrayList<String> subtitles = intent.getStringArrayListExtra(EXTRA_SUBTITLES);
        // Legendado: português (embutido no vídeo ou baixado). Dublado: sem legenda.
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setPreferredTextLanguages("pt-BR", "pt", "pob", "por")
                .setTrackTypeDisabled(androidx.media3.common.C.TRACK_TYPE_TEXT, !showSubtitles)
                .build());
        video.getSubtitleView().setStyle(new androidx.media3.ui.CaptionStyleCompat(
                Color.WHITE, Color.TRANSPARENT, Color.TRANSPARENT,
                androidx.media3.ui.CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW, Color.BLACK, Typeface.DEFAULT_BOLD));
        video.getSubtitleView().setFractionalTextSize(0.055f);
        if (url != null) {
            if (showSubtitles && subtitles != null && !subtitles.isEmpty()) {
                SubtitleLoader.firstValid(this, subtitles, SUBTITLE_WAIT_MS, (subtitle) -> start(url, startMs, subtitle));
            } else {
                start(url, startMs, null);
            }
        }
        handler.post(ticker);
    }

    private void start(String url, long startMs, SubtitleLoader.Result subtitle) {
        if (player == null) return;
        MediaItem.Builder item = new MediaItem.Builder().setUri(Uri.parse(url));
        if (subtitle != null) {
            item.setSubtitleConfigurations(java.util.Collections.singletonList(
                    new MediaItem.SubtitleConfiguration.Builder(Uri.fromFile(subtitle.file))
                            .setMimeType(subtitle.mimeType)
                            .setLanguage("pt-BR")
                            .setSelectionFlags(androidx.media3.common.C.SELECTION_FLAG_DEFAULT)
                            .build()));
        }
        player.setMediaItem(item.build(), Math.max(0, startMs));
        player.prepare();
        player.setPlayWhenReady(true);
    }

    // ---------- teclas ----------

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
                if (event.getRepeatCount() > 0) return true;
                // 1º OK mostra a barra; com a barra visível, OK pausa/continua
                if (overlay.getVisibility() != View.VISIBLE) showOverlay(true);
                else togglePause();
                return true;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                togglePause();
                return true;
            case KeyEvent.KEYCODE_DPAD_RIGHT:
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                holdSeek(1, event);
                return true;
            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_MEDIA_REWIND:
                holdSeek(-1, event);
                return true;
            case KeyEvent.KEYCODE_DPAD_UP:
            case KeyEvent.KEYCODE_DPAD_DOWN:
                showOverlay(true);
                return true;
            default:
                return super.onKeyDown(keyCode, event);
        }
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        if (seekDirection != 0 && (keyCode == KeyEvent.KEYCODE_DPAD_RIGHT || keyCode == KeyEvent.KEYCODE_DPAD_LEFT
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
        if (player.isPlaying()) {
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
            overlay.animate().alpha(0f).setDuration(200).withEndAction(() -> overlay.setVisibility(View.GONE)).start();
        }
    };

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (overlay.getVisibility() == View.VISIBLE) refresh();
            handler.postDelayed(this, 500);
        }
    };

    private void refresh() {
        if (player == null) return;
        long duration = Math.max(0, player.getDuration());
        long position = seekTarget >= 0 ? seekTarget : player.getCurrentPosition();
        timeBar.set(position, player.getBufferedPosition(), duration);
        currentText.setText(format(position));
        remainingText.setText(duration > 0 ? "-" + format(duration - position) : "");
    }

    private static String format(long ms) {
        long total = Math.max(0, ms / 1000);
        long h = total / 3600, m = (total % 3600) / 60, s = total % 60;
        return h > 0 ? String.format(Locale.ROOT, "%d:%02d:%02d", h, m, s) : String.format(Locale.ROOT, "%d:%02d", m, s);
    }

    // ---------- views ----------

    private View buildLoading(String title, String logo) {
        // fundo preto; no meio, a logo do título e embaixo dela o loading circular
        FrameLayout box = new FrameLayout(this);
        box.setBackgroundColor(Color.BLACK);
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        FrameLayout brand = new FrameLayout(this);
        ImageView image = new ImageView(this);
        image.setAdjustViewBounds(true);
        image.setScaleType(ImageView.ScaleType.FIT_CENTER);
        TextView name = text(30, Color.WHITE, true);
        name.setText(title != null ? title : "");
        name.setGravity(Gravity.CENTER);
        brand.addView(name, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        brand.addView(image, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, Gravity.CENTER));
        column.addView(brand, new LinearLayout.LayoutParams(dp(380), dp(140)));
        LinearLayout.LayoutParams spinnerParams = new LinearLayout.LayoutParams(dp(44), dp(44));
        spinnerParams.topMargin = dp(28);
        column.addView(spinner(), spinnerParams);
        box.addView(column, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        if (logo != null && logo.startsWith("http")) {
            // logo baixada em segundo plano; enquanto isso (ou se falhar) fica o nome em texto
            new Thread(() -> {
                Bitmap bitmap = download(logo);
                if (bitmap != null) handler.post(() -> {
                    image.setImageBitmap(bitmap);
                    name.setVisibility(View.GONE);
                });
            }, "player-logo").start();
        }
        return box;
    }

    /** Loading circular moderno: anel fino girando na cor da marca. */
    private android.widget.ProgressBar spinner() {
        android.widget.ProgressBar bar = new android.widget.ProgressBar(this, null, android.R.attr.progressBarStyleLarge);
        bar.setIndeterminate(true);
        bar.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(ACCENT));
        return bar;
    }

    private View buildOverlay(String title) {
        FrameLayout box = new FrameLayout(this);

        TextView name = text(24, Color.WHITE, true);
        name.setText(title != null ? title : "");
        name.setPadding(dp(48), dp(32), dp(48), dp(48));
        name.setBackground(gradient(GradientDrawable.Orientation.TOP_BOTTOM));
        box.addView(name, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

        LinearLayout bottom = new LinearLayout(this);
        bottom.setOrientation(LinearLayout.HORIZONTAL);
        bottom.setGravity(Gravity.CENTER_VERTICAL);
        bottom.setPadding(dp(48), dp(48), dp(48), dp(36));
        bottom.setBackground(gradient(GradientDrawable.Orientation.BOTTOM_TOP));
        currentText = text(16, Color.WHITE, false);
        remainingText = text(16, 0xFFA0A0AA, false);
        timeBar = new TimeBar(this);
        LinearLayout.LayoutParams barParams = new LinearLayout.LayoutParams(0, dp(16), 1f);
        barParams.setMargins(dp(16), 0, dp(16), 0);
        bottom.addView(currentText);
        bottom.addView(timeBar, barParams);
        bottom.addView(remainingText);
        box.addView(bottom, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        return box;
    }

    private static GradientDrawable gradient(GradientDrawable.Orientation orientation) {
        return new GradientDrawable(orientation, new int[] { 0xCC000000, 0x00000000 });
    }

    private TextView text(int sp, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        view.setTextColor(color);
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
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
                return BitmapFactory.decodeStream(input);
            } finally {
                connection.disconnect();
            }
        } catch (Exception error) {
            return null;
        }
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
        if (error != null) result.putExtra(RESULT_ERROR, error);
        setResult(RESULT_OK, result);
        super.finish();
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (player != null) player.pause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (player != null) {
            player.release();
            player = null;
        }
        super.onDestroy();
    }

    /** Barra de tempo fina: trilho, parte carregada e parte assistida (destaque laranja). */
    static class TimeBar extends View {
        private final android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private long position;
        private long buffered;
        private long duration;

        TimeBar(android.content.Context context) {
            super(context);
        }

        void set(long position, long buffered, long duration) {
            this.position = position;
            this.buffered = buffered;
            this.duration = duration;
            invalidate();
        }

        @Override
        protected void onDraw(android.graphics.Canvas canvas) {
            float h = getHeight();
            float w = getWidth();
            float line = h / 4f;
            float top = (h - line) / 2f;
            float played = duration > 0 ? w * Math.min(1f, position / (float) duration) : 0;
            float loaded = duration > 0 ? w * Math.min(1f, buffered / (float) duration) : 0;
            paint.setColor(0x55FFFFFF);
            canvas.drawRect(0, top, w, top + line, paint);
            paint.setColor(0x99FFFFFF);
            canvas.drawRect(0, top, loaded, top + line, paint);
            paint.setColor(ACCENT);
            canvas.drawRect(0, top, played, top + line, paint);
            canvas.drawCircle(played, h / 2f, h / 2.4f, paint);
        }
    }
}
