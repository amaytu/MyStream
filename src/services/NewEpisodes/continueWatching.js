// Copyright (C) 2026 MyStream contributors — GPL-2.0

// "Novo episódio" também nas séries que estão só no Continuar assistindo.
//
// O core só procura episódio novo de série salva em "Assistir mais tarde": a que você viu sem
// salvar fica na biblioteca como "temp"/"removed" e ele nunca olha para ela. Aqui a página faz a
// mesma conta do core para essas séries: pergunta ao catálogo "last-videos" (Cinemeta para tt…,
// Kitsu para animes; um pedido para todas) os últimos episódios de cada uma e conta os lançados
// depois da última vez que você assistiu. A resposta fica guardada por 6 h, como no core.
// O resultado tem o formato das notificações do core, então o selo do cartão é o mesmo.

const { readLocalLibrary } = require('../GoogleSync/snapshot');

const SOURCES = [
    { prefix: 'tt', url: 'https://v3-cinemeta.strem.io/catalog/series/last-videos' },
    { prefix: 'kitsu:', url: 'https://anime-kitsu.strem.fun/catalog/series/kitsu-anime-last-videos' },
];
const CACHE_KEY = 'mystream.newEpisodes.lastVideos';
const TTL_MS = 6 * 60 * 60 * 1000;
// limite do catálogo por pedido
const MAX_IDS = 100;
const TIMEOUT_MS = 6000;

const lastWatchedOf = (entry) => {
    const value = entry && entry.state ? Date.parse(entry.state.lastWatched) : NaN;
    return Number.isFinite(value) && value > 0 ? value : null;
};

/**
 * Séries do Continuar assistindo que o core não acompanha: vistas sem salvar (temp/removed),
 * com data da última vez assistida. Mesmas exceções do core: filme, "other", vídeo único
 * (defaultVideoId) e avisos desligados (noNotif).
 * @param {Array<{ _id, type, state }>} items cartões do Continuar assistindo
 * @param {Object<string, object>} library biblioteca do core (localStorage), por id
 * @returns {Array<{ id: string, lastWatched: number, videoId: string|null }>}
 */
const uncoveredSeries = (items, library) => (Array.isArray(items) ? items : [])
    .filter((item) => item && typeof item._id === 'string')
    .map((item) => ({ item, entry: library ? library[item._id] : null }))
    .filter(({ item, entry }) => entry && (entry.removed === true || entry.temp === true) &&
        ![item.type, entry.type].some((type) => type === 'movie' || type === 'other') &&
        !(entry.behaviorHints && entry.behaviorHints.defaultVideoId) &&
        !(entry.state && entry.state.noNotif) &&
        lastWatchedOf(entry) !== null)
    .map(({ item, entry }) => {
        const state = item.state || {};
        const videoId = state.videoId || state.video_id || (entry.state && entry.state.video_id) || null;
        return { id: item._id, lastWatched: lastWatchedOf(entry), videoId };
    });

/**
 * Avisos no formato do core ({ metaId: [{ metaId, videoId, videoReleased }] }): episódios
 * lançados depois da última vez assistida e até agora. O episódio em que você está não conta.
 * @param {Array<{ id, lastWatched, videoId }>} series
 * @param {Object<string, Array<{ id, released }>>} lastVideos últimos episódios de cada série
 */
const continueWatchingNotifications = (series, lastVideos, now = Date.now()) => {
    const out = {};
    for (const { id, lastWatched, videoId } of series) {
        const videos = (lastVideos && Array.isArray(lastVideos[id]) ? lastVideos[id] : [])
            .filter((video) => video.id !== videoId)
            .filter((video) => {
                const released = Date.parse(video.released);
                return released > lastWatched && released <= now;
            })
            .map((video) => ({ metaId: id, videoId: video.id, videoReleased: video.released }));
        if (videos.length > 0) out[id] = videos;
    }
    return out;
};

