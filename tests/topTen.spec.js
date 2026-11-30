// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { seedersOf, scoreStreams, latestEpisodeId, rank, supportsTopTen } = require('../src/services/TopTen/score');
const { computeTopTen, streamAddons } = require('../src/services/TopTen');
const { topTenTitle } = require('../src/routes/Discover/TopTen/title');

const CINEMETA = encodeURIComponent('https://v3-cinemeta.strem.io/manifest.json');
const KITSU = encodeURIComponent('https://anime-kitsu.strem.fun/manifest.json');

describe('Top 10: pontuação', () => {
    test('lê seeds dos formatos comuns', () => {
        expect(seedersOf({ title: 'Filme 1080p\n👤 152 💾 2 GB' })).toBe(152);
        expect(seedersOf({ description: 'Seeders: 40' })).toBe(40);
        expect(seedersOf({ title: 'sem info' })).toBe(0);
    });

    test('soma as 5 maiores fontes distintas (sem contar o mesmo torrent duas vezes)', () => {
        const streams = [
            { infoHash: 'A', title: '👤 100' }, { infoHash: 'a', title: '👤 90' }, // mesmo torrent em 2 add-ons
            { infoHash: 'B', title: '👤 50' }, { infoHash: 'C', title: '👤 10' },
            { infoHash: 'D', title: '👤 5' }, { infoHash: 'E', title: '👤 4' }, { infoHash: 'F', title: '👤 3' },
            { url: 'https://debrid/x', title: '👤 9999' }, // HTTP não conta
        ];
        expect(scoreStreams(streams)).toBe(100 + 50 + 10 + 5 + 4);
    });

    test('último episódio lançado (sem especiais e sem os que ainda não saíram)', () => {
        const now = Date.parse('2026-11-30T00:00:00Z');
        const meta = {
            videos: [
                { id: 'tt1:1:1', season: 1, episode: 1, released: '2026-01-01T00:00:00Z' },
                { id: 'tt1:2:3', season: 2, episode: 3, released: '2026-11-20T00:00:00Z' },
                { id: 'tt1:2:4', season: 2, episode: 4, released: '2026-12-10T00:00:00Z' },
                { id: 'tt1:0:1', season: 0, episode: 1, released: '2026-11-29T00:00:00Z' },
            ],
        };
        expect(latestEpisodeId(meta, now)).toBe('tt1:2:3');
        expect(latestEpisodeId({ videos: [{ id: 'kitsu:9:12', episode: 12 }, { id: 'kitsu:9:3', episode: 3 }] }, now)).toBe('kitsu:9:12');
        expect(latestEpisodeId(null, now)).toBeNull();
    });

    test('ranking: mais seeds primeiro, empate segue o catálogo, mínimo de 5', () => {
        const scored = [{ id: 'a', score: 10 }, { id: 'b', score: 50 }, { id: 'c', score: 10 }, { id: 'd', score: 0 }, { id: 'e', score: 7 }, { id: 'f', score: 1 }];
        expect(rank(scored)).toEqual(['b', 'a', 'c', 'e', 'f']);
        expect(rank(scored.slice(0, 3))).toEqual([]);
        const many = Array.from({ length: 15 }, (_, index) => ({ id: `t${index}`, score: index + 1 }));
        expect(rank(many)).toHaveLength(10);
        expect(rank(many)[0]).toBe('t14');
    });

    test('quais catálogos ganham Top 10', () => {
        expect(supportsTopTen(CINEMETA, 'movie', 'top')).toBe(true);
        expect(supportsTopTen(CINEMETA, 'series', 'top')).toBe(true);
        expect(supportsTopTen(CINEMETA, 'movie', 'year')).toBe(true);
        expect(supportsTopTen(KITSU, 'anime', 'kitsu-anime-popular')).toBe(true);
        expect(supportsTopTen(CINEMETA, 'movie', 'imdbRating')).toBe(false);
        expect(supportsTopTen(encodeURIComponent('https://outro/manifest.json'), 'movie', 'top')).toBe(false);
    });

    test('títulos da fileira', () => {
        expect(topTenTitle({ type: 'movie', catalogId: 'top', genre: null })).toBe('Filmes mais assistidos agora');
        expect(topTenTitle({ type: 'series', catalogId: 'top', genre: null })).toBe('Séries mais assistidas agora');
        expect(topTenTitle({ type: 'movie', catalogId: 'top', genre: 'Horror' })).toBe('Terror: os filmes mais assistidos agora');
        expect(topTenTitle({ type: 'movie', catalogId: 'year', genre: '2026' })).toBe('Lançamentos mais assistidos agora');
    });
});

describe('Top 10: cálculo com os add-ons', () => {
    const torrentio = { transportUrl: 'https://torrentio/manifest.json', manifest: { id: 'torrentio', resources: ['stream'], types: ['movie', 'series', 'anime'], idPrefixes: ['tt', 'kitsu'] } };
    const pc = { transportUrl: 'http://127.0.0.1:11471/manifest.json', manifest: { id: 'community.mystream.boost', resources: ['stream'], types: ['movie'], idPrefixes: ['tt'] } };
    const subs = { transportUrl: 'https://subs/manifest.json', manifest: { id: 'subs', resources: ['subtitles'], types: ['movie'] } };

    test('usa só add-ons de streams e ignora o PC Boost', () => {
        expect(streamAddons([torrentio, pc, subs], 'movie', 'tt1').map((a) => a.manifest.id)).toEqual(['torrentio']);
    });

    test('filmes: pontua pelas fontes do filme; séries: pelo último episódio', async () => {
        const seeds = { tt1: 5, tt2: 900, tt3: 40, tt4: 300, tt5: 12, tt6: 0, 'tt7:3:8': 700 };
        const calls = [];
        const fetchImpl = jest.fn(async (url) => {
            calls.push(url);
            if (url.includes('/meta/series/tt7.json')) {
                return { ok: true, json: async () => ({ meta: { videos: [{ id: 'tt7:3:8', season: 3, episode: 8, released: '2020-01-01T00:00:00Z' }] } }) };
            }
            const id = decodeURIComponent(url.split('/stream/')[1].split('/')[1].replace('.json', ''));
            return { ok: true, json: async () => ({ streams: seeds[id] ? [{ infoHash: id, title: `👤 ${seeds[id]}` }] : [] }) };
        });
        const items = ['tt1', 'tt2', 'tt3', 'tt4', 'tt5', 'tt6'].map((id) => ({ id, type: 'movie' })).concat([{ id: 'tt7', type: 'series' }]);
        const ids = await computeTopTen({ key: 'teste', items, addons: [torrentio], metaBase: 'https://cinemeta', fetchImpl });
        expect(ids).toEqual(['tt2', 'tt7', 'tt4', 'tt3', 'tt5', 'tt1']);
        expect(calls.some((url) => url.includes('/stream/series/tt7%3A3%3A8.json'))).toBe(true);
    });
});
