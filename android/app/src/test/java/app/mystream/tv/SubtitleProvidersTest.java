// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.json.JSONArray;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/** Legendas.net e SubSource contra um servidor local que responde como as APIs documentadas. */
public class SubtitleProvidersTest {
    private static final String SRT = "1\n00:00:01,000 --> 00:00:02,000\nOlá\n";

    private final List<String> requests = Collections.synchronizedList(new ArrayList<>());
    private ServerSocket server;
    private SubtitleProviders providers;
    private volatile int logins;
    private volatile boolean expired;
    private volatile boolean quota;

    @Before
    public void start() throws IOException {
        server = new ServerSocket(0, 50, InetAddress.getLoopbackAddress());
        Thread thread = new Thread(() -> {
            while (!server.isClosed()) {
                try (Socket socket = server.accept()) {
                    answer(socket);
                } catch (IOException closed) {
                    // cliente desistiu ou o teste acabou
                }
            }
        });
        thread.setDaemon(true);
        thread.start();
        String base = "http://127.0.0.1:" + server.getLocalPort();
        providers = new SubtitleProviders(base, base);
    }

    @After
    public void stop() throws IOException {
        server.close();
    }

    private void answer(Socket socket) throws IOException {
        BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
        String path = reader.readLine().split(" ")[1];
        String auth = "";
        int length = 0;
        for (String line = reader.readLine(); line != null && !line.isEmpty(); line = reader.readLine()) {
            String lower = line.toLowerCase();
            if (lower.startsWith("authorization:") || lower.startsWith("x-api-key:")) auth = line.substring(line.indexOf(':') + 1).trim();
            if (lower.startsWith("content-length:")) length = Integer.parseInt(line.substring(15).trim());
        }
        char[] body = new char[length];
        for (int read = 0; read < length; ) read += reader.read(body, read, length - read);
        requests.add(path);
        int status = 200;
        byte[] bytes;
        if (path.equals("/api/v1/login")) {
            boolean good = new String(body).contains("\"certa\"");
            if (good) logins++;
            status = good ? 200 : 401;
            bytes = utf(good ? "{\"access_token\":\"t" + logins + "\",\"code\":200}" : "{\"message\":\"Invalid username/password\",\"status\":401}");
        } else if (path.startsWith("/api/v1/search/") || path.startsWith("/api/v1/download/")) {
            boolean valid = auth.startsWith("Bearer t") && !(expired && auth.equals("Bearer t1"));
            status = valid ? 200 : 401;
            if (!valid) bytes = utf("{\"msg\":\"Token has expired\"}");
            else if (path.startsWith("/api/v1/download/")) bytes = utf(quota ? "{\"message\":\"Daily download limit reached\"}" : SRT);
            else if (path.startsWith("/api/v1/search/movie")) bytes = utf("{\"movies\":[{\"id\":1,\"path\":\"/api/v1/download/movie/m1.srt?movie_id=11&legenda_id=1\",\"release_name\":\"Filme.2026-NeoNoir\"},{\"id\":2,\"path\":\"https://outro.site/x\",\"release_name\":null}]}");
            else bytes = utf("{\"tv_shows\":[{\"path\":\"/api/v1/download/tv/a.srt\",\"season\":1,\"episode\":2,\"release_name\":null},{\"path\":\"/api/v1/download/tv/b.srt\",\"season\":1,\"episode\":3,\"release_name\":\"x\"}]}");
        } else if (!auth.equals("chave")) {
            status = 401;
            bytes = utf("{\"error\":\"Invalid API key\"}");
        } else if (path.startsWith("/api/v1/movies/search")) {
            bytes = utf(path.contains("season") ? "{\"data\":[{\"movieId\":5,\"type\":\"tvseries\",\"season\":2},{\"movieId\":7,\"type\":\"tvseries\",\"season\":1}]}" : "{\"data\":[{\"movieId\":3,\"type\":\"movie\",\"season\":null}]}");
        } else if (path.endsWith("/download")) {
            bytes = zip("Serie S01E03.srt", "tres", "Serie S01E02.srt", SRT);
        } else {
            bytes = utf("{\"data\":["
                    + "{\"subtitleId\":10,\"language\":\"brazilian_portuguese\",\"releaseInfo\":[\"Serie.S01E02.WEB\",\"Serie.S01E02.HDTV\"],\"hearingImpaired\":true},"
                    + "{\"subtitleId\":11,\"language\":\"brazilian_portuguese\",\"releaseInfo\":[\"Serie.S01E09.WEB\"]},"
                    + "{\"subtitleId\":12,\"language\":\"brazilian_portuguese\",\"releaseInfo\":[\"Serie Season 1\"]},"
                    + "{\"subtitleId\":13,\"language\":\"portuguese\",\"releaseInfo\":[\"Serie.S01E02\"]},"
                    + "{\"subtitleId\":14,\"language\":\"brazilian_portuguese\",\"releaseInfo\":[\"Serie.S01E02\"],\"foreignParts\":true}]}");
        }
        OutputStream output = socket.getOutputStream();
        output.write(utf("HTTP/1.1 " + status + " X\r\nContent-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n"));
        output.write(bytes);
        output.flush();
    }

    private static byte[] utf(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }

