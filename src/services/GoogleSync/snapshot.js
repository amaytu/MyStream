// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Sincronização pela conta Google: o que vai para a nuvem e como juntar duas cópias.
// Puro (sem DOM nem rede): testado em tests/googleSync.spec.js e tests/profiles.spec.js.
//
// O que é sincronizado, POR PERFIL ("Quem está assistindo?"):
//   - a biblioteca do core: Continuar assistindo, progresso, vistos e "Assistir mais tarde";
//   - a escolha Dublado/Legendado por título (mystream.audioPreference).
// O perfil em uso fica nas chaves do core (library_recent/library); os outros ficam guardados
// em mystream.profile.<id> e trocam de lugar na abertura (src/services/Profiles).
//
// Regra de junção: item a item, vale o que foi alterado por último (_mtime do core). Apagar um
// item também é uma alteração (removed: true + _mtime novo), então remoções se propagam.
// Perfis excluídos ficam numa lista "deleted" que também sincroniza.

const RECENT_KEY = 'library_recent';
const LIBRARY_KEY = 'library';
const AUDIO_KEY = 'mystream.audioPreference';
const PROFILES_KEY = 'mystream.profiles';
const SLOT_PREFIX = 'mystream.profile.';
const FORMAT = 'mystream-sync';
const VERSION = 2;
const MAIN = { id: 'main', name: 'Principal', color: '#7B61FF' };

const parseJson = (text) => {
    try {
        return text ? JSON.parse(text) : null;
    } catch (_) {
        return null;
    }
};

const readBucket = (storage, key) => {
    const bucket = parseJson(storage.getItem(key));
    return bucket && typeof bucket === 'object' && bucket.items && typeof bucket.items === 'object' ?
        bucket :
        { uid: null, items: {} };
};

const mtime = (item) => {
    const value = item && Date.parse(item._mtime);
    return Number.isFinite(value) ? value : 0;
};

/** Junta duas bibliotecas: item a item, o alterado por último vence (empate: a primeira). */
const mergeLibraries = (a, b) => {
    const merged = { ...(a || {}) };
    for (const [id, item] of Object.entries(b || {})) {
        if (!item || typeof item !== 'object') continue;
        if (!merged[id] || mtime(item) > mtime(merged[id])) merged[id] = item;
    }
    return merged;
};

/** Biblioteca local inteira do perfil em uso (os dois baldes do core). */
const readLocalLibrary = (storage) => mergeLibraries(readBucket(storage, LIBRARY_KEY).items, readBucket(storage, RECENT_KEY).items);

// Escolhas de áudio: { last, titles } e, para juntar duas TVs, quando cada uma foi feita:
// lastAt, at[título] e clearedAt ("Esquecer áudio das séries"). Versões antigas não têm as datas.
const time = (value) => (Number.isFinite(value) && value > 0 ? value : 0);
const audioState = ({ last, lastAt, titles, at, clearedAt }) => ({
    last: last || null,
    titles,
    ...(time(lastAt) ? { lastAt } : {}),
    ...(at && Object.keys(at).length > 0 ? { at } : {}),
    ...(time(clearedAt) ? { clearedAt } : {}),
});
const normalizeAudio = (audio) => (audio && typeof audio === 'object' && audio.titles && typeof audio.titles === 'object' ?
    audioState({ ...audio, at: audio.at && typeof audio.at === 'object' ? audio.at : {} }) :
    { last: null, titles: {} });

const readAudio = (storage) => normalizeAudio(parseJson(storage.getItem(AUDIO_KEY)));

/** Escolhas de áudio: título a título, vale a escolha mais nova (empate ou sem data: esta TV). */
const mergeAudio = (local, remote) => {
    const mine = normalizeAudio(local);
    const theirs = normalizeAudio(remote);
    const clearedAt = Math.max(time(mine.clearedAt), time(theirs.clearedAt));
    const titles = {};
    const at = {};
    for (const id of new Set([...Object.keys(theirs.titles), ...Object.keys(mine.titles)])) {
        const mineAt = time(mine.at && mine.at[id]);
        const theirsAt = time(theirs.at && theirs.at[id]);
        const useMine = id in mine.titles && (!(id in theirs.titles) || mineAt >= theirsAt);
        const when = useMine ? mineAt : theirsAt;
        if (clearedAt > 0 && when <= clearedAt) continue; // apagada nos Ajustes de uma das TVs
        titles[id] = useMine ? mine.titles[id] : theirs.titles[id];
        if (when > 0) at[id] = when;
    }
    const lastMine = mine.last !== null && (theirs.last === null || time(mine.lastAt) >= time(theirs.lastAt));
    return audioState({ last: lastMine ? mine.last : theirs.last, lastAt: lastMine ? mine.lastAt : theirs.lastAt, titles, at, clearedAt });
};

