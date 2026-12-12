// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { newEpisodesCount, newEpisodesLabel } = require('../src/services/NewEpisodes');

const NOW = Date.parse('2026-12-12T12:00:00Z');
const notifications = {
    items: {
        tt8398600: [
            { metaId: 'tt8398600', videoId: 'tt8398600:3:7', videoReleased: '2026-12-10T00:00:00Z' },
            { metaId: 'tt8398600', videoId: 'tt8398600:3:8', videoReleased: '2026-12-11T00:00:00Z' },
        ],
        tt2467372: [
            { metaId: 'tt2467372', videoId: 'tt2467372:8:9', videoReleased: '2026-12-12T08:00:00Z' },
            // ainda não saiu: não acende o selo
            { metaId: 'tt2467372', videoId: 'tt2467372:8:10', videoReleased: '2026-12-19T08:00:00Z' },
        ],
        tt0903747: [
            { metaId: 'tt0903747', videoId: 'tt0903747:6:1', videoReleased: '2026-12-30T00:00:00Z' },
        ],
    },
};

describe('Selo "Novo episódio"', () => {
    it('conta só os episódios já lançados da série', () => {
        expect(newEpisodesCount(notifications, 'tt8398600', NOW)).toBe(2);
        expect(newEpisodesCount(notifications, 'tt2467372', NOW)).toBe(1);
        expect(newEpisodesCount(notifications, 'tt0903747', NOW)).toBe(0);
    });

    it('série sem aviso, sem id ou sem avisos carregados: sem selo', () => {
        expect(newEpisodesCount(notifications, 'tt0000001', NOW)).toBe(0);
        expect(newEpisodesCount(notifications, undefined, NOW)).toBe(0);
        expect(newEpisodesCount(undefined, 'tt8398600', NOW)).toBe(0);
        expect(newEpisodesCount({ items: null }, 'tt8398600', NOW)).toBe(0);
        expect(newEpisodesCount({ items: { tt8398600: {} } }, 'tt8398600', NOW)).toBe(0);
        expect(newEpisodesCount(notifications, 'constructor', NOW)).toBe(0);
    });

    it('aviso sem data conta (o core só guarda o que já saiu)', () => {
        const semData = { items: { tt1: [{ metaId: 'tt1', videoId: 'tt1:1:2', videoReleased: null }] } };
        expect(newEpisodesCount(semData, 'tt1', NOW)).toBe(1);
    });

    it('texto no singular e no plural', () => {
        expect(newEpisodesLabel(1)).toBe('Novo episódio');
        expect(newEpisodesLabel(2)).toBe('Novos episódios');
        expect(newEpisodesLabel(12)).toBe('Novos episódios');
    });
});

