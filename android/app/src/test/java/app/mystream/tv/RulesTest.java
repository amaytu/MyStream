// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.view.KeyEvent;

import org.junit.Test;

/** Regras puras do app da TV (sem aparelho nem emulador): gradlew testDebugUnitTest. */
public class RulesTest {
    @Test
    public void versaoMaisNova() {
        assertTrue(AppUpdater.isNewer("1.10.0", "1.9.3"));
        assertTrue(AppUpdater.isNewer("v2.0.0", "1.9.9"));
        assertFalse(AppUpdater.isNewer("1.5.0", "1.5.0"));
        assertFalse(AppUpdater.isNewer("1.4.1", "1.5.0"));
        assertFalse(AppUpdater.isNewer("1.5.0-beta", "1.5.0"));
        assertFalse(AppUpdater.isNewer("", "1.0.0"));
        assertFalse(AppUpdater.isNewer(null, "1.0.0"));
    }

    @Test
    public void etiquetaDoEpisodio() {
        assertEquals("T1EP1 · Piloto", PlayerActivity.episodeLabel("T1EP1", "Piloto"));
        assertEquals("T1EP1", PlayerActivity.episodeLabel("T1EP1", "t1ep1"));
        assertEquals("T1EP1", PlayerActivity.episodeLabel("T1EP1", null));
        assertEquals("Piloto", PlayerActivity.episodeLabel("", "Piloto"));
    }

    @Test
    public void esperaDaFonteTemLimite() {
        // viva: espera até o limite dela, com ou sem reserva
        assertTrue(PlayerActivity.keepWaiting(true, 60_000, 90_000, true));
        assertFalse(PlayerActivity.keepWaiting(true, 90_000, 90_000, true));
        assertFalse(PlayerActivity.keepWaiting(true, 90_000, 90_000, false));
        // morta: troca já se há reserva; sem reserva, dá até 45 s
        assertFalse(PlayerActivity.keepWaiting(false, 15_000, 90_000, true));
        assertTrue(PlayerActivity.keepWaiting(false, 15_000, 90_000, false));
        assertFalse(PlayerActivity.keepWaiting(false, 45_000, 90_000, false));
    }

    @Test
    public void teclasDoSistemaPassamNoCarregamento() {
        assertFalse(PlayerActivity.isPlayerKey(KeyEvent.KEYCODE_VOLUME_UP));
        assertFalse(PlayerActivity.isPlayerKey(KeyEvent.KEYCODE_VOLUME_MUTE));
        assertFalse(PlayerActivity.isPlayerKey(KeyEvent.KEYCODE_POWER));
        assertFalse(PlayerActivity.isPlayerKey(KeyEvent.KEYCODE_BACK));
        assertTrue(PlayerActivity.isPlayerKey(KeyEvent.KEYCODE_DPAD_CENTER));
        assertTrue(PlayerActivity.isPlayerKey(KeyEvent.KEYCODE_MEDIA_PLAY));
    }

    @Test
    public void nomeDaFaixa() {
        assertEquals("Português (Brasil) · 5.1", PlayerActivity.trackLabel("pt-BR", null, 6));
        assertEquals("Português (Brasil) · baixada", PlayerActivity.trackLabel("pob", "baixada", -1));
        assertEquals("Inglês · Comentários", PlayerActivity.trackLabel("en", "Comentários", 2));
        assertEquals("Faixa 2", PlayerActivity.trackLabel("und", "Faixa 2", 2));
        assertEquals("Sem nome", PlayerActivity.trackLabel(null, null, 2));
    }

    /** O mesmo valor sai de crypto.createHmac('sha256', chave).update(nonce) no PC Boost. */
    @Test
    public void provaDoPareamento() {
        assertEquals("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
                LocalBoost.proof("key", "The quick brown fox jumps over the lazy dog"));
    }
}