// compara sem depender da ordem das chaves
const sortedEntries = (value) => Object.entries(value || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
const sameAudio = (a, b) => a.last === b.last && time(a.lastAt) === time(b.lastAt) && time(a.clearedAt) === time(b.clearedAt) &&
    JSON.stringify([sortedEntries(a.titles), sortedEntries(a.at)]) === JSON.stringify([sortedEntries(b.titles), sortedEntries(b.at)]);

// ---------------------------------------------------------------- perfis

const readProfiles = (storage) => {
    const state = parseJson(storage.getItem(PROFILES_KEY));
    if (!state || !Array.isArray(state.list) || state.list.length === 0) return { active: MAIN.id, list: [{ ...MAIN }], deleted: [] };
    return {
        active: state.list.some((profile) => profile.id === state.active) ? state.active : state.list[0].id,
        list: state.list,
        deleted: Array.isArray(state.deleted) ? state.deleted : [],
    };
};

const writeProfiles = (storage, state) => storage.setItem(PROFILES_KEY, JSON.stringify(state));

const slotKey = (id) => `${SLOT_PREFIX}${id}`;

/** Dados guardados de um perfil que não está em uso. */
const readSlot = (storage, id) => {
    const slot = parseJson(storage.getItem(slotKey(id)));
    return {
        library: slot && slot.library && typeof slot.library === 'object' ? slot.library : {},
        audio: normalizeAudio(slot && slot.audio),
    };
};

const writeSlot = (storage, id, data) => storage.setItem(slotKey(id), JSON.stringify({ library: data.library, audio: data.audio }));

/** Dados de um perfil, esteja ele em uso (chaves do core) ou guardado. */
const readProfileData = (storage, id, active) => (id === active ?
    { library: readLocalLibrary(storage), audio: readAudio(storage) } :
    readSlot(storage, id));

// ---------------------------------------------------------------- cópia completa

const buildSnapshot = (storage, now = Date.now()) => {
    const profiles = readProfiles(storage);
    const data = {};
    for (const profile of profiles.list) data[profile.id] = readProfileData(storage, profile.id, profiles.active);
    return {
        format: FORMAT,
        version: VERSION,
        updatedAt: new Date(now).toISOString(),
        profiles: { list: profiles.list, deleted: profiles.deleted },
        data,
    };
};

/** Lê o arquivo da nuvem; o formato antigo (v1, um perfil só) vira o perfil "Principal". */
const parseSnapshot = (text) => {
    const raw = parseJson(text);
    if (!raw || raw.format !== FORMAT) return null;
    if (raw.version === 1 || (!raw.data && raw.library)) {
        if (typeof raw.library !== 'object' || raw.library === null) return null;
        return {
            format: FORMAT,
            version: VERSION,
            updatedAt: raw.updatedAt || '',
            profiles: { list: [{ ...MAIN }], deleted: [] },
            data: { [MAIN.id]: { library: raw.library, audio: normalizeAudio(raw.audio) } },
        };
    }
    if (!raw.profiles || !Array.isArray(raw.profiles.list) || !raw.data || typeof raw.data !== 'object') return null;
    const data = {};
    for (const [id, value] of Object.entries(raw.data)) {
        data[id] = { library: value && typeof value.library === 'object' && value.library !== null ? value.library : {}, audio: normalizeAudio(value && value.audio) };
    }
    return { ...raw, profiles: { list: raw.profiles.list, deleted: Array.isArray(raw.profiles.deleted) ? raw.profiles.deleted : [] }, data };
};

/**
 * Resposta do Drive → cópia da nuvem. Só o vazio quer dizer "ainda não existe" (null). Um arquivo
 * que existe mas não dá para ler (resposta estranha, formato de um app mais novo) é erro: tratar
 * como nuvem vazia enviaria a cópia desta TV por cima e apagaria o histórico das outras.
 */
const readRemote = (text) => {
    if (text === null || text === undefined || text === '') return null;
    const raw = parseJson(text);
    if (raw && raw.format === FORMAT && raw.version > VERSION) throw new Error('a cópia da nuvem é de uma versão mais nova do app');
    const remote = parseSnapshot(text);
    if (remote === null) throw new Error('não deu para ler a cópia da nuvem');
    return remote;
};

/** Quando o perfil foi editado por último (nome/foto); perfis antigos não têm a data. */
const edited = (profile) => {
    const value = Date.parse(profile && (profile.updatedAt || profile.createdAt));
    return Number.isFinite(value) ? value : 0;
};

const sameItem = (a, b) => mtime(a) === mtime(b) && JSON.stringify(a) === JSON.stringify(b);
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Ids dos itens em que `merged` difere de `base`. */
const changedIds = (base, merged) => Object.keys(merged).filter((id) => !base[id] || !sameItem(base[id], merged[id]));

/**
 * Junta a cópia desta TV com a da nuvem.
 * @returns {{ snapshot, toLocal: Object<string, string[]>, localChanged: boolean, toRemote: boolean }}
 *   toLocal: por perfil, itens em que a nuvem está mais nova
 *   localChanged: algo precisa ser gravado nesta TV (itens, escolhas de áudio ou lista de perfis)
 *   toRemote: a nuvem está desatualizada (precisa enviar)
 */
const mergeSnapshots = (local, remote, now = Date.now()) => {
    if (!remote) return { snapshot: local, toLocal: {}, localChanged: false, toRemote: true };
    const deleted = [...new Set([...local.profiles.deleted, ...remote.profiles.deleted])];
    const gone = new Set(deleted);
    const list = [];
    for (const profile of [...local.profiles.list, ...remote.profiles.list]) {
        if (gone.has(profile.id)) continue;
        const index = list.findIndex((entry) => entry.id === profile.id);
        // a ordem segue esta TV; nome/foto: vale a edição mais nova (empate: a desta TV)
        if (index < 0) list.push(profile);
        else if (edited(profile) > edited(list[index])) list[index] = profile;
    }
    const data = {};
    const toLocal = {};
    let localChanged = !sameJson(list, local.profiles.list) || !sameJson(deleted, local.profiles.deleted);
    let toRemote = !sameJson(list, remote.profiles.list) || !sameJson(deleted, remote.profiles.deleted);
    for (const { id } of list) {
        const mine = local.data[id] || { library: {}, audio: { last: null, titles: {} } };
        const theirs = remote.data[id] || { library: {}, audio: { last: null, titles: {} } };
        const library = mergeLibraries(mine.library, theirs.library);
        const audio = mergeAudio(mine.audio, theirs.audio);
        data[id] = { library, audio };
        toLocal[id] = changedIds(mine.library, library);
        if (toLocal[id].length > 0 || !sameAudio(audio, mine.audio)) localChanged = true;
        if (changedIds(theirs.library, library).length > 0 || !sameAudio(audio, theirs.audio)) toRemote = true;
    }
    return {
        snapshot: { format: FORMAT, version: VERSION, updatedAt: new Date(now).toISOString(), profiles: { list, deleted }, data },
        toLocal,
        localChanged,
        toRemote,
    };
};

/** Grava itens no balde em que já estavam; os novos vão para "library" (o core reorganiza). */
const applyLibrary = (storage, library, ids) => {
    if (!ids || ids.length === 0) return 0;
    const recent = readBucket(storage, RECENT_KEY);
    const bucket = readBucket(storage, LIBRARY_KEY);
    // o balde guarda o dono (uid): o novo segue o do outro balde
    if (!storage.getItem(LIBRARY_KEY)) bucket.uid = recent.uid ?? null;
    let changed = 0;
    for (const id of ids) {
        const item = library[id];
        if (!item) continue;
        if (recent.items[id]) recent.items[id] = item;
        else bucket.items[id] = item;
        changed++;
    }
    if (changed > 0) {
        storage.setItem(RECENT_KEY, JSON.stringify(recent));
        storage.setItem(LIBRARY_KEY, JSON.stringify(bucket));
    }
    return changed;
};

/**
 * Grava nesta TV o que veio da nuvem — o perfil em uso só ANTES de o core iniciar (ele lê o
 * localStorage na abertura e reescreve a biblioteca inteira ao salvar).
 * @param {{ includeActive?: boolean }} options includeActive=false: só a lista de perfis e os perfis
 *   guardados (pode rodar com o core aberto)
 * @returns {number} quantos itens do perfil EM USO mudaram (se > 0, o app recarrega)
 */
const applyToStorage = (storage, snapshot, toLocal, { includeActive = true } = {}) => {
    const current = readProfiles(storage);
    const list = snapshot.profiles.list;
    const active = list.some((profile) => profile.id === current.active) ? current.active : (list[0] && list[0].id) || MAIN.id;
    writeProfiles(storage, { active, list, deleted: snapshot.profiles.deleted });
    for (const id of snapshot.profiles.deleted) {
        try {
            storage.removeItem(slotKey(id));
        } catch (_) {
            // storage sem removeItem (testes)
        }
    }
    let changed = 0;
    for (const { id } of list) {
        const data = snapshot.data[id];
        if (!data) continue;
        if (id === active) {
            // o áudio não é do core: entra já (junto com o que foi escolhido durante a consulta)
            const audio = mergeAudio(readAudio(storage), data.audio);
            if (!sameAudio(readAudio(storage), audio)) storage.setItem(AUDIO_KEY, JSON.stringify(audio));
            if (!includeActive) continue; // com o core rodando, a biblioteca em uso fica para a próxima abertura
            changed += applyLibrary(storage, data.library, toLocal && toLocal[id]);
        } else {
            writeSlot(storage, id, data);
        }
    }
    return changed;
};

/** Impressão digital barata para saber se algo mudou desde o último envio. */
const fingerprint = (snapshot) => {
    let hash = 0;
    const text = JSON.stringify([snapshot.profiles, snapshot.data]);
    for (let index = 0; index < text.length; index++) hash = (hash * 31 + text.charCodeAt(index)) | 0;
    return `${text.length}:${hash}`;
};

module.exports = {
    RECENT_KEY, LIBRARY_KEY, AUDIO_KEY, PROFILES_KEY, MAIN,
    mergeLibraries, readLocalLibrary, readAudio, readBucket, readProfiles, writeProfiles, readSlot, writeSlot, slotKey,
    buildSnapshot, parseSnapshot, readRemote, mergeSnapshots, applyToStorage, fingerprint,
};
