// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import org.json.JSONObject;

import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Cabeçalhos que cada link pede (Referer, User-Agent…), mandados pela página junto com o vídeo.
 * Alguns sites só entregam o arquivo com eles.
 */
final class StreamHeaders {
    private static final int MAX_URLS = 32;
    private static final Pattern NAME = Pattern.compile("[A-Za-z0-9-]{1,40}");
    // quem monta estes é o player: um valor de fora quebraria o avanço ou a conexão
    private static final Pattern RESERVED = Pattern.compile("(?i)host|range|connection|content-length|transfer-encoding|accept-encoding");

    private static final Map<String, Map<String, String>> BY_URL = Collections.synchronizedMap(new LinkedHashMap<String, Map<String, String>>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Map<String, String>> eldest) {
            return size() > MAX_URLS;
        }
    });

    private StreamHeaders() {
    }

    /** { url: { nome: valor } } */
    static void accept(JSONObject byUrl) {
        if (byUrl == null) return;
        for (Iterator<String> urls = byUrl.keys(); urls.hasNext(); ) {
            String url = urls.next();
            Map<String, String> headers = clean(byUrl.optJSONObject(url));
            if (!headers.isEmpty()) BY_URL.put(url, headers);
        }
    }

    static Map<String, String> of(String url) {
        Map<String, String> headers = url == null ? null : BY_URL.get(url);
        return headers == null ? Collections.emptyMap() : headers;
    }

    static Map<String, String> clean(JSONObject raw) {
        Map<String, String> headers = new HashMap<>();
        if (raw == null) return headers;
        for (Iterator<String> names = raw.keys(); names.hasNext(); ) {
            String name = names.next();
            String value = raw.optString(name, "").trim();
            if (value.isEmpty() || value.length() > 1000 || value.indexOf('\n') >= 0 || value.indexOf('\r') >= 0) continue;
            if (NAME.matcher(name).matches() && !RESERVED.matcher(name).matches()) headers.put(name, value);
        }
        return headers;
    }
}
