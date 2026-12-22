// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.util.ArrayList;

/**
 * Casca Android TV do MyStream: um WebView em tela cheia com o app web empacotado nos assets.
 * O controle remoto chega ao app como setas/Enter; aqui só tratamos Voltar e o botão de voz.
 */
public class MainActivity extends Activity {
    // Origem https "de mentira" servida dos assets: o core (WASM) e o worker exigem contexto seguro.
    private static final String APP_URL = "https://appassets.androidplatform.net/assets/web/index.html";
    // window.mystreamBack(): a página devolve true se tratou o Voltar do controle
    private static final String BACK_HOOK =
            "(function(){try{return !!(window.mystreamBack&&window.mystreamBack());}catch(e){return false;}})()";
    private static final int VOICE_REQUEST = 1;
    private static final int PLAYER_REQUEST = 2;

    private static final String STATE_CRASHED = "crashed";

    private WebView webView; // null só entre a queda do processo da página e a recriação da tela
    private boolean resumed;
    private boolean reloadAfterCrash;
    // para o player avisar a página sem fechar (próximo episódio)
    private static java.lang.ref.WeakReference<MainActivity> instance;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        instance = new java.lang.ref.WeakReference<>(this);
        // sem FLAG_KEEP_SCREEN_ON aqui: parado nos menus, a TV usa o protetor de tela dela (evita
        // marcar painel OLED). O player é quem mantém a tela ligada.

