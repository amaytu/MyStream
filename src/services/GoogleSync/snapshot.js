// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Sincronização pela conta Google: o que vai para a nuvem e como juntar duas cópias.
// Puro (sem DOM nem rede): testado em tests/googleSync.spec.js.
//
// O que é sincronizado:
//   - a biblioteca do core (localStorage "library_recent" + "library"): Continuar assistindo,
//     progresso de cada filme/episódio, vistos e "Assistir mais tarde";
//   - a escolha Dublado/Legendado por título (mystream.audioPreference).
//
// Regra de junção: item a item, vale o que foi alterado por último (_mtime do core). Apagar um
// item também é uma alteração (o core marca removed: true e atualiza o _mtime), então remoções
// também se propagam.

const RECENT_KEY = 'library_recent';
const LIBRARY_KEY = 'library';
const AUDIO_KEY = 'mystream.audioPreference';
const FORMAT = 'mystream-sync';
const VERSION = 1;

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
    const merged = { ...a };
    for (const [id, item] of Object.entries(b || {})) {
        if (!item || typeof item !== 'object') continue;
        if (!merged[id] || mtime(item) > mtime(merged[id])) merged[id] = item;
    }
    return merged;
};

/** Biblioteca local inteira (os dois baldes do core). */
const readLocalLibrary = (storage) => mergeLibraries(readBucket(storage, LIBRARY_KEY).items, readBucket(storage, RECENT_KEY).items);

const readAudio = (storage) => {
    const audio = parseJson(storage.getItem(AUDIO_KEY));
    return audio && typeof audio === 'object' && audio.titles && typeof audio.titles === 'object' ?
        audio :
        { last: null, titles: {} };
};

/** Escolhas de áudio: junta os títulos; em conflito vale a desta TV. */
const mergeAudio = (local, remote) => ({
    last: local.last || remote.last || null,
    titles: { ...(remote.titles || {}), ...(local.titles || {}) },
});

const buildSnapshot = (storage, now = Date.now()) => ({
    format: FORMAT,
    version: VERSION,
    updatedAt: new Date(now).toISOString(),
    library: readLocalLibrary(storage),
    audio: readAudio(storage),
});

const parseSnapshot = (text) => {
    const data = parseJson(text);
    if (!data || data.format !== FORMAT || typeof data.library !== 'object' || data.library === null) return null;
    return { ...data, audio: data.audio && typeof data.audio === 'object' ? data.audio : { last: null, titles: {} } };
};

const sameItem = (a, b) => mtime(a) === mtime(b) && JSON.stringify(a) === JSON.stringify(b);

/**
 * Junta a cópia desta TV com a da nuvem.
 * @returns {{ snapshot, toLocal: string[], toRemote: boolean }}
 *   toLocal: itens em que a nuvem está mais nova (precisam entrar nesta TV)
 *   toRemote: a nuvem está desatualizada (precisa enviar)
 */
const mergeSnapshots = (local, remote, now = Date.now()) => {
    if (!remote) return { snapshot: local, toLocal: [], toRemote: true };
    const library = mergeLibraries(local.library, remote.library);
    const audio = mergeAudio(local.audio, remote.audio);
    const toLocal = Object.keys(library).filter((id) => !local.library[id] || !sameItem(local.library[id], library[id]));
    const toRemote = Object.keys(library).some((id) => !remote.library[id] || !sameItem(remote.library[id], library[id])) ||
        JSON.stringify(audio) !== JSON.stringify(mergeAudio(remote.audio, {}));
    return {
        snapshot: { format: FORMAT, version: VERSION, updatedAt: new Date(now).toISOString(), library, audio },
        toLocal,
        toRemote,
    };
};

/**
 * Grava nesta TV os itens que vieram da nuvem — ANTES de o core iniciar (ele lê o localStorage
 * só na abertura). Cada item fica no balde em que já estava; os novos vão para "library" (o core
 * junta os baldes pelo _mtime ao carregar e reorganiza os recentes sozinho).
 * @returns {number} quantos itens mudaram
 */
const applyToStorage = (storage, snapshot, ids) => {
    let changed = 0;
    if (ids && ids.length > 0) {
        const recent = readBucket(storage, RECENT_KEY);
        const library = readBucket(storage, LIBRARY_KEY);
        // o balde guarda o dono (uid): o novo segue o do outro balde
        if (!storage.getItem(LIBRARY_KEY)) library.uid = recent.uid ?? null;
        for (const id of ids) {
            const item = snapshot.library[id];
            if (!item) continue;
            if (recent.items[id]) recent.items[id] = item;
            else library.items[id] = item;
            changed++;
        }
        if (changed > 0) {
            storage.setItem(RECENT_KEY, JSON.stringify(recent));
            storage.setItem(LIBRARY_KEY, JSON.stringify(library));
        }
    }
    if (JSON.stringify(readAudio(storage)) !== JSON.stringify(snapshot.audio)) {
        storage.setItem(AUDIO_KEY, JSON.stringify(snapshot.audio));
    }
    return changed;
};

/** Impressão digital barata para saber se algo mudou desde o último envio. */
const fingerprint = (snapshot) => {
    let hash = 0;
    const text = JSON.stringify([snapshot.library, snapshot.audio]);
    for (let index = 0; index < text.length; index++) hash = (hash * 31 + text.charCodeAt(index)) | 0;
    return `${text.length}:${hash}`;
};

module.exports = {
    RECENT_KEY, LIBRARY_KEY, AUDIO_KEY,
    mergeLibraries, readLocalLibrary, buildSnapshot, parseSnapshot, mergeSnapshots, applyToStorage, fingerprint,
};
