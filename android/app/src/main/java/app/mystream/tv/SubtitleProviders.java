// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Sites de legenda do Brasil que pedem conta: Legendas.net (e-mail e senha) e SubSource (chave).
 * Só rede e regras, sem Android, para dar para testar com um servidor local. Quem guarda as contas
 * é o SubtitleAccounts.
 */
final class SubtitleProviders {
    /** Endereço interno das legendas destes sites: a página nunca vê token nem chave. */
    static final String SCHEME = "mystream-sub://";
    private static final String LEGENDAS = SCHEME + "legendas";
    private static final String SUBSOURCE = SCHEME + "subsource/";
    private static final String LEGENDAS_DOWNLOAD = "/api/v1/download/";
    private static final int TIMEOUT_MS = 4000;
    private static final int MAX_BYTES = 4 * 1024 * 1024;
    private static final int MAX_REDIRECTS = 3;
    // o token do Legendas.net vale 1 h
    private static final long TOKEN_MS = 50 * 60 * 1000;
    // filme conhecido, só para conferir se a chave do SubSource é aceita
    private static final String PROBE = "tt0113277";

    private static final Pattern EPISODE = Pattern.compile("(?i)(?:^|[^a-z0-9])s(\\d{1,2})[ ._-]*e(\\d{1,3})(?:[ ._]*(?:-|a)[ ._]*e?(\\d{1,3})(?![0-9a-z]))?");
    private static final Pattern EPISODE_X = Pattern.compile("(?i)(?:^|[^a-z0-9])(\\d{1,2})x(\\d{2,3})(?![0-9])");
    private static final Pattern SUBTITLE_FILE = Pattern.compile("(?i).*\\.(srt|ass|ssa|vtt)$");
    private static final Pattern FORCED = Pattern.compile("(?i)(^|[^a-z])(forced|for[cç]ad[ao])([^a-z]|$)");

    /** E-mail/senha ou chave recusados: tentar de novo não adianta. */
    static final class RefusedException extends IOException {
        RefusedException(String message) {
            super(message);
        }
    }

    /** Limite do dia (ou do minuto) atingido. */
    static final class LimitException extends IOException {
        final boolean daily;

        LimitException(boolean daily) {
            super(daily ? "limite diário" : "muitos pedidos");
            this.daily = daily;
        }
    }

    /** O que está tocando: "tt123" (filme) ou "tt123:1:2" (episódio). */
    static final class Title {
        final String imdbId;
        final int season;
        final int episode;

        private Title(String imdbId, int season, int episode) {
            this.imdbId = imdbId;
            this.season = season;
            this.episode = episode;
        }

        boolean isEpisode() {
            return episode >= 0;
        }

        static Title of(String videoId) {
            Matcher match = Pattern.compile("(tt\\d+)(?::(\\d{1,4}):(\\d{1,4}))?").matcher(videoId == null ? "" : videoId);
            if (!match.matches()) return null;
            boolean episode = match.group(2) != null;
            return new Title(match.group(1), episode ? Integer.parseInt(match.group(2)) : -1, episode ? Integer.parseInt(match.group(3)) : -1);
        }
    }

    private static final class Response {
        final int status;
        final byte[] body;

        Response(int status, byte[] body) {
            this.status = status;
            this.body = body;
        }

        String text() {
            return new String(body, StandardCharsets.UTF_8);
        }

        JSONObject json() throws IOException {
            try {
                return new JSONObject(text());
            } catch (JSONException error) {
                throw new IOException("resposta inesperada (HTTP " + status + ")");
            }
        }
    }

    private final String legendasBase;
    private final String subSourceBase;
    private String token;
    private String tokenEmail;
    private long tokenAt;

    SubtitleProviders() {
        this("https://legendas.net", "https://api.subsource.net");
    }

    SubtitleProviders(String legendasBase, String subSourceBase) {
        this.legendasBase = legendasBase;
        this.subSourceBase = subSourceBase;
    }

