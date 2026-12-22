// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { buildSnapshot, parseSnapshot, mergeSnapshots, applyToStorage, readLocalLibrary, readRemote, fingerprint } = require('../src/services/GoogleSync/snapshot');

const memory = (data = {}) => {
    const map = new Map(Object.entries(data));
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => map.set(key, String(value)),
        removeItem: (key) => map.delete(key),
        dump: () => Object.fromEntries(map),
    };
};

const item = (id, mtime, extra = {}) => ({
    _id: id, name: id, type: 'movie', removed: false, temp: false,
    _ctime: '2026-01-01T00:00:00.000Z', _mtime: mtime,
    state: { timeOffset: 0, duration: 0, video_id: null, ...extra },
});

const bucket = (items, uid = null) => JSON.stringify({ uid, items: Object.fromEntries(items.map((entry) => [entry._id, entry])) });

describe('GoogleSync: junção de bibliotecas', () => {
    test('lê os dois baldes do core e fica com o mais novo', () => {
        const storage = memory({
            library: bucket([item('tt1', '2026-01-01T00:00:00Z'), item('tt2', '2026-01-01T00:00:00Z')]),
            library_recent: bucket([item('tt1', '2026-02-01T00:00:00Z', { timeOffset: 500 })]),
        });
        const library = readLocalLibrary(storage);
        expect(Object.keys(library).sort()).toEqual(['tt1', 'tt2']);
        expect(library.tt1.state.timeOffset).toBe(500);
    });

    test('nuvem vazia: tudo sobe, nada desce', () => {
        const local = buildSnapshot(memory({ library_recent: bucket([item('tt1', '2026-01-01T00:00:00Z')]) }));
        const { toLocal, localChanged, toRemote } = mergeSnapshots(local, null);
        expect(toLocal).toEqual({});
        expect(localChanged).toBe(false);
        expect(toRemote).toBe(true);
    });

    test('item a item vence o alterado por último, nos dois sentidos (arquivo antigo v1)', () => {
        const local = buildSnapshot(memory({
            library_recent: bucket([
                item('tt1', '2026-03-01T00:00:00Z', { timeOffset: 900 }), // TV mais nova
                item('tt2', '2026-01-01T00:00:00Z', { timeOffset: 10 }),
            ]),
        }));
        const remote = parseSnapshot(JSON.stringify({
            format: 'mystream-sync', version: 1, updatedAt: '', audio: { last: 'sub', titles: { tt9: 'sub' } },
            library: {
                tt1: item('tt1', '2026-02-01T00:00:00Z', { timeOffset: 100 }),
                tt2: item('tt2', '2026-04-01T00:00:00Z', { timeOffset: 2000 }), // nuvem mais nova
                tt3: item('tt3', '2026-04-01T00:00:00Z'), // só na nuvem
            },
        }));
        const { snapshot, toLocal, localChanged, toRemote } = mergeSnapshots(local, remote);
        const main = snapshot.data.main;
        expect(main.library.tt1.state.timeOffset).toBe(900);
        expect(main.library.tt2.state.timeOffset).toBe(2000);
        expect(toLocal.main.sort()).toEqual(['tt2', 'tt3']);
        expect(localChanged).toBe(true);
        expect(toRemote).toBe(true);
        expect(main.audio.titles.tt9).toBe('sub');
    });

    test('remoção também sincroniza (removed + _mtime novo)', () => {
        const local = buildSnapshot(memory({ library_recent: bucket([item('tt1', '2026-01-01T00:00:00Z')]) }));
        const removed = { ...item('tt1', '2026-05-01T00:00:00Z'), removed: true };
        const { snapshot, toLocal } = mergeSnapshots(local, { format: 'mystream-sync', profiles: { list: [{ id: 'main', name: 'Principal' }], deleted: [] }, data: { main: { library: { tt1: removed }, audio: { last: null, titles: {} } } } });
        expect(snapshot.data.main.library.tt1.removed).toBe(true);
        expect(toLocal.main).toEqual(['tt1']);
    });

    test('nada mudou: não envia de novo', () => {
        const storage = memory({ library_recent: bucket([item('tt1', '2026-01-01T00:00:00Z')]) });
        const local = buildSnapshot(storage);
        const { toLocal, localChanged, toRemote } = mergeSnapshots(local, parseSnapshot(JSON.stringify(local)));
        expect(toLocal.main).toEqual([]);
        expect(localChanged).toBe(false);
        expect(toRemote).toBe(false);
        expect(fingerprint(local)).toBe(fingerprint(buildSnapshot(storage)));
    });

    test('grava no balde certo e mantém o dono (uid)', () => {
        const storage = memory({ library_recent: bucket([item('tt1', '2026-01-01T00:00:00Z')], 'u1') });
        const snapshot = {
            profiles: { list: [{ id: 'main', name: 'Principal' }], deleted: [] },
            data: { main: { library: { tt1: item('tt1', '2026-06-01T00:00:00Z', { timeOffset: 42 }), tt5: item('tt5', '2026-06-01T00:00:00Z') }, audio: { last: 'dub', titles: { tt5: 'dub' } } } },
        };
        expect(applyToStorage(storage, snapshot, { main: ['tt1', 'tt5'] })).toBe(2);
        const recent = JSON.parse(storage.getItem('library_recent'));
        const library = JSON.parse(storage.getItem('library'));
        expect(recent.items.tt1.state.timeOffset).toBe(42);
        expect(library.items.tt5).toBeDefined();
        expect(library.uid).toBe('u1');
        expect(JSON.parse(storage.getItem('mystream.audioPreference')).titles.tt5).toBe('dub');
    });

    test('arquivo da nuvem inválido é ignorado', () => {
        expect(parseSnapshot('')).toBeNull();
        expect(parseSnapshot('{"format":"outro"}')).toBeNull();
        expect(parseSnapshot('lixo')).toBeNull();
    });
});

