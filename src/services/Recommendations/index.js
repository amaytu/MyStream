// Copyright (C) 2026 MyStream contributors — GPL-2.0

// "Porque você assistiu X": títulos parecidos com o que você viu por último, sem precisar de
// chave de API. Usa o Cinemeta (o mesmo catálogo do app):
//   1. gêneros do título visto (ex.: Terror, Mistério);
//   2. os populares de cada um desses gêneros (até 3);
//   3. quem aparece em MAIS de uma lista sobe (é parecido em mais de um aspecto); depois vale a
//      posição na lista (popularidade). Fica de fora o que você já está vendo.
// Resultado guardado por 24 h por título.

const CINEMETA = 'https://v3-cinemeta.strem.io';
const STORAGE_KEY = 'mystream.recommendations';
const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_GENRES = 3;
const MAX_ITEMS = 15;
const TIMEOUT_MS = 6000;

/**
 * @param {Array<Array<{ id, name, poster, type }>>} lists populares de cada gênero (em ordem)
 * @param {Set<string>|string[]} exclude ids que não podem aparecer
 */
const rankRecommendations = (lists, exclude) => {
    const skip = exclude instanceof Set ? exclude : new Set(exclude || []);
    const scores = new Map();
    lists.forEach((list) => (list || []).forEach((meta, index) => {
        if (!meta || typeof meta.id !== 'string' || !meta.poster || skip.has(meta.id)) return;
        const entry = scores.get(meta.id) || { meta, hits: 0, best: Infinity };
        entry.hits += 1;
        entry.best = Math.min(entry.best, index);
        scores.set(meta.id, entry);
    }));
    return [...scores.values()]
        .sort((a, b) => b.hits - a.hits || a.best - b.best)
        .slice(0, MAX_ITEMS)
        .map(({ meta }) => ({
            id: meta.id,
            type: meta.type,
            name: meta.name,
            poster: meta.poster,
            posterShape: 'poster',
            href: `#/detail/${encodeURIComponent(meta.type)}/${encodeURIComponent(meta.id)}`,
        }));
};

const readCache = () => {
    try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
};

const cachedRecommendations = (id, now = Date.now()) => {
    const entry = readCache()[id];
    return entry && now - entry.t < TTL_MS && Array.isArray(entry.items) ? entry.items : null;
};

const save = (id, items, now = Date.now()) => {
    try {
        const all = readCache();
        all[id] = { t: now, items };
        const keys = Object.keys(all).sort((a, b) => all[b].t - all[a].t);
        keys.slice(10).forEach((old) => delete all[old]);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch (_) {
        // sem storage
    }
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

const pending = new Map();

/**
 * @param {{ id: string, type: 'movie'|'series' }} seed título visto
 * @param {{ exclude?: string[], fetchImpl?: Function }} options
 * @returns {Promise<object[]>} cartões (vazio se não deu para calcular)
 */
const recommendationsFor = (seed, { exclude = [], fetchImpl = globalThis.fetch } = {}) => {
    if (pending.has(seed.id)) return pending.get(seed.id);
    const promise = (async () => {
        const json = await fetchJson(`${CINEMETA}/meta/${seed.type}/${encodeURIComponent(seed.id)}.json`, fetchImpl);
        const meta = json && json.meta;
        const genres = (meta && (meta.genres || meta.genre) || []).filter((genre) => typeof genre === 'string').slice(0, MAX_GENRES);
        if (genres.length === 0) return [];
        const lists = await Promise.all(genres.map(async (genre) => {
            const catalog = await fetchJson(`${CINEMETA}/catalog/${seed.type}/top/genre=${encodeURIComponent(genre)}.json`, fetchImpl);
            return catalog && Array.isArray(catalog.metas) ? catalog.metas.map((item) => ({ ...item, type: item.type || seed.type })) : [];
        }));
        const items = rankRecommendations(lists, new Set([seed.id, ...exclude]));
        if (items.length > 0) save(seed.id, items);
        return items;
    })().finally(() => pending.delete(seed.id));
    pending.set(seed.id, promise);
    return promise;
};

module.exports = { rankRecommendations, recommendationsFor, cachedRecommendations };
