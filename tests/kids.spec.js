// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Perfil infantil: quem entra, a marca no perfil (e na nuvem) e as listas do Início.

const Profiles = require('../src/services/Profiles');
const { isChildFriendly, isKidsProfile, cachedKids, loadKids, resetForTests } = require('../src/services/Kids');
const { resetForTests: resetPt } = require('../src/services/PtBr');
const { loadKidsHome, cachedKidsHome, toSeries } = require('../src/services/HomeCatalogs/kids');

const memoryStorage = () => {
    const data = new Map();
    return {
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => data.set(key, String(value)),
        removeItem: (key) => data.delete(key),
    };
};
const json = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });

beforeEach(() => {
    global.localStorage = memoryStorage();
    resetForTests();
    resetPt();
});

afterEach(() => {
    delete global.localStorage;
});

describe('para criança ou não (gêneros reais do TMDB, conferidos em dez/2026)', () => {
    test.each([
        ['movie', 'Toy Story', ['Família', 'Comédia', 'Animação', 'Aventura']],
        ['movie', 'Esqueceram de Mim', ['Comédia', 'Família']],
        ['series', 'Peppa Pig', ['Animação', 'Kids']],
        ['series', 'Bob Esponja', ['Animação', 'Comédia', 'Família']],
        ['series', 'Gravity Falls', ['Animação', 'Action & Adventure', 'Mistério', 'Família', 'Sci-Fi & Fantasy']],
    ])('%s %s: mostra', (type, _, genres) => expect(isChildFriendly(type, genres)).toBe(true));

    test.each([
        ['movie', 'Festa da Salsicha', ['Aventura', 'Animação', 'Comédia', 'Fantasia']],
        ['movie', 'Túmulo dos Vagalumes', ['Animação', 'Drama', 'Guerra']],
        ['series', 'Rick e Morty', ['Animação', 'Comédia', 'Sci-Fi & Fantasy', 'Action & Adventure']],
        ['series', 'South Park', ['Comédia', 'Animação']],
        ['series', 'Frasier', ['Comédia', 'Família']], // comédia de adulto: "Família" sozinho não basta
        ['movie', 'família com terror', ['Família', 'Terror']],
        ['series', 'sem gênero', []],
        ['movie', 'sem resposta', undefined],
    ])('%s %s: esconde', (type, _, genres) => expect(isChildFriendly(type, genres)).toBe(false));
});

describe('conferência de um título', () => {
    test('pergunta uma vez e guarda; anime do Kitsu não passa', async () => {
        const fetchImpl = jest.fn(async () => json({ meta: { name: 'Bluey', genres: ['Animação', 'Kids'] } }));
        expect(cachedKids('series', 'tt7678620')).toBeUndefined();
        await expect(loadKids('series', 'tt7678620', { fetchImpl })).resolves.toBe(true);
        await loadKids('series', 'tt7678620', { fetchImpl });
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(cachedKids('series', 'tt7678620')).toBe(true);
        expect(cachedKids('anime', 'kitsu:1')).toBe(false);
    });

    test('serviço fora do ar: esconde agora, mas não guarda a resposta', async () => {
        await expect(loadKids('movie', 'tt1', { fetchImpl: async () => json(null, 503) })).resolves.toBe(false);
        expect(cachedKids('movie', 'tt1')).toBeUndefined();
        await expect(loadKids('movie', 'tt1', { fetchImpl: async () => json({ meta: { name: 'Klaus', genres: ['Família'] } }) })).resolves.toBe(true);
    });
});

describe('marca no perfil', () => {
    test('criar, ligar e desligar; vale só para o perfil em uso', () => {
        const storage = memoryStorage();
        const id = Profiles.createProfile('bia', storage, { kids: true });
        expect(Profiles.listProfiles(storage).list.find((p) => p.id === id).kids).toBe(true);
        expect(isKidsProfile(storage)).toBe(false); // o em uso ainda é o Principal
        Profiles.requestSwitch(id, storage);
        Profiles.applyPendingSwitch(storage);
        expect(isKidsProfile(storage)).toBe(true);

        expect(Profiles.updateProfile(id, { name: 'Bia', kids: true }, storage)).toBe(false); // nada mudou
        expect(Profiles.updateProfile(id, { kids: false }, storage)).toBe(true);
        expect(isKidsProfile(storage)).toBe(false);
        expect('kids' in Profiles.listProfiles(storage).list.find((p) => p.id === id)).toBe(false);
        // mudar só o nome não mexe na marca
        Profiles.updateProfile(id, { kids: true }, storage);
        Profiles.updateProfile(id, { name: 'Beatriz' }, storage);
        expect(isKidsProfile(storage)).toBe(true);
    });
});

describe('Início infantil', () => {
    const show = { id: 'tmdb:82728', imdb_id: 'tt7678620', name: 'Bluey', genres: ['Animação', 'Kids'], poster: 'https://image.tmdb.org/t/p/w500/p.jpg', background: 'https://image.tmdb.org/t/p/original/b.jpg', releaseInfo: '2018-' };

    test('série do TMDB ganha o id do IMDb e a arte menor', () => {
        expect(toSeries(show)).toMatchObject({ id: 'tt7678620', type: 'series', background: 'https://image.tmdb.org/t/p/w1280/b.jpg', genres: ['Animation'] });
        expect(toSeries({ ...show, imdb_id: undefined })).toBeNull();
        expect(toSeries({ ...show, genres: ['Kids', 'Crime'] })).toBeNull();
    });

    test('filmes do Cinemeta sem repetir, séries já conferidas, e guarda à parte do Início normal', async () => {
        const storage = memoryStorage();
        const movie = (id) => ({ id, type: 'movie', name: id, poster: `https://p/${id}.jpg`, background: `https://b/${id}.jpg` });
        const fetchImpl = async (url) => {
            if (url.includes('/movie/top/genre=Family')) return json({ metas: [movie('tt1'), movie('tt2')] });
            if (url.includes('/movie/top/genre=Animation')) return json({ metas: [movie('tt2'), movie('tt3')] });
            if (url.endsWith('/series/tmdb.top/genre=Kids.json')) return json({ metas: [{ id: show.id }, { id: 'tmdb:9' }] });
            if (url.includes('/meta/series/tmdb%3A82728')) return json({ meta: show });
            return json(null, 404);
        };
        const home = await loadKidsHome({ fetchImpl, storage });
        expect(home.movies.map(({ id }) => id)).toEqual(['tt1', 'tt2', 'tt3']);
        expect(home.series.map(({ id }) => id)).toEqual(['tt7678620']);
        expect(home.featured.map(({ id }) => id)).toContain('tt7678620');
        expect(home.animes).toEqual([]);
        expect(cachedKids('series', 'tt7678620')).toBe(true);
        expect(cachedKidsHome(storage)).toMatchObject({ fresh: true, series: [{ id: 'tt7678620' }] });
        expect(storage.getItem('mystream.home.v3')).toBeNull();
        // sem internet: mantém o que estava guardado
        const offline = await loadKidsHome({ fetchImpl: async () => json(null, 503), storage });
        expect(offline.series.map(({ id }) => id)).toEqual(['tt7678620']);
    });
});