    // ---------------------------------------------------------------- Legendas.net

    /** Entra e guarda o token em memória. RefusedException: e-mail ou senha errados. */
    synchronized void legendasLogin(String email, String password) throws IOException {
        token = null;
        String body;
        try {
            body = new JSONObject().put("email", email).put("password", password).toString();
        } catch (JSONException error) {
            throw new IOException(error);
        }
        Response response = request(legendasBase + "/api/v1/login", null, null, body);
        if (response.status == 401) {
            throw new RefusedException(response.text().contains("not activated") ? "Ative a conta pelo e-mail do Legendas.net." : "E-mail ou senha incorretos.");
        }
        check(response);
        String received = response.json().optString("access_token", "");
        if (received.isEmpty()) throw new IOException("login sem token");
        token = received;
        tokenEmail = email;
        tokenAt = System.currentTimeMillis();
    }

    synchronized void legendasForget() {
        token = null;
    }

    private synchronized String legendasToken(String email, String password) throws IOException {
        if (token == null || !email.equals(tokenEmail) || System.currentTimeMillis() - tokenAt > TOKEN_MS) legendasLogin(email, password);
        return token;
    }

    // token vencido antes da hora: entra de novo uma vez
    private Response legendasGet(String path, String email, String password) throws IOException {
        Response response = request(legendasBase + path, "Authorization", "Bearer " + legendasToken(email, password), null);
        if (response.status != 401) return response;
        legendasForget();
        return request(legendasBase + path, "Authorization", "Bearer " + legendasToken(email, password), null);
    }

    /** [{ url, release, hi }] */
    JSONArray legendasSearch(Title title, String email, String password) throws IOException {
        String query = "imdb_id=" + title.imdbId + "&per_page=25";
        if (title.isEpisode()) query += "&tv_season=" + title.season + "&tv_episode=" + title.episode;
        Response response = legendasGet("/api/v1/search/" + (title.isEpisode() ? "tv" : "movie") + "?" + query, email, password);
        check(response);
        JSONArray hits = response.json().optJSONArray(title.isEpisode() ? "tv_shows" : "movies");
        JSONArray found = new JSONArray();
        for (int i = 0; hits != null && i < hits.length(); i++) {
            JSONObject hit = hits.optJSONObject(i);
            if (hit == null) continue;
            if (title.isEpisode() && (hit.optInt("season", title.season) != title.season || hit.optInt("episode", title.episode) != title.episode)) continue;
            String path = hit.optString("path", "");
            if (!path.startsWith(LEGENDAS_DOWNLOAD)) continue;
            found.put(item(LEGENDAS + path, hit.isNull("release_name") ? "" : hit.optString("release_name", ""), false));
        }
        return found;
    }

    private byte[] legendasDownload(String path, String email, String password) throws IOException {
        if (!path.startsWith(LEGENDAS_DOWNLOAD) || path.contains("..")) throw new IOException("endereço inválido");
        Response response = legendasGet(path, email, password);
        check(response);
        // limite do dia (conta grátis: 15 legendas) vem com HTTP 200 e um JSON no lugar do arquivo
        if (response.text().trim().startsWith("{")) throw new LimitException(true);
        return response.body;
    }

    // ---------------------------------------------------------------- SubSource

    /** RefusedException: chave recusada. */
    void subSourceCheck(String key) throws IOException {
        subSourceGet("/movies/search?searchType=imdb&imdb=" + PROBE, key);
    }

    private Response subSourceGet(String path, String key) throws IOException {
        Response response = request(subSourceBase + "/api/v1" + path, "X-API-Key", key, null);
        if (response.status == 401 || response.status == 403) throw new RefusedException("O SubSource não aceitou esta chave.");
        check(response);
        return response;
    }

