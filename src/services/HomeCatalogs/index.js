// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Listas do Início que não dependem do histórico de quem assiste:
//   - featured: o banner (populares do momento, filmes e séries intercalados, só com arte larga);
//   - popular: os populares seguintes (completam o "Recomendado pra você");
//   - movies / series: lançamentos do ano (catálogo "year" do Cinemeta, só o ano atual e o anterior);
//   - animes: animes em exibição (Kitsu "Top Airing").
// Busca direto nos catálogos (sem passar pelo core) e guarda por 6 h: na próxima abertura tudo
// aparece na hora, sem fileira surgindo no meio da navegação.

const { GENRES } = require('../../common/catalogLinks');
const { loadPt } = require('../PtBr');

const CINEMETA = 'https://v3-cinemeta.strem.io';
const KITSU = 'https://anime-kitsu.strem.fun';
// v2: os slides passaram a vir com nome, sinopse e logo em português
// v3: listas maiores (a tela só mostra o que dá para assistir em português)
const STORAGE_KEY = 'mystream.home.v3';
const TTL_MS = 6 * 60 * 60 * 1000;
const TIMEOUT_MS = 8000;
// Candidatos guardados; a tela filtra (services/Watchable) e mostra até ROW_SIZE / BANNER_SIZE
const MAX_ROW = 60;
const MAX_FEATURED = 14;
const ROW_SIZE = 20;
const BANNER_SIZE = 8;
const MIN_RECENT = 10;

const GENRE_LABELS = GENRES.reduce((labels, { value, label }) => ({ ...labels, [value]: label }), {
    Biography: 'Biografia', Music: 'Música', Musical: 'Musical', Sport: 'Esporte', 'Reality-TV': 'Reality',
    'Talk-Show': 'Talk show', 'Game-Show': 'Game show', News: 'Notícias',
});

const detailHref = (type, id) => `#/detail/${encodeURIComponent(type)}/${encodeURIComponent(id)}`;

/** Cartão de fileira (mesmo formato das recomendações). */
const toCard = (meta) => ({
    id: meta.id,
    type: meta.type,
    name: meta.name,
    poster: meta.poster,
    posterShape: 'poster',
    href: detailHref(meta.type, meta.id),
});

const yearOf = (meta) => {
    const match = /^(\d{4})/.exec(String(meta.releaseInfo || meta.year || ''));
    return match ? Number(match[1]) : null;
};

const valid = (meta) => meta && typeof meta.id === 'string' && typeof meta.name === 'string' && typeof meta.poster === 'string';

/**
 * Lançamentos: o catálogo "year" do Cinemeta mistura títulos antigos relançados; fica só o que
 * estreou no ano pedido ou no anterior, sem repetir.
 */
const pickRecent = (lists, year) => {
    const seen = new Set();
    const items = [];
    lists.forEach((list) => (list || []).forEach((meta) => {
        const released = valid(meta) ? yearOf(meta) : null;
        if (released === null || released < year - 1 || released > year || seen.has(meta.id)) return;
        seen.add(meta.id);
        items.push(toCard(meta));
    }));
    return items.slice(0, MAX_ROW);
};

/** Slide do banner: precisa de arte larga; a logo do título entra quando existe. */
const toSlide = (meta) => {
    const genres = (Array.isArray(meta.genres) ? meta.genres : Array.isArray(meta.genre) ? meta.genre : [])
        .map((genre) => GENRE_LABELS[genre])
        .filter(Boolean)
        .slice(0, 2);
    return {
        id: meta.id,
        type: meta.type,
        name: meta.name,
        background: meta.background,
        logo: typeof meta.logo === 'string' ? meta.logo : null,
        description: typeof meta.description === 'string' ? meta.description : '',
        year: yearOf(meta),
        genres,
        href: detailHref(meta.type, meta.id),
    };
};

const interleave = (a, b) => {
    const items = [];
    for (let index = 0; index < a.length || index < b.length; index += 1) {
        if (index < a.length) items.push(a[index]);
        if (index < b.length) items.push(b[index]);
    }
    return items;
};

/** Populares (filme, série, filme…) que não estão no banner. */
const pickPopular = (movies, series, featured) => {
    const skip = new Set((featured || []).map((slide) => slide.id));
    return interleave((movies || []).filter(valid), (series || []).filter(valid))
        .filter((meta) => !skip.has(meta.id))
        .slice(0, MAX_ROW)
        .map(toCard);
};

/** Banner: populares de filmes e séries, intercalados (filme, série, filme…). */
const pickFeatured = (movies, series) => {
    const usable = (list) => (list || []).filter((meta) => valid(meta) && typeof meta.background === 'string');
    const a = usable(movies);
    const b = usable(series);
    const slides = [];
    for (let index = 0; slides.length < MAX_FEATURED && (index < a.length || index < b.length); index += 1) {
        if (index < a.length) slides.push(toSlide(a[index]));
        if (index < b.length && slides.length < MAX_FEATURED) slides.push(toSlide(b[index]));
    }
    return slides;
};

