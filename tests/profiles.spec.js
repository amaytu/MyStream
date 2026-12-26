// Copyright (C) 2026 MyStream contributors — GPL-2.0

const Profiles = require('../src/services/Profiles');
const { buildSnapshot, parseSnapshot, mergeSnapshots, applyToStorage, readLocalLibrary } = require('../src/services/GoogleSync/snapshot');
const { shouldPrompt, canInstall, describe: describeUpdate } = require('../src/services/AppUpdate');

const memory = (data = {}) => {
    const map = new Map(Object.entries(data));
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => map.set(key, String(value)),
        removeItem: (key) => map.delete(key),
        keys: () => [...map.keys()],
    };
};

const item = (id, mtime, offset = 0) => ({ _id: id, name: id, type: 'movie', removed: false, temp: false, _mtime: mtime, state: { timeOffset: offset } });
const bucket = (items, uid = null) => JSON.stringify({ uid, items: Object.fromEntries(items.map((entry) => [entry._id, entry])) });

describe('Perfis', () => {
    test('o 1º perfil usa o nome da conta e guarda o histórico que já existia', () => {
        const storage = memory({ library_recent: bucket([item('tt1', '2026-01-01T00:00:00Z')]) });
        const state = Profiles.ensureProfiles('Amaytu', storage);
        expect(state.list).toEqual([expect.objectContaining({ id: 'main', name: 'Amaytu' })]);
        expect(Profiles.ensureProfiles('Outro', storage).list[0].name).toBe('Amaytu'); // não recria
    });

    test('armazenamento cheio no meio da troca: volta tudo, sem misturar perfis', () => {
        const storage = memory({ library_recent: bucket([item('tt1', '2026-01-01T00:00:00Z', 500)]) });
        Profiles.ensureProfiles('Pai', storage);
        const other = Profiles.createProfile('Filha', storage);
        Profiles.requestSwitch(other.id, storage);
        const recent = storage.getItem('library_recent');
        let calls = 0;
        const full = {
            ...storage,
            setItem: (key, value) => {
                calls += 1;
                if (calls === 3) throw new Error('QuotaExceededError');
                storage.setItem(key, value);
            },
        };
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => null);
        expect(Profiles.applyPendingSwitch(full)).toBe(false);
        warn.mockRestore();
        expect(storage.getItem('library_recent')).toBe(recent);
        expect(Profiles.ensureProfiles('Pai', storage).active).toBe('main');
    });

    test('trocar de perfil separa os históricos (troca antes do core)', () => {
        const storage = memory({ library_recent: bucket([item('tt1', '2026-01-01T00:00:00Z', 500)], 'u1'), 'mystream.audioPreference': JSON.stringify({ last: 'dub', titles: { tt1: 'dub' } }) });
        Profiles.ensureProfiles('Pai', storage);
        const kid = Profiles.createProfile('Ana', storage);
        expect(kid).toMatch(/^p/);
        expect(Profiles.requestSwitch(kid, storage)).toBe(true);
        expect(Profiles.applyPendingSwitch(storage)).toBe(true);
        // perfil Ana: biblioteca vazia; o do Pai ficou guardado
        expect(readLocalLibrary(storage)).toEqual({});
        expect(JSON.parse(storage.getItem('library')).uid).toBe('u1');
        expect(JSON.parse(storage.getItem('mystream.audioPreference')).titles).toEqual({});
        expect(Profiles.listProfiles(storage).active).toBe(kid);
        // Ana assiste algo; volta para o Pai
        storage.setItem('library_recent', bucket([item('tt9', '2026-02-01T00:00:00Z')], 'u1'));
        Profiles.requestSwitch('main', storage);
        Profiles.applyPendingSwitch(storage);
        expect(Object.keys(readLocalLibrary(storage))).toEqual(['tt1']);
        expect(readLocalLibrary(storage).tt1.state.timeOffset).toBe(500);
        expect(JSON.parse(storage.getItem('mystream.audioPreference')).titles.tt1).toBe('dub');
        // e o da Ana continua guardado
        expect(Object.keys(JSON.parse(storage.getItem(`mystream.profile.${kid}`)).library)).toEqual(['tt9']);
    });

    test('escolher o perfil em uso não recarrega; limite de 5; nome vazio não cria', () => {
        const storage = memory();
        Profiles.ensureProfiles('A', storage);
        expect(Profiles.requestSwitch('main', storage)).toBe(false);
        expect(Profiles.createProfile('   ', storage)).toBeNull();
        const id = Profiles.createProfile('ana maria', storage);
        expect(Profiles.listProfiles(storage).list.find((p) => p.id === id).name).toBe('Ana Maria');
        Profiles.deleteProfile(id, storage);
        ['B', 'C', 'D', 'E'].forEach((name) => expect(Profiles.createProfile(name, storage)).not.toBeNull());
        expect(Profiles.createProfile('F', storage)).toBeNull();
        const colors = Profiles.listProfiles(storage).list.map((p) => p.color);
        expect(new Set(colors).size).toBe(5);
    });

    test('excluir: não o perfil em uso; a exclusão vira "deleted" (sincroniza)', () => {
        const storage = memory();
        Profiles.ensureProfiles('A', storage);
        const b = Profiles.createProfile('B', storage);
        expect(Profiles.deleteProfile('main', storage)).toBe(false);
        expect(Profiles.deleteProfile(b, storage)).toBe(true);
        expect(Profiles.listProfiles(storage).deleted).toEqual([b]);
        expect(storage.getItem(`mystream.profile.${b}`)).toBeNull();
    });

    test('sincroniza perfis entre TVs (inclusive os guardados e as exclusões)', () => {
        // TV 1: Pai (em uso) e Ana
        const tv1 = memory({ library_recent: bucket([item('tt1', '2026-01-01T00:00:00Z')]) });
        Profiles.ensureProfiles('Pai', tv1);
        const ana = Profiles.createProfile('Ana', tv1);
        tv1.setItem(`mystream.profile.${ana}`, JSON.stringify({ library: { tt7: item('tt7', '2026-03-01T00:00:00Z') }, audio: { last: 'sub', titles: {} } }));
        const cloud = JSON.stringify(mergeSnapshots(buildSnapshot(tv1), null).snapshot);
        // TV 2: nova, só o principal
        const tv2 = memory({ library_recent: bucket([]) });
        const merged = mergeSnapshots(buildSnapshot(tv2), parseSnapshot(cloud));
        expect(merged.snapshot.profiles.list.map((p) => p.id)).toEqual(['main', ana]);
        applyToStorage(tv2, merged.snapshot, merged.toLocal);
        expect(Profiles.listProfiles(tv2).list.map((p) => p.id)).toEqual(['main', ana]);
        expect(Object.keys(readLocalLibrary(tv2))).toEqual(['tt1']);
        expect(Object.keys(JSON.parse(tv2.getItem(`mystream.profile.${ana}`)).library)).toEqual(['tt7']);
        // TV 2 exclui a Ana; a exclusão chega na TV 1
        Profiles.deleteProfile(ana, tv2);
        const cloud2 = JSON.stringify(mergeSnapshots(buildSnapshot(tv2), parseSnapshot(cloud)).snapshot);
        const back = mergeSnapshots(buildSnapshot(tv1), parseSnapshot(cloud2));
        applyToStorage(tv1, back.snapshot, back.toLocal);
        expect(Profiles.listProfiles(tv1).list.map((p) => p.id)).toEqual(['main']);
        expect(tv1.getItem(`mystream.profile.${ana}`)).toBeNull();
    });

    test('com o core aberto, só os perfis guardados são gravados', () => {
        const storage = memory({ library_recent: bucket([item('tt1', '2026-01-01T00:00:00Z')]) });
        Profiles.ensureProfiles('Pai', storage);
        const snapshot = {
            profiles: { list: [{ id: 'main', name: 'Pai' }, { id: 'p2', name: 'Bia' }], deleted: [] },
            data: {
                main: { library: { tt1: item('tt1', '2026-09-01T00:00:00Z', 99) }, audio: { last: null, titles: {} } },
                p2: { library: { tt2: item('tt2', '2026-09-01T00:00:00Z') }, audio: { last: null, titles: {} } },
            },
        };
        expect(applyToStorage(storage, snapshot, { main: ['tt1'], p2: ['tt2'] }, { includeActive: false })).toBe(0);
        expect(readLocalLibrary(storage).tt1.state.timeOffset).toBe(0); // perfil em uso intocado
        expect(storage.getItem('mystream.profile.p2')).not.toBeNull();
    });
});

