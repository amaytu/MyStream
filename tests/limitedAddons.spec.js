// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Consultas de fundo (Top 10, selo dub/leg, próximo episódio) não gastam a cota pequena do
// Brazuca: ela fica para os episódios que a pessoa abre.

const { skipInBackground, pauseAddon, backgroundAddons } = require('../src/services/AutoSource/limitedAddons');
const { requestBadge } = require('../src/services/AudioBadges/audioBadges');
const { pickNextEpisode } = require('../src/services/AutoSource/prewarmNext');
const { streamAddons, computeTopTen } = require('../src/services/TopTen');

const HOUR = 60 * 60 * 1000;
const TV = { maxResolution: 1080, hevc: true, hevc10: true, av1: false, dolbyVision: false, hdr: false, torrents: true, nativePlayer: true, audio: { ac3: true, eac3: true, dts: true, truehd: false } };

const memoryStorage = () => {
    const data = new Map();
    return {
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => data.set(key, String(value)),
        removeItem: (key) => data.delete(key),
    };
};

const streamAddon = (id, host) => ({
    transportUrl: `https://${host}/manifest.json`,
    manifest: { id, name: id, types: ['movie', 'series'], resources: ['stream'], idPrefixes: ['tt'] },
});
const brazuca = streamAddon('com.stremio.brazuca.addon', 'brazuca.test');
const torrentio = streamAddon('com.stremio.torrentio.addon', 'torrentio.test');
const pcBoost = streamAddon('community.mystream.boost', 'pc.test');
const other = streamAddon('org.outro.addon', 'outro.test');

const hostsCalled = (fetchImpl) => fetchImpl.mock.calls.map(([url]) => new URL(url).host);

beforeEach(() => {
    global.localStorage = memoryStorage();
});

afterEach(() => {
    delete global.localStorage;
});

describe('addons de cota pequena', () => {
    test('Brazuca (5 consultas por dia) e PC Boost (repassa a ele) ficam fora das consultas de fundo', () => {
        expect(backgroundAddons([brazuca, torrentio, pcBoost, other]).map((addon) => addon.manifest.id))
            .toEqual(['com.stremio.torrentio.addon', 'org.outro.addon']);
        expect(skipInBackground({ id: 'com.stremio.brazuca.addon' })).toBe(true);
        expect(skipInBackground({ id: 'com.froststream' })).toBe(true); // bloqueia quem consulta em série
        expect(backgroundAddons(null)).toEqual([]);
    });

    test('addon que responde 429 sai das consultas de fundo por 12 h', () => {
        const storage = memoryStorage();
        const now = Date.parse('2026-12-12T18:00:00Z');
        pauseAddon(other, { storage, now });
        expect(skipInBackground(other, { storage, now: now + 11 * HOUR })).toBe(true);
        expect(skipInBackground(other, { storage, now: now + 13 * HOUR })).toBe(false);
        expect(skipInBackground(torrentio, { storage, now })).toBe(false);
    });

    test('sem id no manifesto, a pausa vale pela origem do endereço', () => {
        const storage = memoryStorage();
        const now = Date.parse('2026-12-12T18:00:00Z');
        const anonymous = { transportUrl: 'https://anon.test/x/manifest.json', manifest: { types: ['movie'], resources: ['stream'] } };
        pauseAddon(anonymous, { storage, now });
        expect(skipInBackground({ transportUrl: 'https://anon.test/y/manifest.json', manifest: {} }, { storage, now })).toBe(true);
    });

    test('pausas vencidas são apagadas ao guardar uma nova', () => {
        const storage = memoryStorage();
        const now = Date.parse('2026-12-12T18:00:00Z');
        pauseAddon(other, { storage, now });
        pauseAddon(torrentio, { storage, now: now + 13 * HOUR });
        expect(Object.keys(JSON.parse(storage.getItem('mystream.limitedAddons')))).toEqual(['com.stremio.torrentio.addon']);
    });
});

describe('consultas de fundo não gastam a cota do Brazuca', () => {
    const dual = { streams: [{ title: 'Serie.S01E01.1080p.DUAL PT-BR\n👤 40', infoHash: 'aaa' }] };

    test('selo dub/leg do cartão: só os outros addons', async () => {
        const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, json: async () => dual }));
        await expect(requestBadge([brazuca, torrentio, pcBoost], 'series', 'tt100', fetchImpl)).resolves.toBe('dub/leg');
        expect(hostsCalled(fetchImpl)).toEqual(['torrentio.test']);
    });

    test('selo: só o Brazuca instalado não consulta nada', async () => {
        const fetchImpl = jest.fn();
        await expect(requestBadge([brazuca], 'series', 'tt101', fetchImpl)).resolves.toBeNull();
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    test('selo: addon que respondeu 429 não é consultado no próximo cartão', async () => {
        const fetchImpl = jest.fn(async (url) => (url.includes('outro.test') ?
            { ok: false, status: 429, json: async () => ({}) } :
            { ok: true, status: 200, json: async () => dual }));
        await requestBadge([other, torrentio], 'series', 'tt102', fetchImpl);
        expect(hostsCalled(fetchImpl).sort()).toEqual(['outro.test', 'torrentio.test']);
        fetchImpl.mockClear();
        await requestBadge([other, torrentio], 'series', 'tt103', fetchImpl);
        expect(hostsCalled(fetchImpl)).toEqual(['torrentio.test']);
    });

    test('fonte do próximo episódio: sem o Brazuca', async () => {
        const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, json: async () => dual }));
        const ranked = await pickNextEpisode({ addons: [brazuca, torrentio], type: 'series', videoId: 'tt100:1:2', audio: 'dub', device: TV, fetchImpl });
        expect(ranked.map((stream) => stream.infoHash)).toEqual(['aaa']);
        expect(hostsCalled(fetchImpl)).toEqual(['torrentio.test']);
    });

    test('Top 10: sem Brazuca e sem PC Boost; sem addon usável, nem busca o episódio', async () => {
        expect(streamAddons([brazuca, pcBoost, torrentio], 'movie', 'tt1').map((addon) => addon.manifest.id)).toEqual(['com.stremio.torrentio.addon']);
        const fetchImpl = jest.fn();
        const items = [{ id: 'tt7', type: 'series' }, { id: 'tt8', type: 'movie' }];
        await expect(computeTopTen({ key: 'so-brazuca', items, addons: [brazuca], metaBase: 'https://meta.test', fetchImpl })).resolves.toEqual([]);
        expect(fetchImpl).not.toHaveBeenCalled();
    });
});