describe('GoogleSync: textos dos Ajustes', () => {
    const { timeAgo, remaining, qrPath, accountLine } = require('../src/routes/MyStreamSettings/googleAccountText');
    const NOW = Date.parse('2026-11-30T12:00:00Z');

    test('tempo desde a última sincronização', () => {
        expect(timeAgo(0, NOW)).toBe('nunca');
        expect(timeAgo(NOW - 20 * 1000, NOW)).toBe('agora');
        expect(timeAgo(NOW - 5 * 60 * 1000, NOW)).toBe('há 5 min');
        expect(timeAgo(NOW - 3 * 3600 * 1000, NOW)).toBe('há 3 h');
        expect(timeAgo(NOW - 26 * 3600 * 1000, NOW)).toBe('há 1 dia');
    });

    test('contador do código e desenho do QR', () => {
        expect(remaining(NOW + 125 * 1000, NOW)).toBe('2:05');
        expect(remaining(NOW - 1000, NOW)).toBe('0:00');
        expect(qrPath(['10', '01'])).toBe('M0 0h1v1h-1zM1 1h1v1h-1z');
        expect(qrPath(null)).toBe('');
    });

    test('linha de estado', () => {
        expect(accountLine(null)).toMatch(/app da TV/);
        expect(accountLine({ state: 'unconfigured' })).toMatch(/ID de cliente/);
        expect(accountLine({ state: 'signedOut' })).toMatch(/Entre com o Google/);
        expect(accountLine({ state: 'signedIn', lastSyncAt: NOW - 120000 }, NOW)).toMatch(/há 2 min/);
        expect(accountLine({ state: 'error', error: 'O código expirou. Gere outro.' })).toBe('O código expirou. Gere outro.');
    });
});

