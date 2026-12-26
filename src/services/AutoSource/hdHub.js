// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Regras do add-on HdHub: vídeo pronto com o áudio original, só para o legendado. É feito para o
// público indiano, então quase tudo vem com hindi junto (o player escolhe a faixa original).
// Conferido em 25/12/2026 em 12 títulos: Cloudflare e PixelDrain entregam vídeo; os outros três
// devolvem uma página da web ou erro 400.

const ADDON_ID = 'com.stremio.HdHub';
const WEB_PAGES = /(^|\.)(hubcloud|hubdrive)\.[a-z]+$|(^|\.)googleusercontent\.com$/;
const INDIAN = /\b(hindi|tamil|telugu|kannada|malayalam)\b/;
// os nomes chegam cortados ("Hindi DDP 5.1 + Eng")
const OTHER_AUDIO = /\beng|\b(dual|multi)\b/;

const hostOf = (url) => {
    try {
        return new URL(url).hostname.toLowerCase();
    } catch (_) {
        return '';
    }
};

/** O link abre uma página, não um vídeo? */
const isWebPage = (addonId, url) => addonId === ADDON_ID && WEB_PAGES.test(hostOf(url));

/** Só diz áudio indiano? (num filme indiano é o original, por isso não é barrado) */
const onlyIndianAudio = (addonId, text) => addonId === ADDON_ID && INDIAN.test(text) && !OTHER_AUDIO.test(text);

module.exports = { ADDON_ID, isWebPage, onlyIndianAudio };