describe('Selo nas séries só do Continuar assistindo (o core não avisa)', () => {
    const {
        uncoveredSeries, continueWatchingNotifications, mergeNotifications, fetchLastVideos, loadContinueWatchingNotifications,
    } = require('../src/services/NewEpisodes/continueWatching');

    // biblioteca do core: série vista sem salvar (temp), salva, filme, vídeo único, avisos desligados
    const entry = (id, extra = {}, state = {}) => ({
        _id: id, type: 'series', removed: true, temp: true, ...extra,
        state: { lastWatched: '2026-12-01T20:00:00Z', video_id: `${id}:1:3`, ...state },
    });
    const library = {
        tt1: entry('tt1'),
        tt2: entry('tt2', { removed: false, temp: false }),
        tt3: entry('tt3', { type: 'movie' }),
        tt4: entry('tt4', { behaviorHints: { defaultVideoId: 'tt4' } }),
        tt5: entry('tt5', {}, { noNotif: true }),
        tt6: entry('tt6', {}, { lastWatched: null }),
        'kitsu:7': entry('kitsu:7', { removed: true, temp: false }),
    };
    const card = (id, type = 'series') => ({ _id: id, type, state: { videoId: `${id}:1:3` }, progress: 0.4 });
    const cards = ['tt1', 'tt2', 'tt3', 'tt4', 'tt5', 'tt6', 'kitsu:7', 'tt8'].map((id) => card(id));

    it('só as vistas sem salvar, com data da última vez (mesmas exceções do core)', () => {
        expect(uncoveredSeries(cards, library).map(({ id }) => id)).toEqual(['tt1', 'kitsu:7']);
        expect(uncoveredSeries(cards, library)[0]).toEqual({ id: 'tt1', lastWatched: Date.parse('2026-12-01T20:00:00Z'), videoId: 'tt1:1:3' });
        expect(uncoveredSeries(null, library)).toEqual([]);
    });

    it('conta os lançados depois da última vez assistida e até agora; o episódio em que você está não conta', () => {
        const series = [{ id: 'tt1', lastWatched: Date.parse('2026-12-01T20:00:00Z'), videoId: 'tt1:1:4' }];
        const lastVideos = {
            tt1: [
                { id: 'tt1:1:3', released: '2026-11-24T08:00:00Z' }, // antes da última vez
                { id: 'tt1:1:4', released: '2026-12-08T08:00:00Z' }, // você já está nele
                { id: 'tt1:1:5', released: '2026-12-10T08:00:00Z' },
                { id: 'tt1:1:6', released: '2026-12-19T08:00:00Z' }, // ainda não saiu
            ],
        };
        expect(continueWatchingNotifications(series, lastVideos, NOW)).toEqual({
            tt1: [{ metaId: 'tt1', videoId: 'tt1:1:5', videoReleased: '2026-12-10T08:00:00Z' }],
        });
        expect(continueWatchingNotifications(series, { tt1: lastVideos.tt1.slice(0, 2) }, NOW)).toEqual({});
    });

    it('junta aos avisos do core (o do core vale para a mesma série) e o selo conta igual', () => {
        const extra = {
            tt1: [{ metaId: 'tt1', videoId: 'tt1:1:5', videoReleased: '2026-12-10T08:00:00Z' }],
            tt8398600: [{ metaId: 'tt8398600', videoId: 'x', videoReleased: '2026-12-10T08:00:00Z' }],
        };
        const merged = mergeNotifications(notifications, extra);
        expect(newEpisodesCount(merged, 'tt1', NOW)).toBe(1);
        expect(newEpisodesCount(merged, 'tt8398600', NOW)).toBe(2);
        expect(mergeNotifications(notifications, {})).toBe(notifications);
        expect(newEpisodesCount(mergeNotifications(null, extra), 'tt1', NOW)).toBe(1);
    });

    const memoryStorage = (initial = {}) => {
        const data = { ...initial };
        return {
            getItem: (key) => (key in data ? data[key] : null),
            setItem: (key, value) => {
                data[key] = String(value);
            },
        };
    };
    const catalogFetch = (requested) => (url) => {
        requested.push(url);
        const ids = decodeURIComponent(url.split('lastVideosIds=')[1].replace(/\.json$/, '')).split(',');
        return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ metasDetailed: ids.map((id) => ({ id, videos: [{ id: `${id}:1:5`, released: '2026-12-10T08:00:00Z' }, { name: 'sem id' }] })) }),
        });
    };

    it('um pedido por catálogo (Cinemeta para tt, Kitsu para anime), guardado por 6 h', async () => {
        const storage = memoryStorage();
        const requested = [];
        const videos = await fetchLastVideos(['tt1', 'kitsu:7', 'tt9'], { fetchImpl: catalogFetch(requested), storage, now: NOW });
        expect(requested).toEqual([
            'https://v3-cinemeta.strem.io/catalog/series/last-videos/lastVideosIds=tt1,tt9.json',
            'https://anime-kitsu.strem.fun/catalog/series/kitsu-anime-last-videos/lastVideosIds=kitsu:7.json',
        ]);
        expect(videos['kitsu:7']).toEqual([{ id: 'kitsu:7:1:5', released: '2026-12-10T08:00:00Z' }]);
        // dentro das 6 h: do cache, sem pedir de novo
        await fetchLastVideos(['tt1', 'kitsu:7'], { fetchImpl: catalogFetch(requested), storage, now: NOW + 60 * 60 * 1000 });
        expect(requested).toHaveLength(2);
        // depois das 6 h: pergunta de novo
        await fetchLastVideos(['tt1'], { fetchImpl: catalogFetch(requested), storage, now: NOW + 7 * 60 * 60 * 1000 });
        expect(requested).toHaveLength(3);
    });

    it('sem rede: sem aviso, e pergunta de novo na próxima vez', async () => {
        const storage = memoryStorage();
        const offline = () => Promise.reject(new Error('rede'));
        await expect(fetchLastVideos(['tt1'], { fetchImpl: offline, storage, now: NOW })).resolves.toEqual({});
        const requested = [];
        await fetchLastVideos(['tt1'], { fetchImpl: catalogFetch(requested), storage, now: NOW });
        expect(requested).toHaveLength(1);
    });

    it('da biblioteca do core no armazenamento até o aviso', async () => {
        const storage = memoryStorage({ library_recent: JSON.stringify({ uid: null, items: library }) });
        const found = await loadContinueWatchingNotifications(cards, { fetchImpl: catalogFetch([]), storage, now: NOW });
        expect(Object.keys(found).sort()).toEqual(['kitsu:7', 'tt1']);
        expect(found.tt1).toEqual([{ metaId: 'tt1', videoId: 'tt1:1:5', videoReleased: '2026-12-10T08:00:00Z' }]);
    });
});