describe('Tela de login na abertura', () => {
    const { decide } = require('../src/App/loginGateRules');
    const { columns, interleave, toPosters, loadPosters, cachedPosters } = require('../src/routes/Login/posters');
    const NOW = 1_000_000;

    test('quem vê o login e quando gerar código', () => {
        expect(decide(null)).toEqual({ login: false, requestCode: false }); // navegador / sem ponte
        expect(decide({ state: 'unconfigured' })).toEqual({ login: false, requestCode: false });
        expect(decide({ state: 'signedIn' })).toEqual({ login: false, requestCode: false });
        expect(decide({ state: 'signedOut' }, NOW, 0)).toEqual({ login: true, requestCode: true });
        expect(decide({ state: 'signedOut' }, NOW, NOW - 1000).requestCode).toBe(false); // acabou de pedir
        expect(decide({ state: 'pending', expiresAt: NOW + 5000 }, NOW, 0).requestCode).toBe(false);
        expect(decide({ state: 'pending', expiresAt: NOW - 1 }, NOW, 0).requestCode).toBe(true); // expirou
        expect(decide({ state: 'error', errorCode: 'expired' }, NOW, 0).requestCode).toBe(true);
        expect(decide({ state: 'error', errorCode: 'network' }, NOW, NOW - 5000).requestCode).toBe(false);
        expect(decide({ state: 'error', errorCode: 'network' }, NOW, NOW - 11000).requestCode).toBe(true);
        expect(decide({ state: 'error', errorCode: 'denied' }, NOW, 0)).toEqual({ login: true, requestCode: false });
    });

    test('pôsteres: intercala filmes/séries e distribui em colunas', () => {
        expect(interleave([[1, 2, 3], ['a']])).toEqual([1, 'a', 2, 3]);
        expect(toPosters([{ id: 'tt1', name: 'A', poster: 'https://x/a.jpg' }, { id: 'tt2', poster: null }, { id: 'tt3', poster: 'http://inseguro' }]))
            .toEqual([{ id: 'tt1', name: 'A', poster: 'https://x/a.jpg' }]);
        const cols = columns(['a', 'b', 'c'], 4, 5);
        expect(cols).toHaveLength(4);
        expect(cols.every((col) => col.length === 5)).toBe(true);
        expect(cols[0]).not.toEqual(cols[1]);
        expect(columns([], 3, 3)).toEqual([]);
    });

    test('pôsteres: cache de uma semana e sem internet usa o cache', async () => {
        const map = new Map();
        const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
        const ok = async (url) => ({ ok: true, json: async () => ({ metas: [{ id: url.includes('movie') ? 'm' : 's', name: 'x', poster: 'https://p/x.jpg' }] }) });
        expect((await loadPosters({ fetchImpl: ok, storage, now: 0 })).map((p) => p.id)).toEqual(['m', 's']);
        expect(cachedPosters(storage, 1000).length).toBe(2);
        const offline = async () => {
            throw new Error('offline');
        };
        expect((await loadPosters({ fetchImpl: offline, storage, now: 30 * 24 * 3600 * 1000 })).length).toBe(2);
    });
});

describe('GoogleSync: a nuvem nunca é apagada por engano', () => {
    test('só a resposta vazia quer dizer "ainda não existe"', () => {
        expect(readRemote('')).toBeNull();
        expect(() => readRemote('{"error":{"code":403,"message":"rateLimitExceeded"}}')).toThrow();
        expect(() => readRemote('<html>502</html>')).toThrow();
        expect(() => readRemote(JSON.stringify({ format: 'mystream-sync', version: 99, data: {} }))).toThrow(/mais nova/);
    });

    test('áudio: vale a escolha mais nova; "esquecer" apaga nas duas TVs', () => {
        const key = require('../src/services/GoogleSync/snapshot').AUDIO_KEY;
        const from = (audio) => buildSnapshot(memory({ [key]: JSON.stringify(audio) }));
        const local = from({ last: 'dub', lastAt: 10, titles: { tt1: 'dub', tt2: 'dub' }, at: { tt1: 10, tt2: 50 } });
        const remote = from({ last: 'sub', lastAt: 20, titles: { tt1: 'sub', tt2: 'sub' }, at: { tt1: 20, tt2: 20 } });
        const { snapshot } = mergeSnapshots(local, remote);
        expect(snapshot.data.main.audio).toMatchObject({ last: 'sub', titles: { tt1: 'sub', tt2: 'dub' } });
        const cleared = from({ last: 'dub', lastAt: 10, titles: {}, clearedAt: 30 });
        expect(mergeSnapshots(cleared, remote).snapshot.data.main.audio.titles).toEqual({});
    });
});

describe('Login: "Agora não"', () => {
    const { decide, loginSkipped, setLoginSkipped } = require('../src/App/loginGateRules');

    test('quem pulou não vê o login de novo; erro de configuração não fica tentando', () => {
        const storage = memory();
        expect(loginSkipped(storage)).toBe(false);
        setLoginSkipped(true, storage);
        expect(loginSkipped(storage)).toBe(true);
        expect(decide({ state: 'signedOut' }, 1000, 0, true)).toEqual({ login: false, requestCode: false });
        setLoginSkipped(false, storage);
        expect(loginSkipped(storage)).toBe(false);
        expect(decide({ state: 'error', errorCode: 'config' }, 1e9, 0)).toEqual({ login: true, requestCode: false });
    });
});
