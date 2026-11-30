// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Pôsteres da tela de login: os mais populares do Cinemeta (filmes e séries), guardados por uma
// semana para a tela abrir na hora. Sem internet e sem cache, a tela usa blocos de cor.

const SOURCES = [
    'https://v3-cinemeta.strem.io/catalog/movie/top.json',
    'https://v3-cinemeta.strem.io/catalog/series/top.json',
];
const CACHE_KEY = 'mystream.loginPosters';
const CACHE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX = 60;

/** Intercala filmes e séries (a parede não fica com um bloco só de cada). */
const interleave = (lists) => {
    const out = [];
    const longest = Math.max(0, ...lists.map((list) => list.length));
    for (let index = 0; index < longest; index++) {
        for (const list of lists) if (list[index]) out.push(list[index]);
    }
    return out;
};

const toPosters = (metas) => (Array.isArray(metas) ? metas : [])
    .filter((meta) => meta && typeof meta.poster === 'string' && /^https:\/\//.test(meta.poster))
    .map((meta) => ({ id: meta.id, name: meta.name || '', poster: meta.poster }));

const readCache = (storage, now) => {
    try {
        const cached = JSON.parse(storage.getItem(CACHE_KEY));
        if (cached && Array.isArray(cached.items) && cached.items.length > 0) return { ...cached, fresh: now - cached.at < CACHE_MS };
    } catch (_) {
        // sem cache
    }
    return null;
};

/** Cache imediato (pode estar velho) — a tela já abre com pôsteres. */
const cachedPosters = (storage = globalThis.localStorage, now = Date.now()) => {
    const cached = storage ? readCache(storage, now) : null;
    return cached ? cached.items : [];
};

/** Busca no Cinemeta (se o cache estiver velho). Nunca lança: devolve o que tiver. */
const loadPosters = async ({ fetchImpl = globalThis.fetch, storage = globalThis.localStorage, now = Date.now() } = {}) => {
    const cached = storage ? readCache(storage, now) : null;
    if (cached && cached.fresh) return cached.items;
    try {
        const lists = await Promise.all(SOURCES.map(async (url) => {
            const response = await fetchImpl(url);
            if (!response.ok) return [];
            return toPosters((await response.json()).metas);
        }));
        const items = interleave(lists).slice(0, MAX);
        if (items.length > 0 && storage) storage.setItem(CACHE_KEY, JSON.stringify({ at: now, items }));
        return items.length > 0 ? items : (cached ? cached.items : []);
    } catch (_) {
        return cached ? cached.items : [];
    }
};

/**
 * Distribui os pôsteres em colunas (cada coluna começa num ponto diferente da lista, para as
 * colunas vizinhas não mostrarem a mesma sequência). Com poucos pôsteres, repete.
 */
const columns = (items, count, perColumn) => {
    if (!Array.isArray(items) || items.length === 0) return [];
    return Array.from({ length: count }, (_, column) => Array.from({ length: perColumn }, (__, row) => (
        items[(column * 7 + row * count + column) % items.length]
    )));
};

module.exports = { loadPosters, cachedPosters, columns, interleave, toPosters, CACHE_KEY };