        startStreamingServer(this);
        // PC Boost: acha o servidor do PC na rede e expõe o add-on dele em 127.0.0.1:11471
        LocalBoost.get(this).start();

        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF0C0D10);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);

        // só no APK de debug: chrome://inspect no PC abre a interface da TV
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        // a página é https (assets) e o streaming server local é http://127.0.0.1:11470
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        // A interface da TV roda em 720p, mas o painel costuma ser maior (esta TV: 1920×1080).
        // O AutoSource usa isso para escolher a qualidade do vídeo.
        webView.addJavascriptInterface(new TvBridge(this), "MyStreamTV");
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                // links externos (ex.: sites de addon) não abrem dentro do app
                return !"appassets.androidplatform.net".equals(url.getHost());
            }

            // Android 8+: a TV matou o processo da página (memória). Sem tratar, o app inteiro cai.
            // O WebView morto não volta: sai da tela e a Activity é recriada, sem mexer no player.
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                android.util.Log.w("MyStreamTV", "processo da página caiu; recarregando");
                if (view == webView) webView = null;
                if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
                view.destroy();
                reloadAfterCrash = true;
                if (resumed) rebuild();
                return true;
            }
        });

        setContentView(webView);
        if (savedInstanceState != null && !savedInstanceState.getBoolean(STATE_CRASHED, false)) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(APP_URL);
        }
        webView.requestFocus();
    }

    /** Recria a tela depois que o processo da página caiu (com o player aberto, espera voltar). */
    private void rebuild() {
        if (isFinishing()) return;
        recreate();
    }

    /** Liga o servidor de torrents se ele não estiver rodando (o serviço ignora se já estiver). */
    static void startStreamingServer(Activity activity) {
        try {
            activity.startService(new Intent(activity, StreamingServerService.class));
        } catch (IllegalStateException background) {
            // Android 8+: app já em segundo plano; onResume tenta de novo
            android.util.Log.w("MyStreamTV", "servidor de streaming: " + background.getMessage());
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterFullscreen();
    }

    @SuppressWarnings("deprecation")
    private void enterFullscreen() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_SEARCH:
            case KeyEvent.KEYCODE_VOICE_ASSIST:
                startVoiceSearch();
                return true;
            case KeyEvent.KEYCODE_BACK:
                if (webView == null) return true;
                // A página trata primeiro (ex.: subtelas de perfis, fora do histórico); senão
                // Voltar sobe um nível no app; na raiz, sai.
                webView.evaluateJavascript(BACK_HOOK, handled -> {
                    if ("true".equals(handled)) return;
                    if (webView != null && webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        finish();
                    }
                });
                return true;
            default:
                return super.onKeyDown(keyCode, event);
        }
    }

    private void startVoiceSearch() {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pt-BR");
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, getString(R.string.voice_prompt));
        try {
            startActivityForResult(intent, VOICE_REQUEST);
        } catch (ActivityNotFoundException error) {
            Toast.makeText(this, R.string.voice_unavailable, Toast.LENGTH_LONG).show();
        }
    }

    /** Chamado pela ponte JS (TvBridge.play). */
    void openPlayer(PlayRequest request) {
        if (!request.playable()) return;
        // já aberto (ou abrindo) esperando a fonte (início automático / próximo episódio): toca nele
        if (PlayerActivity.deliver(request)) return;
        Intent intent = new Intent(this, PlayerActivity.class)
                .putExtra(PlayerActivity.EXTRA_TITLE, request.title)
                .putExtra(PlayerActivity.EXTRA_LOGO, request.logo)
                .putExtra(PlayerActivity.EXTRA_EPISODE, request.episode)
                .putExtra(PlayerActivity.EXTRA_EPISODE_TITLE, request.episodeTitle);
        PlayerActivity.launching(request);
        startActivityForResult(intent, PLAYER_REQUEST);
        overridePendingTransition(0, 0); // tela preta do player na hora, sem animação
    }

    /** Início automático: abre já a tela de carregamento do player; a fonte chega depois. */
    void preparePlayer(String title, String logo, String episode, String episodeTitle) {
        PlayerActivity open = PlayerActivity.currentActivity();
        if (open != null) {
            open.setBrand(title, logo, episode, episodeTitle);
            return;
        }
        // Já mandou abrir e ele ainda não apareceu: um segundo startActivity empilhava outro
        // player (o de baixo ficava "carregando" para sempre e pegava o Voltar e o Próximo).
        if (PlayerActivity.isLaunching()) return;
        Intent intent = new Intent(this, PlayerActivity.class)
                .putExtra(PlayerActivity.EXTRA_TITLE, title)
                .putExtra(PlayerActivity.EXTRA_LOGO, logo)
                .putExtra(PlayerActivity.EXTRA_EPISODE, episode)
                .putExtra(PlayerActivity.EXTRA_EPISODE_TITLE, episodeTitle);
        PlayerActivity.launching(null);
        startActivityForResult(intent, PLAYER_REQUEST);
        overridePendingTransition(0, 0);
    }

    /** O início automático desistiu (ex.: sem o áudio escolhido): fecha o player que esperava. */
    void cancelPreparedPlayer() {
        PlayerActivity open = PlayerActivity.currentActivity();
        if (open != null && open.isWaiting()) open.closeSilently();
    }

    /** Evento para a página sem fechar o player (próximo episódio). */
    static void dispatchPlayerEvent(JSONObject detail) {
        MainActivity activity = instance != null ? instance.get() : null;
        if (activity == null || activity.webView == null) return;
        activity.webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('mystream-native-player', { detail: " + detail + " }));", null);
    }

    /** Evento para a página vindo de outra thread (ex.: conta Google). detailJson já é JSON válido. */
    static void dispatchEvent(String name, String detailJson) {
        MainActivity activity = instance != null ? instance.get() : null;
        if (activity == null || activity.webView == null) return;
        String script = "window.dispatchEvent(new CustomEvent(" + JSONObject.quote(name) + ", { detail: " + detailJson + " }));";
        activity.runOnUiThread(() -> {
            if (activity.webView != null) activity.webView.evaluateJavascript(script, null);
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (webView == null) return; // a página caiu; vai ser recarregada
        if (requestCode == PLAYER_REQUEST) {
            if (data != null && data.getBooleanExtra(PlayerActivity.RESULT_SILENT, false)) return;
            // devolve o ponto onde parou para o app web salvar o progresso (Continuar assistindo)
            JSONObject detail = new JSONObject();
            try {
                detail.put("timeMs", data != null ? data.getLongExtra(PlayerActivity.RESULT_TIME_MS, 0) : 0);
                detail.put("durationMs", data != null ? data.getLongExtra(PlayerActivity.RESULT_DURATION_MS, 0) : 0);
                detail.put("ended", data != null && data.getBooleanExtra(PlayerActivity.RESULT_ENDED, false));
                detail.put("next", data != null && data.getBooleanExtra(PlayerActivity.RESULT_NEXT, false));
                detail.put("cancelled", data != null && data.getBooleanExtra(PlayerActivity.RESULT_CANCELLED, false));
                detail.put("timedOut", data != null && data.getBooleanExtra(PlayerActivity.RESULT_TIMED_OUT, false));
                String error = data != null ? data.getStringExtra(PlayerActivity.RESULT_ERROR) : null;
                if (error != null) detail.put("error", error);
            } catch (org.json.JSONException ignored) {
                // campos simples: não falha
            }
            webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('mystream-native-player', { detail: " + detail + " }));", null);
            return;
        }
        if (requestCode != VOICE_REQUEST || resultCode != RESULT_OK || data == null) return;
        ArrayList<String> results = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        if (results == null || results.isEmpty()) return;
        // abre a Busca do app com o que foi falado (JSONObject.quote escapa o texto para JS)
        String query = JSONObject.quote(results.get(0));
        webView.evaluateJavascript("location.hash = '#/search?search=' + encodeURIComponent(" + query + ");", null);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putBoolean(STATE_CRASHED, webView == null);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        resumed = false;
        if (webView != null) webView.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        if (reloadAfterCrash) {
            reloadAfterCrash = false;
            rebuild();
            return;
        }
        webView.onResume();
        // o Android derruba serviços de app em segundo plano: na volta, liga de novo
        startStreamingServer(this);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) enterFullscreen();
        // atualização automática: no máximo uma consulta ao GitHub a cada 6 h
        AppUpdater.get(this).check(false);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        // recriando a tela (página caiu): o servidor e o PC Boost continuam
        if (!isChangingConfigurations()) {
            stopService(new Intent(this, StreamingServerService.class));
            LocalBoost.get(this).stop();
        }
        super.onDestroy();
    }
}
