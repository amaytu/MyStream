// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import android.net.Uri;

import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.TransferListener;

import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Descobre que um link é HLS quando só o destino do redirecionamento diz isso (FrostStream:
 * "/movie/v1.…" → "…/playlist.m3u8"). O ExoPlayer decide o formato pelo endereço original e recusa a
 * lista. Guarda o destino, para abrir direto nele: o link original pode contar como mais um play.
 */
final class HlsRedirect implements TransferListener {
    // escritos na thread que carrega o vídeo, lidos na principal
    private volatile String lastPlaylist;
    private volatile String lastSource;
    private String source;
    private String playlist;

    /** O endereço ou o tipo da resposta dizem que é uma lista HLS? */
    static boolean isPlaylist(String url, String contentType) {
        String type = contentType == null ? "" : contentType.toLowerCase(Locale.ROOT);
        if (type.contains("mpegurl")) return true;
        String path = url == null ? "" : url.split("[?#]", 2)[0].toLowerCase(Locale.ROOT);
        return path.endsWith(".m3u8");
    }

    /** O último pedido deste link caiu numa lista HLS: passa a abrir por ela. */
    boolean accept(String url) {
        if (url == null || lastPlaylist == null || !url.equals(lastSource)) return false;
        source = url;
        playlist = lastPlaylist;
        return true;
    }

    /** Endereço da lista deste link, ou null se ele não é HLS (ou ainda não se sabe). */
    String playlistFor(String url) {
        return url != null && url.equals(source) ? playlist : null;
    }

    void opened(String requested, String resolved, String contentType) {
        if (!isPlaylist(resolved, contentType)) return;
        lastSource = requested;
        lastPlaylist = resolved;
    }

    @Override
    public void onTransferStart(DataSource dataSource, DataSpec dataSpec, boolean isNetwork) {
        Uri resolved = dataSource.getUri();
        if (resolved == null) return;
        String type = null;
        for (Map.Entry<String, List<String>> header : dataSource.getResponseHeaders().entrySet()) {
            if ("content-type".equalsIgnoreCase(header.getKey()) && !header.getValue().isEmpty()) type = header.getValue().get(0);
        }
        opened(dataSpec.uri.toString(), resolved.toString(), type);
    }

    @Override
    public void onTransferInitializing(DataSource dataSource, DataSpec dataSpec, boolean isNetwork) {
    }

    @Override
    public void onBytesTransferred(DataSource dataSource, DataSpec dataSpec, boolean isNetwork, int bytes) {
    }

    @Override
    public void onTransferEnd(DataSource dataSource, DataSpec dataSpec, boolean isNetwork) {
    }
}