const readCache = (storage, storageKey) => {
    try {
        const parsed = JSON.parse(storage.getItem(storageKey));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
};

const defaultStorage = () => {
    try {
        return globalThis.localStorage || null;
    } catch (_) {
        return null;
    }
};

/** O que já está guardado (mesmo vencido: é melhor mostrar algo e atualizar por trás). */
const cachedHome = (storage = defaultStorage(), storageKey = STORAGE_KEY) => {
    const cache = storage ? readCache(storage, storageKey) : {};
    const list = (key) => (Array.isArray(cache[key]) ? cache[key] : []);
    return { featured: list('featured'), popular: list('popular'), movies: list('movies'), series: list('series'), animes: list('animes'), fresh: typeof cache.t === 'number' && Date.now() - cache.t < TTL_MS };
};

const fetchMetas = async (url, fetchImpl) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetchImpl(url, { signal: controller.signal });
        const json = response.ok ? await response.json() : null;
        return json && Array.isArray(json.metas) ? json.metas : [];
    } catch (_) {
        return [];
    } finally {
        clearTimeout(timer);
    }
};

const MAX_RECOMMENDED = 60;

/**
 * "Recomendado pra você": o que se parece com o que você viu por último (as duas listas
 * "Porque você assistiu", intercaladas) e, completando, os populares. Sem repetir e sem o que
 * você já está vendo.
 */
const recommendedFor = (personal, popular, watching) => {
    const skip = new Set((watching || []).map((item) => item._id ?? item.id));
    const seen = new Set();
    const items = [];
    const add = (item) => {
        if (!item || skip.has(item.id) || seen.has(item.id) || items.length >= MAX_RECOMMENDED) return;
        seen.add(item.id);
        items.push(item);
    };
    const longest = Math.max(0, ...(personal || []).map((list) => list.length));
    for (let index = 0; index < longest; index += 1) {
        (personal || []).forEach((list) => add(list[index]));
    }
    (popular || []).forEach(add);
    return items;
};

/** Slides do banner com nome, sinopse e logo em português (o que faltar fica original). */
const translateSlides = (slides, fetchImpl) => Promise.all(slides.map(async (slide) => {
    const pt = await loadPt(slide.type, slide.id, { fetchImpl });
    if (!pt) return slide;
    return { ...slide, name: pt.name ?? slide.name, description: pt.description ?? slide.description, logo: pt.logo ?? slide.logo };
}));

let pending = null;

/**
 * Atualiza as listas (uma busca por vez). Listas que vierem vazias mantêm o que estava guardado.
 * @returns {Promise<{ featured, popular, movies, series, animes }>}
 */
const loadHome = ({ fetchImpl = globalThis.fetch, storage = defaultStorage(), year = new Date().getFullYear() } = {}) => {
    if (pending !== null) return pending;
    pending = (async () => {
        const get = (url) => fetchMetas(url, fetchImpl);
        const [topMovies, topSeries, movies, series, animes] = await Promise.all([
            get(`${CINEMETA}/catalog/movie/top.json`),
            get(`${CINEMETA}/catalog/series/top.json`),
            get(`${CINEMETA}/catalog/movie/year/genre=${year}.json`),
            get(`${CINEMETA}/catalog/series/year/genre=${year}.json`),
            get(`${KITSU}/catalog/anime/kitsu-anime-airing.json`),
        ]);
        let recentMovies = pickRecent([movies], year);
        let recentSeries = pickRecent([series], year);
        // começo de ano: o ano atual ainda tem pouca coisa, completa com o anterior
        if (recentMovies.length < MIN_RECENT || recentSeries.length < MIN_RECENT) {
            const [oldMovies, oldSeries] = await Promise.all([
                recentMovies.length < MIN_RECENT ? get(`${CINEMETA}/catalog/movie/year/genre=${year - 1}.json`) : [],
                recentSeries.length < MIN_RECENT ? get(`${CINEMETA}/catalog/series/year/genre=${year - 1}.json`) : [],
            ]);
            recentMovies = pickRecent([movies, oldMovies], year);
            recentSeries = pickRecent([series, oldSeries], year);
        }
        const previous = cachedHome(storage);
        const keep = (fresh, old) => (fresh.length > 0 ? fresh : old);
        const fresh = pickFeatured(topMovies, topSeries);
        const featured = keep(fresh.length > 0 ? await translateSlides(fresh, fetchImpl) : fresh, previous.featured);
        const home = {
            featured,
            popular: keep(pickPopular(topMovies, topSeries, featured), previous.popular),
            movies: keep(recentMovies, previous.movies),
            series: keep(recentSeries, previous.series),
            animes: keep(animes.filter(valid).slice(0, MAX_ROW).map(toCard), previous.animes),
        };
        try {
            if (storage) storage.setItem(STORAGE_KEY, JSON.stringify({ t: Date.now(), ...home }));
        } catch (_) {
            // sem espaço: segue sem guardar
        }
        return home;
    })().finally(() => {
        pending = null;
    });
    return pending;
};

module.exports = { CINEMETA, MAX_ROW, ROW_SIZE, BANNER_SIZE, fetchMetas, translateSlides, interleave, cachedHome, loadHome, recommendedFor, pickFeatured, pickPopular, pickRecent, toCard, toSlide };
