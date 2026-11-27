// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Qual faixa de áudio tocar quando o arquivo tem mais de uma (ex.: "Dual Audio"):
//   - Dublado: português.
//   - Legendado: o áudio ORIGINAL do título (anime em japonês, filme americano em inglês…).
// O ExoPlayer recebe a lista em ordem de preferência (códigos ISO 639-1).

const PORTUGUESE = ['pt-BR', 'pt'];
const FALLBACK_ORIGINAL = ['en'];

// País de origem (como o Cinemeta escreve) -> idioma original
const COUNTRY_LANGUAGE = {
    'usa': 'en', 'united states': 'en', 'uk': 'en', 'united kingdom': 'en', 'canada': 'en', 'australia': 'en',
    'ireland': 'en', 'new zealand': 'en', 'south africa': 'en',
    'japan': 'ja', 'south korea': 'ko', 'korea': 'ko', 'north korea': 'ko',
    'china': 'zh', 'hong kong': 'zh', 'taiwan': 'zh',
    'france': 'fr', 'belgium': 'fr', 'switzerland': 'fr',
    'spain': 'es', 'mexico': 'es', 'argentina': 'es', 'colombia': 'es', 'chile': 'es', 'peru': 'es', 'uruguay': 'es', 'venezuela': 'es',
    'germany': 'de', 'austria': 'de', 'west germany': 'de',
    'italy': 'it', 'brazil': 'pt', 'portugal': 'pt',
    'india': 'hi', 'russia': 'ru', 'soviet union': 'ru', 'turkey': 'tr', 'thailand': 'th', 'poland': 'pl',
    'netherlands': 'nl', 'sweden': 'sv', 'denmark': 'da', 'norway': 'no', 'finland': 'fi', 'iceland': 'is',
    'israel': 'he', 'iran': 'fa', 'indonesia': 'id', 'philippines': 'tl', 'vietnam': 'vi', 'greece': 'el',
    'czech republic': 'cs', 'hungary': 'hu', 'romania': 'ro', 'ukraine': 'uk', 'egypt': 'ar', 'nigeria': 'en',
};

/** Idioma original a partir do país ("South Korea" / "USA, UK") — o 1º país vale. */
const languageForCountry = (country) => {
    if (typeof country !== 'string' || country.trim().length === 0) return null;
    const first = country.split(/[,/]/)[0].trim().toLowerCase();
    return COUNTRY_LANGUAGE[first] || null;
};

const isAnime = ({ id, type }) => (typeof id === 'string' && id.startsWith('kitsu:')) || type === 'anime';

/**
 * @param {{ audio: 'dub'|'sub', id: string, type: string, country?: string|null }} title
 * @returns {string[]} idiomas de áudio em ordem de preferência
 */
const audioLanguagesFor = ({ audio, id, type, country = null }) => {
    if (audio !== 'sub') return PORTUGUESE;
    if (isAnime({ id, type })) return ['ja'];
    const original = languageForCountry(country);
    if (original === 'pt') return PORTUGUESE; // filme brasileiro/português: o original já é português
    return original !== null ? [original, ...FALLBACK_ORIGINAL.filter((language) => language !== original)] : FALLBACK_ORIGINAL;
};

/** País de origem pelo Cinemeta (só títulos com ID do IMDb; anime não precisa). */
const fetchCountry = async ({ id, type }, fetchImpl = globalThis.fetch) => {
    if (typeof id !== 'string' || !id.startsWith('tt') || typeof fetchImpl !== 'function') return null;
    const kind = type === 'movie' ? 'movie' : 'series';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const response = await fetchImpl(`https://v3-cinemeta.strem.io/meta/${kind}/${encodeURIComponent(id)}.json`, { signal: controller.signal });
        if (!response.ok) return null;
        const json = await response.json();
        return json && json.meta && typeof json.meta.country === 'string' ? json.meta.country : null;
    } catch (_) {
        return null;
    } finally {
        clearTimeout(timer);
    }
};

module.exports = { audioLanguagesFor, languageForCountry, fetchCountry };
