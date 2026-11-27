// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Onde ficam a abertura, o resumo ("anteriormente em…") e os créditos de um episódio, para o
// player oferecer "Pular abertura" e chamar o próximo episódio na hora dos créditos.
//   - Séries/filmes (ID do IMDb): IntroDB (introdb.app), base aberta mantida pela comunidade.
//   - Anime (ID do Kitsu): AniSkip, usando o ID do MyAnimeList que o próprio Kitsu informa.
// Tudo é opcional: sem dados, o player funciona como antes.

const INTRODB = 'https://api.introdb.app/segments';
const ANISKIP = 'https://api.aniskip.com/v2/skip-times';
const KITSU = 'https://kitsu.io/api/edge/anime';
const TIMEOUT_MS = 6000;
const MIN_SEGMENT_MS = 5000;

const segment = (startMs, endMs) => (
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs - startMs >= MIN_SEGMENT_MS ?
        { startMs: Math.round(startMs), endMs: Math.round(endMs) }
        :
        null
);

/** Resposta da IntroDB -> { intro, recap, outro } */
const parseIntroDb = (json) => {
    if (!json || typeof json !== 'object') return null;
    const pick = (value) => (value && typeof value === 'object' ? segment(value.start_ms, value.end_ms) : null);
    const result = { intro: pick(json.intro), recap: pick(json.recap), outro: pick(json.outro) };
    return result.intro || result.recap || result.outro ? result : null;
};

/** Resposta da AniSkip -> { intro (abertura), recap, outro (encerramento) } */
const parseAniSkip = (json) => {
    if (!json || json.found !== true || !Array.isArray(json.results)) return null;
    const find = (type) => {
        const item = json.results.find((result) => result && result.skipType === type && result.interval);
        return item ? segment(item.interval.startTime * 1000, item.interval.endTime * 1000) : null;
    };
    const result = { intro: find('op'), recap: find('recap'), outro: find('ed') };
    return result.intro || result.recap || result.outro ? result : null;
};

/** Qual base consultar para este vídeo (ou null) */
const lookupFor = ({ type, id, video }) => {
    if (typeof id !== 'string') return null;
    if (id.startsWith('tt') && type === 'series' && video && typeof video.season === 'number' && typeof video.episode === 'number' && video.season > 0) {
        return { source: 'introdb', imdbId: id, season: video.season, episode: video.episode };
    }
    if (id.startsWith('kitsu:') && video && typeof video.episode === 'number') {
        return { source: 'aniskip', kitsuId: id.slice('kitsu:'.length).split(':')[0], episode: video.episode };
    }
    return null;
};

const fetchJson = async (url, fetchImpl) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetchImpl(url, { signal: controller.signal });
        return response.ok ? await response.json() : null;
    } catch (_) {
        return null;
    } finally {
        clearTimeout(timer);
    }
};

const malIds = new Map();

/** @returns {Promise<{intro, recap, outro}|null>} */
const fetchSkipTimes = async ({ type, id, video }, fetchImpl = globalThis.fetch) => {
    const lookup = lookupFor({ type, id, video });
    if (lookup === null || typeof fetchImpl !== 'function') return null;
    if (lookup.source === 'introdb') {
        const query = new URLSearchParams({ imdb_id: lookup.imdbId, season: String(lookup.season), episode: String(lookup.episode) });
        return parseIntroDb(await fetchJson(`${INTRODB}?${query}`, fetchImpl));
    }
    let malId = malIds.get(lookup.kitsuId);
    if (malId === undefined) {
        const mappings = await fetchJson(`${KITSU}/${encodeURIComponent(lookup.kitsuId)}/mappings?filter%5BexternalSite%5D=myanimelist/anime`, fetchImpl);
        const mapping = mappings && Array.isArray(mappings.data) ? mappings.data.find((item) => item && item.attributes && item.attributes.externalId) : null;
        malId = mapping ? mapping.attributes.externalId : null;
        malIds.set(lookup.kitsuId, malId);
    }
    if (malId === null) return null;
    return parseAniSkip(await fetchJson(`${ANISKIP}/${encodeURIComponent(malId)}/${lookup.episode}?types=op&types=ed&types=recap&episodeLength=0`, fetchImpl));
};

module.exports = { fetchSkipTimes, parseIntroDb, parseAniSkip, lookupFor };
