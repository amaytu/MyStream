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
            activity.runOnUiThread(() -> activity.openPlayer(
                    data.optString("url", null),
                    data.optString("title", ""),
                    data.optString("logo", null),
                    data.optLong("startMs", 0),
                    showSubtitles,
                    subtitles));
        } catch (org.json.JSONException error) {
            android.util.Log.e("MyStreamTV", "play: JSON inválido", error);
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