/** Junta os avisos da página aos do core (os do core valem para a mesma série). */
const mergeNotifications = (core, extra) => {
    if (!extra || Object.keys(extra).length === 0) return core;
    const items = core && core.items && typeof core.items === 'object' ? core.items : {};
    return { ...(core || {}), items: { ...extra, ...items } };
};

// ---------------------------------------------------------------- catálogo (com cache de 6 h)

const readCache = (storage) => {
    try {
        const parsed = JSON.parse(storage.getItem(CACHE_KEY));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
};

const writeCache = (storage, cache, now) => {
    const kept = {};
    for (const [id, entry] of Object.entries(cache)) {
        if (entry && now - entry.t < TTL_MS) kept[id] = entry;
    }
    try {
        storage.setItem(CACHE_KEY, JSON.stringify(kept));
    } catch (_) {
        // sem storage: pergunta de novo na próxima vez
    }
};

const fetchJson = async (url, fetchImpl) => {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => controller && controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetchImpl(url, controller ? { signal: controller.signal } : undefined);
        return response && response.ok ? await response.json() : null;
    } catch (_) {
        return null;
    } finally {
        clearTimeout(timer);
    }
};

const videosOf = (meta) => (meta && Array.isArray(meta.videos) ? meta.videos : [])
    .filter((video) => video && typeof video.id === 'string' && typeof video.released === 'string')
    .map((video) => ({ id: video.id, released: video.released }));

/**
 * Últimos episódios de cada série (até 20 por série, como o catálogo devolve). Um pedido por
 * catálogo para todas as que não estão no cache; sem resposta, a série fica sem aviso e é
 * perguntada de novo na próxima vez.
 * @returns {Promise<Object<string, Array<{ id, released }>>>}
 */
const fetchLastVideos = async (ids, { fetchImpl = globalThis.fetch, storage = globalThis.localStorage, now = Date.now() } = {}) => {
    const cache = storage ? readCache(storage) : {};
    const out = {};
    const missing = [];
    for (const id of ids) {
        const entry = cache[id];
        if (entry && now - entry.t < TTL_MS && Array.isArray(entry.v)) out[id] = entry.v;
        else missing.push(id);
    }
    if (missing.length === 0 || typeof fetchImpl !== 'function') return out;
    await Promise.all(SOURCES.map(async (source) => {
        const group = missing.filter((id) => id.startsWith(source.prefix)).slice(0, MAX_IDS);
        if (group.length === 0) return;
        const extra = group.map((id) => encodeURIComponent(id).replace(/%3A/gi, ':')).join(',');
        const json = await fetchJson(`${source.url}/lastVideosIds=${extra}.json`, fetchImpl);
        if (json === null) return;
        const metas = Array.isArray(json.metasDetailed) ? json.metasDetailed : Array.isArray(json.metas) ? json.metas : [];
        const byId = new Map(metas.filter((meta) => meta && typeof meta.id === 'string').map((meta) => [meta.id, meta]));
        for (const id of group) {
            out[id] = videosOf(byId.get(id));
            cache[id] = { t: now, v: out[id] };
        }
    }));
    if (storage) writeCache(storage, cache, now);
    return out;
};

/**
 * Avisos das séries do Continuar assistindo que o core não acompanha.
 * @returns {Promise<Object<string, Array<{ metaId, videoId, videoReleased }>>>}
 */
const loadContinueWatchingNotifications = async (items, { fetchImpl, storage = globalThis.localStorage, now = Date.now() } = {}) => {
    const library = storage ? readLocalLibrary(storage) : {};
    const series = uncoveredSeries(items, library);
    if (series.length === 0) return {};
    const lastVideos = await fetchLastVideos(series.map(({ id }) => id), { fetchImpl, storage, now });
    return continueWatchingNotifications(series, lastVideos, now);
};

module.exports = {
    uncoveredSeries,
    continueWatchingNotifications,
    mergeNotifications,
    fetchLastVideos,
    loadContinueWatchingNotifications,
};
