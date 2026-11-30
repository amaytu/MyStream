// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { buildNewEpisodes, episodeOf, episodeLabel } = require('../src/services/NewEpisodes');
const { rankRecommendations, recommendationsFor } = require('../src/services/Recommendations');

describe('Novos episódios', () => {
    const NOW = Date.parse('2026-11-30T12:00:00Z');

    test('rótulo do episódio (série e anime)', () => {
        expect(episodeLabel(episodeOf('tt1:2:5'))).toBe('T2 · E5');
        expect(episodeLabel(episodeOf('kitsu:9:12'))).toBe('E12');
        expect(episodeLabel(episodeOf('tt1'))).toBe('');
    });

    test('um cartão por série, no episódio mais novo, o mais recente primeiro', () => {
        const notifications = {
            items: {
                tt1: [
                    { metaId: 'tt1', videoId: 'tt1:2:4', videoReleased: '2026-11-20T00:00:00Z' },
                    { metaId: 'tt1', videoId: 'tt1:2:5', videoReleased: '2026-11-27T00:00:00Z' },
                ],
                tt2: [{ metaId: 'tt2', videoId: 'tt2:1:9', videoReleased: '2026-11-29T00:00:00Z' }],
                tt3: [{ metaId: 'tt3', videoId: 'tt3:1:1', videoReleased: '2026-12-25T00:00:00Z' }], // ainda não saiu
                tt4: [{ metaId: 'tt4', videoId: 'tt4:1:2', videoReleased: '2026-11-28T00:00:00Z' }], // sem dados ainda
            },
        };
        const metas = {
            tt1: { name: 'Série A', poster: 'https://p/a.jpg', type: 'series' },
            tt2: { name: 'Série B', poster: 'https://p/b.jpg', type: 'series' },
            tt3: { name: 'Série C', poster: null, type: 'series' },
        };
        const cards = buildNewEpisodes(notifications, metas, NOW);
        expect(cards.map((card) => card.name)).toEqual(['Série B · T1 · E9', 'Série A · T2 · E5']);
        expect(cards[1]).toEqual({
            id: 'tt1', type: 'series', name: 'Série A · T2 · E5', poster: 'https://p/a.jpg', posterShape: 'poster',
            href: '#/detail/series/tt1/tt1%3A2%3A5', newVideos: 2,
        });
        expect(buildNewEpisodes(null, metas, NOW)).toEqual([]);
    });
});

describe('Porque você assistiu', () => {
    test('quem aparece em mais gêneros sobe; tira o que já está vendo e sem capa', () => {
        const terror = [{ id: 'a', poster: 'x', type: 'movie', name: 'A' }, { id: 'b', poster: 'x', type: 'movie', name: 'B' }, { id: 'seed', poster: 'x', type: 'movie' }];
        const misterio = [{ id: 'c', poster: 'x', type: 'movie', name: 'C' }, { id: 'b', poster: 'x', type: 'movie', name: 'B' }, { id: 'd', poster: null, type: 'movie' }];
        const items = rankRecommendations([terror, misterio], ['seed']);
        expect(items.map((item) => item.id)).toEqual(['b', 'a', 'c']);
        expect(items[0].href).toBe('#/detail/movie/b');
    });

    test('usa os gêneros do título e os populares de cada um', async () => {
        const calls = [];
        const fetchImpl = jest.fn(async (url) => {
            calls.push(url);
            if (url.includes('/meta/movie/tt1.json')) return { ok: true, json: async () => ({ meta: { genres: ['Horror', 'Mystery'] } }) };
            const genre = decodeURIComponent(url.split('genre=')[1].replace('.json', ''));
            const metas = genre === 'Horror' ? [{ id: 'tt5', name: 'E', poster: 'x' }, { id: 'tt1', name: 'Seed', poster: 'x' }] : [{ id: 'tt6', name: 'F', poster: 'x' }, { id: 'tt5', name: 'E', poster: 'x' }];
            return { ok: true, json: async () => ({ metas }) };
        });
        const items = await recommendationsFor({ id: 'tt1', type: 'movie' }, { exclude: ['tt9'], fetchImpl });
        expect(items.map((item) => item.id)).toEqual(['tt5', 'tt6']);
        expect(calls).toHaveLength(3);
    });
});