    /** [{ url, release, hi }]. No SubSource cada temporada é um título, e a lista vem da temporada toda. */
    JSONArray subSourceSearch(Title title, String key) throws IOException {
        JSONArray found = new JSONArray();
        String season = title.isEpisode() ? "&season=" + title.season : "";
        JSONArray titles = subSourceGet("/movies/search?searchType=imdb&imdb=" + title.imdbId + season, key).json().optJSONArray("data");
        long movieId = -1;
        for (int i = 0; titles != null && i < titles.length() && movieId < 0; i++) {
            JSONObject entry = titles.optJSONObject(i);
            if (entry == null) continue;
            if (title.isEpisode() ? entry.optInt("season", -1) == title.season : !"tvseries".equals(entry.optString("type"))) movieId = entry.optLong("movieId", -1);
        }
        if (movieId < 0) return found;
        JSONArray list = subSourceGet("/subtitles?movieId=" + movieId + "&language=brazilian_portuguese&limit=100", key).json().optJSONArray("data");
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONObject entry = list.optJSONObject(i);
            if (entry == null || entry.optBoolean("foreignParts", false)) continue; // só as falas estrangeiras
            if (!"brazilian_portuguese".equals(entry.optString("language"))) continue;
            long id = entry.optLong("subtitleId", -1);
            String release = join(entry.optJSONArray("releaseInfo"));
            if (id < 0 || (title.isEpisode() && episodeFit(release, title.season, title.episode) < 0)) continue;
            String url = SUBSOURCE + id + (title.isEpisode() ? "/" + title.season + "/" + title.episode : "");
            found.put(item(url, release, entry.optBoolean("hearingImpaired", false)));
        }
        return found;
    }

    private byte[] subSourceDownload(String path, String key) throws IOException {
        Matcher match = Pattern.compile("(\\d+)(?:/(\\d+)/(\\d+))?").matcher(path);
        if (!match.matches()) throw new IOException("endereço inválido");
        byte[] zip = subSourceGet("/subtitles/" + match.group(1) + "/download", key).body;
        boolean episode = match.group(2) != null;
        byte[] file = unzip(zip, episode ? Integer.parseInt(match.group(2)) : -1, episode ? Integer.parseInt(match.group(3)) : -1);
        if (file == null) throw new IOException("o arquivo não tem a legenda deste vídeo");
        return file;
    }

    // ---------------------------------------------------------------- comum

    static boolean handles(String url) {
        return url != null && url.startsWith(SCHEME);
    }

    static boolean isLegendas(String url) {
        return url != null && url.startsWith(LEGENDAS + "/");
    }

    byte[] download(String url, String email, String password, String key) throws IOException {
        if (isLegendas(url)) {
            if (email == null || password == null) throw new RefusedException("sem conta do Legendas.net");
            return legendasDownload(url.substring(LEGENDAS.length()), email, password);
        }
        if (!url.startsWith(SUBSOURCE)) throw new IOException("endereço inválido");
        if (key == null) throw new RefusedException("sem chave do SubSource");
        return subSourceDownload(url.substring(SUBSOURCE.length()), key);
    }

    /** O nome é deste episódio? 1 = sim, 0 = não diz (temporada inteira), -1 = é de outro. */
    static int episodeFit(String text, int season, int episode) {
        boolean named = false;
        Matcher match = EPISODE.matcher(text);
        while (match.find()) {
            named = true;
            int first = Integer.parseInt(match.group(2));
            int last = match.group(3) != null ? Math.max(first, Integer.parseInt(match.group(3))) : first;
            if (Integer.parseInt(match.group(1)) == season && episode >= first && episode <= last) return 1;
        }
        match = EPISODE_X.matcher(text);
        while (match.find()) {
            named = true;
            if (Integer.parseInt(match.group(1)) == season && Integer.parseInt(match.group(2)) == episode) return 1;
        }
        return named ? -1 : 0;
    }

    /** Legenda certa dentro do zip (episode < 0: filme); null se não tem. */
    static byte[] unzip(byte[] zip, int season, int episode) throws IOException {
        byte[] unnamed = null;
        int unnamedCount = 0;
        byte[] forced = null;
        int total = 0;
        // nomes em qualquer codificação: Latin-1 nunca falha, e só a parte ASCII interessa
        try (ZipInputStream input = new ZipInputStream(new ByteArrayInputStream(zip), StandardCharsets.ISO_8859_1)) {
            ZipEntry entry;
            while ((entry = input.getNextEntry()) != null) {
                String name = entry.getName().substring(entry.getName().lastIndexOf('/') + 1);
                if (entry.isDirectory() || name.startsWith("._") || !SUBTITLE_FILE.matcher(name).matches()) continue;
                byte[] bytes = readAll(input);
                total += bytes.length;
                if (total > 8 * MAX_BYTES) throw new IOException("zip grande demais");
                int fit = episode < 0 ? 0 : episodeFit(name, season, episode);
                if (fit < 0) continue;
                if (FORCED.matcher(name).find()) {
                    if (forced == null) forced = bytes;
                } else if (fit > 0) {
                    return bytes;
                } else {
                    unnamedCount++;
                    if (unnamed == null || bytes.length > unnamed.length) unnamed = bytes;
                }
            }
        }
        // episódio: vários arquivos sem número não dizem qual é; filme: o maior é o completo
        if (unnamed != null) return episode < 0 || unnamedCount == 1 ? unnamed : null;
        return episode < 0 ? forced : null;
    }

    private static JSONObject item(String url, String release, boolean hearingImpaired) {
        try {
            return new JSONObject().put("url", url).put("release", release).put("hi", hearingImpaired);
        } catch (JSONException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static String join(JSONArray list) {
        List<String> parts = new ArrayList<>();
        for (int i = 0; list != null && i < list.length(); i++) parts.add(list.optString(i, ""));
        return String.join(" + ", parts);
    }

    private static void check(Response response) throws IOException {
        if (response.status == 429) throw new LimitException(false);
        if (response.status != 200) throw new IOException("HTTP " + response.status);
    }

    // Segue redirecionamento na mão: a chave e o token não vão para outro endereço.
    private static Response request(String address, String header, String value, String jsonBody) throws IOException {
        URL url = new URL(address);
        String origin = url.getProtocol() + "://" + url.getAuthority();
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            try {
                connection.setConnectTimeout(TIMEOUT_MS);
                connection.setReadTimeout(TIMEOUT_MS);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestProperty("Accept", "*/*");
                connection.setRequestProperty("User-Agent", "MyStream");
                boolean sameOrigin = origin.equals(url.getProtocol() + "://" + url.getAuthority());
                if (header != null && sameOrigin) connection.setRequestProperty(header, value);
                if (jsonBody != null) {
                    connection.setRequestMethod("POST");
                    connection.setDoOutput(true);
                    connection.setRequestProperty("Content-Type", "application/json");
                    try (OutputStream output = connection.getOutputStream()) {
                        output.write(jsonBody.getBytes(StandardCharsets.UTF_8));
                    }
                }
                int status = connection.getResponseCode();
                String location = connection.getHeaderField("Location");
                if (status >= 300 && status < 400 && location != null && jsonBody == null) {
                    URL next = new URL(url, location);
                    if (!"https".equals(next.getProtocol()) && !origin.equals(next.getProtocol() + "://" + next.getAuthority())) throw new IOException("redirecionamento inseguro");
                    url = next;
                    continue;
                }
                InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                if (stream == null) return new Response(status, new byte[0]);
                try (InputStream input = stream) {
                    return new Response(status, readAll(input));
                }
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException("redirecionamentos demais");
    }

    private static byte[] readAll(InputStream input) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[16 * 1024];
        int read;
        while ((read = input.read(chunk)) != -1) {
            buffer.write(chunk, 0, read);
            if (buffer.size() > MAX_BYTES) throw new IOException("arquivo grande demais");
        }
        return buffer.toByteArray();
    }
}
