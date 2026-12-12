// Copyright (C) 2026 MyStream contributors — GPL-2.0

// "Novos episódios": episódios lançados das séries/animes que você acompanha (as da sua
// biblioteca). Quem descobre os episódios é o core (notificações, puxadas na abertura do app);
// aqui só juntamos nome, capa e "T2 · E5" de cada série para a fileira do Início.

const CINEMETA = 'https://v3-cinemeta.strem.io';
const KITSU = 'https://anime-kitsu.strem.fun';
const STORAGE_KEY = 'mystream.newEpisodes.metas';
const TTL_MS = 12 * 60 * 60 * 1000;
const MAX_ITEMS = 15;
const TIMEOUT_MS = 6000;

/** "tt123:2:5" → { season: 2, episode: 5 }; "kitsu:9:12" → { season: null, episode: 12 } */
const episodeOf = (videoId) => {
    const parts = String(videoId).split(':');
    if (parts[0] === 'kitsu') return { season: null, episode: parts[2] !== undefined ? Number(parts[2]) : null };
    return { season: parts[1] !== undefined ? Number(parts[1]) : null, episode: parts[2] !== undefined ? Number(parts[2]) : null };
};

const episodeLabel = ({ season, episode }) => {
    if (episode === null || !Number.isFinite(episode)) return '';
    return season !== null && Number.isFinite(season) ? `T${season} · E${episode}` : `E${episode}`;
};

/** Só os episódios que já saíram (o core às vezes guarda um aviso com data futura). */
const releasedVideos = (videos, now = Date.now()) => (Array.isArray(videos) ? videos : [])
    .filter((video) => video && typeof video.videoId === 'string')
    .filter((video) => !(Date.parse(video.videoReleased) > now));

/**
 * Selo "Novo episódio" do cartão: quantos episódios novos, já lançados, da série `metaId` o
 * core avisou. O aviso some quando o player abre a série (o core o dispensa no Load).
 */
const newEpisodesCount = (notifications, metaId, now = Date.now()) => {
    const items = notifications && notifications.items && typeof notifications.items === 'object' ? notifications.items : null;
    if (items === null || typeof metaId !== 'string') return 0;
    return releasedVideos(items[metaId], now).length;
};

const newEpisodesLabel = (count) => (count > 1 ? 'Novos episódios' : 'Novo episódio');

/**
 * Lista da fileira a partir das notificações do core.
 * @param {{ items: Object<string, Array<{ metaId, videoId, videoReleased }>> }} notifications
 * @param {Object<string, { name, poster, type }>} metas dados de cada série (por metaId)
 * @returns {Array<{ id, type, name, poster, posterShape, href, newVideos }>}
 */
const buildNewEpisodes = (notifications, metas, now = Date.now()) => {
    const items = notifications && notifications.items && typeof notifications.items === 'object' ? notifications.items : {};
    const out = [];
    for (const [metaId, videos] of Object.entries(items)) {
        const list = releasedVideos(videos, now);
        if (list.length === 0) continue;
        list.sort((a, b) => (Date.parse(b.videoReleased) || 0) - (Date.parse(a.videoReleased) || 0));
        const newest = list[0];
        const meta = metas[metaId];
        if (!meta || !meta.name) continue; // sem nome ainda: entra quando os dados chegarem
        const label = episodeLabel(episodeOf(newest.videoId));
        out.push({
            id: metaId,
            type: meta.type || 'series',
            name: label ? `${meta.name} · ${label}` : meta.name,
            poster: meta.poster || null,
            posterShape: 'poster',
            // abre o título já no episódio novo
            href: `#/detail/${encodeURIComponent(meta.type || 'series')}/${encodeURIComponent(metaId)}/${encodeURIComponent(newest.videoId)}`,
            newVideos: list.length,
            released: Date.parse(newest.videoReleased) || 0,
        });
    }
    // "released" só serve para ordenar (não vai para o cartão)
    return out.sort((a, b) => b.released - a.released).slice(0, MAX_ITEMS).map((card) => {
        const copy = { ...card };
        delete copy.released;
        return copy;
    });
};

// ---------------------------------------------------------------- dados das séries (cache)

const readCache = () => {
    try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
};

const cachedMetas = (now = Date.now()) => {
    const out = {};
    for (const [id, entry] of Object.entries(readCache())) {
        if (entry && now - entry.t < TTL_MS) out[id] = entry.m;
    }
    return out;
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

const fetchMeta = async (metaId, fetchImpl) => {
    const base = metaId.startsWith('kitsu:') ? KITSU : CINEMETA;
    for (const type of ['series', 'anime', 'movie']) {
        const json = await fetchJson(`${base}/meta/${type}/${encodeURIComponent(metaId)}.json`, fetchImpl);
        if (json && json.meta && json.meta.name) return { name: json.meta.name, poster: json.meta.poster || null, type: json.meta.type || type };
    }
    return null;
};

/** Busca (e guarda por 12 h) nome/capa das séries que ainda não estão no cache. */
const loadMetas = async (metaIds, fetchImpl = globalThis.fetch, now = Date.now()) => {
    const have = cachedMetas(now);
    const missing = metaIds.filter((id) => !have[id]).slice(0, 20);
    if (missing.length === 0) return have;
    const fetched = await Promise.all(missing.map((id) => fetchMeta(id, fetchImpl)));
    const cache = readCache();
    missing.forEach((id, index) => {
        if (fetched[index]) {
            have[id] = fetched[index];
            cache[id] = { t: now, m: fetched[index] };
        }
    });
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
    } catch (_) {
        // sem storage
    }
    return have;
};

module.exports = { buildNewEpisodes, loadMetas, cachedMetas, episodeOf, episodeLabel, newEpisodesCount, newEpisodesLabel };
