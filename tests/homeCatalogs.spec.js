// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { loadHome, pickFeatured, pickPopular, pickRecent, recommendedFor } = require('../src/services/HomeCatalogs');

const meta = (id, extra = {}) => ({ id, type: 'movie', name: `Título ${id}`, poster: `https://p/${id}.jpg`, ...extra });

describe('Início: banner e fileiras', () => {
    test('lançamentos: só o ano atual e o anterior, sem repetir', () => {
        const list = [
            meta('a', { releaseInfo: '1993' }), // relançamento antigo no catálogo do ano
            meta('b', { releaseInfo: '2026' }),
            meta('c', { releaseInfo: '2025–' }),
            meta('b', { releaseInfo: '2026' }),
            meta('d', { poster: undefined, releaseInfo: '2026' }), // sem capa
        ];
        expect(pickRecent([list], 2026).map((card) => card.id)).toEqual(['b', 'c']);
        expect(pickRecent([list], 2026)[0].href).toBe('#/detail/movie/b');
    });

    test('banner: filme e série intercalados, só com arte larga, gêneros em PT-BR', () => {
        const movies = [meta('m1', { background: 'https://b/m1', genres: ['Action', 'Comedy', 'Drama'], releaseInfo: '2026' }), meta('m2')];
        const series = [meta('s1', { type: 'series', background: 'https://b/s1', logo: 'https://l/s1' })];
        const slides = pickFeatured(movies, series);
        expect(slides.map((slide) => slide.id)).toEqual(['m1', 's1']);
        expect(slides[0].genres).toEqual(['Ação', 'Comédia']);
        expect(slides[0].year).toBe(2026);
        expect(slides[0].logo).toBeNull();
        expect(slides[1].logo).toBe('https://l/s1');
    });

    test('populares: intercalados e sem o que já está no banner', () => {
        const popular = pickPopular([meta('m1'), meta('m2')], [meta('s1', { type: 'series' })], [{ id: 'm1' }]);
        expect(popular.map((card) => card.id)).toEqual(['s1', 'm2']);
    });

    test('recomendado: parecidos primeiro (intercalados), depois populares, sem o que você está vendo', () => {
        const personal = [[meta('a'), meta('b')], [meta('c'), meta('a')]];
        const popular = [meta('d'), meta('w'), meta('b')];
        const items = recommendedFor(personal, popular, [{ _id: 'w' }]);
        expect(items.map((item) => item.id)).toEqual(['a', 'c', 'b', 'd']);
    });

    test('busca falhando mantém o que estava guardado', async () => {
        const store = {};
        const storage = { getItem: (key) => store[key] ?? null, setItem: (key, value) => { store[key] = value; } };
        store['mystream.home.v2'] = JSON.stringify({ t: 0, featured: [], popular: [], movies: [meta('old')], series: [], animes: [] });
        const fetchImpl = async () => ({ ok: false });
        const home = await loadHome({ fetchImpl, storage, year: 2026 });
        expect(home.movies.map((card) => card.id)).toEqual(['old']);
    });
});
