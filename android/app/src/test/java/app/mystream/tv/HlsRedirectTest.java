// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class HlsRedirectTest {
    private static final String LINK = "https://frost.test/movie/v1.abc";
    private static final String LIST = "https://cdn.test/v/playlist.m3u8?md5=x&expires=1";

    @Test
    public void reconheceListaPeloEnderecoOuPeloTipo() {
        assertTrue(HlsRedirect.isPlaylist(LIST, null));
        assertTrue(HlsRedirect.isPlaylist("https://cdn.test/x", "application/vnd.apple.mpegurl"));
        assertTrue(HlsRedirect.isPlaylist("https://cdn.test/x", "audio/mpegURL; charset=utf-8"));
        assertFalse(HlsRedirect.isPlaylist("https://cdn.test/v.mp4?next=a.m3u8", "video/mp4"));
        assertFalse(HlsRedirect.isPlaylist(null, null));
    }

    @Test
    public void abrePelaListaSoOLinkQueCaiuNela() {
        HlsRedirect hls = new HlsRedirect();
        assertFalse(hls.accept(LINK));
        hls.opened(LINK, LIST, null);
        assertNull(hls.playlistFor(LINK)); // só depois de o player recusar o formato
        assertFalse(hls.accept("https://outra.test/v"));
        assertTrue(hls.accept(LINK));
        assertEquals(LIST, hls.playlistFor(LINK));
        assertNull(hls.playlistFor("https://outra.test/v"));
    }

    @Test
    public void videoComumNaoEHls() {
        HlsRedirect hls = new HlsRedirect();
        hls.opened(LINK, "https://cdn.test/v.mp4", "video/mp4");
        assertFalse(hls.accept(LINK));
    }
}