describe('Perfis: editar, foto e sincronização da edição', () => {
    const photo = (n) => ({ url: `https://images.metahub.space/poster/medium/tt${n}/img`, title: `Filme ${n}` });

    test('renomeia, troca a foto e volta para a inicial', () => {
        const storage = memory();
        Profiles.ensureProfiles('Pai', storage);
        const id = Profiles.createProfile('ana', storage, { avatar: photo(1) });
        expect(Profiles.listProfiles(storage).list.find((p) => p.id === id).avatar).toEqual(photo(1));
        expect(Profiles.updateProfile(id, { name: '  ana   clara ' }, storage)).toBe(true);
        expect(Profiles.updateProfile(id, { avatar: photo(2) }, storage)).toBe(true);
        let ana = Profiles.listProfiles(storage).list.find((p) => p.id === id);
        expect(ana).toMatchObject({ name: 'Ana Clara', avatar: photo(2) });
        expect(Profiles.updateProfile(id, { name: 'Ana Clara' }, storage)).toBe(false); // nada mudou
        expect(Profiles.updateProfile(id, { name: '   ' }, storage)).toBe(false); // nome vazio não vale
        expect(Profiles.updateProfile(id, { avatar: null }, storage)).toBe(true);
        ana = Profiles.listProfiles(storage).list.find((p) => p.id === id);
        expect(ana.avatar).toBeUndefined();
    });

    test('foto só https; sorteio evita a que outro perfil já usa', () => {
        expect(Profiles.cleanAvatar({ url: 'javascript:alert(1)' })).toBeNull();
        expect(Profiles.cleanAvatar({ url: 'http://x/y.jpg' })).toBeNull();
        const gallery = [photo(1), photo(2)];
        expect(Profiles.randomAvatar(gallery, [{ avatar: photo(1) }], () => 0)).toEqual(photo(2));
        expect(Profiles.randomAvatar([], [])).toBeNull();
    });

    test('a edição mais nova vence na sincronização, venha de qual TV vier', () => {
        const tvA = memory();
        Profiles.ensureProfiles('Pai', tvA);
        const id = Profiles.createProfile('Ana', tvA);
        const tvB = memory();
        applyToStorage(tvB, mergeSnapshots(buildSnapshot(tvB), buildSnapshot(tvA)).snapshot, {});
        // a TV B renomeia depois
        Profiles.updateProfile(id, { name: 'Aninha', avatar: photo(7) }, tvB, Date.now() + 60_000);
        const merged = mergeSnapshots(buildSnapshot(tvA), parseSnapshot(JSON.stringify(buildSnapshot(tvB))));
        expect(merged.localChanged).toBe(true);
        expect(merged.snapshot.profiles.list.find((p) => p.id === id)).toMatchObject({ name: 'Aninha', avatar: photo(7) });
        // a ordem da lista continua a desta TV
        expect(merged.snapshot.profiles.list.map((p) => p.id)).toEqual(buildSnapshot(tvA).profiles.list.map((p) => p.id));
    });
});

