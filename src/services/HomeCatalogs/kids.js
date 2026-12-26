// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Início do perfil infantil:
//   - filmes: os populares de Família e Animação do Cinemeta (a tela confere um a um: services/Kids);
//   - séries: o catálogo "Kids" do TMDB. O do Cinemeta não tem esse gênero, e os populares de
//     Animação dele são quase todos anime e desenho de adulto. Esse catálogo não traz o id do
//     IMDb, que é o que os addons de vídeo entendem: ele vem da ficha de cada série.

const { fetchMetas, cachedHome, pickFeatured, pickPopular, translateSlides, interleave, toCard, CINEMETA, MAX_ROW } = require('./index');
const { BASE, fetchJson } = require('../PtBr');
const { isChildFriendly, rememberKids } = require('../Kids');

const STORAGE_KEY = 'mystream.home.kids';
const SERIES_PAGES = ['genre=Kids', 'genre=Kids&skip=20'];
const CONCURRENCY = 8; // 40 fichas pequenas: ~4 s na primeira abertura

// nomes que o banner sabe traduzir (GENRE_LABELS)
const GENRES = { Animação: 'Animation', Família: 'Family', Comédia: 'Comedy', Mistério: 'Mystery' };
// a arte "original" do TMDB chega a vários MB
const sized = (url, size) => (typeof url === 'string' ? url.replace('/t/p/original/', `/t/p/${size}/`) : undefined);

/** Ficha do TMDB → item com o id do IMDb (null se não tiver, ou se não for para criança). */
const toSeries = (meta) => {
    if (!meta || typeof meta.imdb_id !== 'string' || !/^tt\d+$/.test(meta.imdb_id) || typeof meta.name !== 'string') return null;
    if (!isChildFriendly('series', meta.genres)) return null;
    return {
        id: meta.imdb_id,
        type: 'series',
        name: meta.name,
        description: meta.description,
        releaseInfo: meta.releaseInfo,
        poster: sized(meta.poster, 'w500'),
        background: sized(meta.background, 'w1280'),
        logo: sized(meta.logo, 'w500'),
        genres: meta.genres.map((genre) => GENRES[genre]).filter(Boolean),
    };
};

const loadSeries = async (fetchImpl) => {
    const pages = await Promise.all(SERIES_PAGES.map((page) => fetchMetas(`${BASE}/catalog/series/tmdb.top/${page}.json`, fetchImpl)));
    const items = pages.flat().filter((item) => item && /^tmdb:\d+$/.test(item.id));
    const found = new Array(items.length).fill(null);
    let cursor = 0;
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
        while (cursor < items.length) {
            const index = cursor++;
            const { json } = await fetchJson(`${BASE}/meta/series/${encodeURIComponent(items[index].id)}.json`, fetchImpl);
            found[index] = toSeries(json && json.meta);
        }
    }));
    const series = found.filter(Boolean);
    series.forEach(({ id }) => rememberKids('series', id, true));
    return series;
};

let pending = null;

const cachedKidsHome = (storage) => cachedHome(storage, STORAGE_KEY);

/** Mesmo formato de loadHome (sem animes). O que vier vazio mantém o que estava guardado. */
const loadKidsHome = ({ fetchImpl = globalThis.fetch, storage } = {}) => {
    if (pending !== null) return pending;
    pending = (async () => {
        const [family, animation, series] = await Promise.all([
            fetchMetas(`${CINEMETA}/catalog/movie/top/genre=Family.json`, fetchImpl),
            fetchMetas(`${CINEMETA}/catalog/movie/top/genre=Animation.json`, fetchImpl),
            loadSeries(fetchImpl),
        ]);
        const seen = new Set();
        const movies = interleave(family, animation).filter((meta) => {
            if (!meta || typeof meta.poster !== 'string' || seen.has(meta.id)) return false;
            seen.add(meta.id);
            return true;
        });
        const previous = cachedKidsHome(storage);
        const keep = (fresh, old) => (fresh.length > 0 ? fresh : old);
        const slides = pickFeatured(movies, series);
        const featured = keep(slides.length > 0 ? await translateSlides(slides, fetchImpl) : slides, previous.featured);
        const home = {
            featured,
            popular: keep(pickPopular(movies, series, featured), previous.popular),
            movies: keep(movies.slice(0, MAX_ROW).map(toCard), previous.movies),
            series: keep(series.slice(0, MAX_ROW).map(toCard), previous.series),
            animes: [],
        };
        try {
            const target = storage ?? globalThis.localStorage;
            if (target) target.setItem(STORAGE_KEY, JSON.stringify({ t: Date.now(), ...home }));
        } catch (_) {
            // sem espaço: segue sem guardar
        }
        return home;
    })().finally(() => {
        pending = null;
    });
    return pending;
};

module.exports = { loadKidsHome, cachedKidsHome, toSeries };
