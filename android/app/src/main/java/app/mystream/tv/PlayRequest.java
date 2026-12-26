// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;

/** O que o app web manda para tocar um vídeo (play) ou deixar pronto o próximo (prepareNext). */
final class PlayRequest {
    final String url;
    final String title;
    final String logo;
    final String episode;
    // nome do episódio ("Piloto"), só para mostrar; vazio quando o addon não tem
    final String episodeTitle;
    final long startMs;
    final boolean showSubtitles;
    final ArrayList<String> subtitles = new ArrayList<>();
    final boolean hasNext;
    final ArrayList<String> fallbacks = new ArrayList<>();
    final ArrayList<String> audioLanguages = new ArrayList<>();

    PlayRequest(JSONObject data) {
        url = data.optString("url", null);
        title = data.optString("title", "");
        logo = data.isNull("logo") ? null : data.optString("logo", null);
        episode = data.optString("episode", "");
        episodeTitle = data.optString("episodeTitle", "");
        startMs = data.optLong("startMs", 0);
        showSubtitles = data.optBoolean("showSubtitles", false);
        hasNext = data.optBoolean("hasNext", false);
        JSONArray list = data.optJSONArray("subtitles");
        for (int i = 0; list != null && i < list.length(); i++) {
            // o acerto pela régua (shift) fica guardado no SubtitleLoader, pela url
            String subtitle = SubtitleLoader.accept(list.optJSONObject(i));
            if (subtitle != null) subtitles.add(subtitle);
        }
        JSONArray reserves = data.optJSONArray("fallbacks");
        for (int i = 0; reserves != null && i < reserves.length(); i++) {
            String reserve = reserves.optString(i, "");
            if (reserve.startsWith("http")) fallbacks.add(reserve);
        }
        StreamHeaders.accept(data.optJSONObject("headers"));
        JSONArray languages = data.optJSONArray("audioLanguages");
        for (int i = 0; languages != null && i < languages.length(); i++) {
            String language = languages.optString(i, "");
            if (!language.isEmpty()) audioLanguages.add(language);
        }
    }

    boolean playable() {
        return url != null && url.startsWith("http");
    }
}