    private static byte[] zip(String... files) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream output = new ZipOutputStream(bytes)) {
            for (int i = 0; i < files.length; i += 2) {
                output.putNextEntry(new ZipEntry(files[i]));
                output.write(utf(files[i + 1]));
                output.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    private static String text(byte[] bytes) {
        return bytes == null ? null : new String(bytes, StandardCharsets.UTF_8);
    }

    @Test
    public void legendasFilme() throws Exception {
        JSONArray found = providers.legendasSearch(SubtitleProviders.Title.of("tt11995650"), "a@b.c", "certa");
        assertEquals(1, found.length()); // endereço de outro site é ignorado
        assertEquals("Filme.2026-NeoNoir", found.getJSONObject(0).getString("release"));
        String url = found.getJSONObject(0).getString("url");
        assertTrue(SubtitleProviders.handles(url) && SubtitleProviders.isLegendas(url));
        assertEquals(SRT, text(providers.download(url, "a@b.c", "certa", null)));
        assertEquals(1, logins); // o mesmo token serve para a busca e o download
        assertTrue(requests.contains("/api/v1/search/movie?imdb_id=tt11995650&per_page=25"));
    }

    @Test
    public void legendasEpisodioETokenVencido() throws Exception {
        providers.legendasLogin("a@b.c", "certa");
        expired = true;
        JSONArray found = providers.legendasSearch(SubtitleProviders.Title.of("tt1:1:2"), "a@b.c", "certa");
        assertEquals(1, found.length());
        assertEquals("", found.getJSONObject(0).getString("release"));
        assertEquals(2, logins);
    }

    @Test
    public void legendasSenhaErradaELimite() throws Exception {
        try {
            providers.legendasLogin("a@b.c", "errada");
            fail();
        } catch (SubtitleProviders.RefusedException expected) {
            assertEquals("E-mail ou senha incorretos.", expected.getMessage());
        }
        quota = true;
        try {
            providers.download("mystream-sub://legendas/api/v1/download/movie/m1.srt", "a@b.c", "certa", null);
            fail();
        } catch (SubtitleProviders.LimitException expected) {
            assertTrue(expected.daily);
        }
    }

    @Test
    public void subSourceEpisodio() throws Exception {
        JSONArray found = providers.subSourceSearch(SubtitleProviders.Title.of("tt1:1:2"), "chave");
        assertEquals(2, found.length()); // fora: outro episódio, Portugal e só falas estrangeiras
        assertEquals("Serie.S01E02.WEB + Serie.S01E02.HDTV", found.getJSONObject(0).getString("release"));
        assertTrue(found.getJSONObject(0).getBoolean("hi"));
        assertTrue(requests.get(1).contains("movieId=7&")); // a temporada certa
        assertEquals(SRT, text(providers.download(found.getJSONObject(1).getString("url"), null, null, "chave")));
    }

    @Test
    public void subSourceFilmeEChaveErrada() throws Exception {
        providers.subSourceCheck("chave");
        assertEquals("mystream-sub://subsource/10", providers.subSourceSearch(SubtitleProviders.Title.of("tt2"), "chave").getJSONObject(0).getString("url"));
        try {
            providers.subSourceCheck("outra");
            fail();
        } catch (SubtitleProviders.RefusedException expected) {
            assertFalse(expected.getMessage().isEmpty());
        }
    }

    @Test
    public void enderecoForaDoLugarNaoSai() {
        for (String url : new String[] { "mystream-sub://legendas/api/v1/login", "mystream-sub://legendas/api/v1/download/../login", "mystream-sub://subsource/../x", "mystream-sub://outro/1" }) {
            try {
                providers.download(url, "a@b.c", "certa", "chave");
                fail(url);
            } catch (IOException expected) {
                assertTrue(requests.isEmpty());
            }
        }
    }

    @Test
    public void episodioPeloNome() {
        assertEquals(1, SubtitleProviders.episodeFit("Serie.S01E02.1080p.x264", 1, 2));
        assertEquals(1, SubtitleProviders.episodeFit("Serie 1x02 1920x1080", 1, 2));
        assertEquals(1, SubtitleProviders.episodeFit("Serie S01E01-E10", 1, 7));
        assertEquals(-1, SubtitleProviders.episodeFit("Serie S01E02-1080p", 1, 7));
        assertEquals(-1, SubtitleProviders.episodeFit("Serie.S02E02", 1, 2));
        assertEquals(0, SubtitleProviders.episodeFit("Serie Season 1 1920x1080", 1, 2));
    }

    @Test
    public void arquivoCertoNoZip() throws Exception {
        assertEquals("completa mesmo", text(SubtitleProviders.unzip(zip("leia.txt", "x", "filme.forced.srt", "so as placas do filme inteiro", "filme.srt", "completa mesmo"), -1, -1)));
        assertEquals("dois", text(SubtitleProviders.unzip(zip("a/S01E01.srt", "um", "a/S01E02.srt", "dois"), 1, 2)));
        assertEquals("unica", text(SubtitleProviders.unzip(zip("legenda.srt", "unica"), 1, 2)));
        assertNull(SubtitleProviders.unzip(zip("a.srt", "um", "b.srt", "dois"), 1, 2)); // qual delas?
        assertNull(SubtitleProviders.unzip(zip("S01E05.srt", "cinco"), 1, 2));
    }

    @Test
    public void tituloPeloId() {
        assertFalse(SubtitleProviders.Title.of("tt5").isEpisode());
        assertEquals(12, SubtitleProviders.Title.of("tt5:3:12").episode);
        assertNull(SubtitleProviders.Title.of("kitsu:5:1"));
        assertNull(SubtitleProviders.Title.of(null));
    }
}
