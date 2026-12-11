// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import android.app.ActivityManager;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;

/**
 * Parâmetros do motor de torrent da TV (Rivulet) escolhidos pelo hardware:
 *
 * | TV (RAM total) | cache em RAM | teto de memória |
 * |----------------|--------------|-----------------|
 * | até 1,5 GB     | 128 MB       | 200 MB          |
 * | até 2,5 GB     | 192 MB       | 280 MB          |
 * | mais           | 256 MB       | 360 MB          |
 *
 * | Rede   | peers/torrent | meia-abertas | ratio de upload            |
 * |--------|---------------|--------------|----------------------------|
 * | cabo   | 100           | 50           | sem limite                 |
 * | Wi-Fi  | 35            | 17           | 1.0 (rádio livre p/ baixar)|
 *
 * No Wi-Fi o gargalo é o chip da TV (muitas vezes 1×1, 2,4 GHz): conexões demais disputam o rádio
 * e o upload compete com o download no mesmo canal (half-duplex). No cabo a placa aguenta: mais
 * conexões acham mais rápido os poucos seeders de um lançamento dublado.
 */
final class EngineProfile {
    private static final long MB = 1024L * 1024L;

    final long cacheBytes;
    final long memLimitBytes;
    final int peers;
    final double seedRatio;
    final boolean wired;

    private EngineProfile(long cacheBytes, long memLimitBytes, int peers, double seedRatio, boolean wired) {
        this.cacheBytes = cacheBytes;
        this.memLimitBytes = memLimitBytes;
        this.peers = peers;
        this.seedRatio = seedRatio;
        this.wired = wired;
    }

    static EngineProfile detect(Context context) {
        long totalRam = totalRam(context);
        boolean wired = isWired(context);
        long cache;
        if (totalRam > 0 && totalRam <= 1536 * MB) cache = 128 * MB;
        else if (totalRam > 0 && totalRam <= 2560 * MB) cache = 192 * MB;
        else if (totalRam > 0) cache = 256 * MB;
        else cache = 128 * MB; // não deu para medir: o perfil mais seguro
        // o processo usa ~cache + 70 MB (Go + conexões); o teto faz o GC agir antes do sistema matar
        long memLimit = cache + (cache <= 128 * MB ? 72 : 88) * MB;
        return new EngineProfile(cache, memLimit, wired ? 100 : 35, wired ? 0 : 1.0, wired);
    }

    private static long totalRam(Context context) {
        try {
            ActivityManager manager = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
            manager.getMemoryInfo(info);
            return info.totalMem;
        } catch (RuntimeException error) {
            return 0;
        }
    }

    private static boolean isWired(Context context) {
        try {
            ConnectivityManager manager = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            Network network = manager.getActiveNetwork();
            NetworkCapabilities caps = network != null ? manager.getNetworkCapabilities(network) : null;
            return caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET);
        } catch (RuntimeException error) {
            return false;
        }
    }

    @Override
    public String toString() {
        return (wired ? "cabo" : "Wi-Fi") + ", cache " + cacheBytes / MB + " MB, teto " + memLimitBytes / MB
                + " MB, " + peers + " peers" + (seedRatio > 0 ? ", ratio " + seedRatio : "");
    }
}