describe('Atualização automática: aviso', () => {
    const NOW = 1_000_000_000;
    const status = (state, extra = {}) => ({ state, current: '1.3.0', latest: '1.4.0', progress: 0, ...extra });

    test('mostra quando há versão nova; "Depois" esconde por 1 dia só aquela versão', () => {
        expect(shouldPrompt(status('available'), null, NOW)).toBe(true);
        expect(shouldPrompt(status('upToDate'), null, NOW)).toBe(false);
        expect(shouldPrompt(status('available'), { version: '1.4.0', at: NOW - 3600 * 1000 }, NOW)).toBe(false);
        expect(shouldPrompt(status('available'), { version: '1.4.0', at: NOW - 25 * 3600 * 1000 }, NOW)).toBe(true);
        expect(shouldPrompt(status('available', { latest: '1.5.0' }), { version: '1.4.0', at: NOW }, NOW)).toBe(true);
        expect(shouldPrompt(status('error'), null, NOW)).toBe(false); // erro na verificação: silencioso
        expect(shouldPrompt(status('error', { failedAt: 'install' }), null, NOW)).toBe(true); // o download falhou: mostra
        expect(shouldPrompt(null, null, NOW)).toBe(false);
    });

    test('textos de situação', () => {
        expect(describeUpdate(status('downloading', { progress: 42 }))).toBe('Baixando a versão 1.4.0… 42%');
        expect(describeUpdate(status('upToDate'))).toMatch(/mais nova/);
        // a hora muda a cada verificação: dá para ver que o botão funcionou
        const at = new Date(2026, 11, 26, 9, 5).getTime();
        expect(describeUpdate({ ...status('upToDate'), current: '1.6.0', lastCheckAt: at })).toBe('Você já está na versão mais nova (1.6.0). Conferido em 26/12 às 09:05.');
    });

    it('só oferece instalar uma versão mais nova que a da TV', () => {
        expect(canInstall(status('available', { newer: true }))).toBe(true);
        expect(canInstall(status('error', { newer: true }))).toBe(true); // o download falhou: tenta de novo
        // a TV tem a 1.5.0 e a última Release é a 1.4.1: a verificação falhou e o botão oferecia "Atualizar para 1.4.1"
        expect(canInstall(status('error', { current: '1.5.0', latest: '1.4.1', newer: false }))).toBe(false);
        expect(canInstall(status('upToDate', { newer: true }))).toBe(false);
        expect(canInstall(null)).toBe(false);
    });
});
