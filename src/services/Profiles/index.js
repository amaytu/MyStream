// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Perfis ("Quem está assistindo?"): cada pessoa da casa tem o próprio Continuar assistindo,
// progresso, vistos, Assistir mais tarde e escolhas Dublado/Legendado.
//
// O core só conhece UMA biblioteca (chaves library_recent/library do localStorage). Então o
// perfil em uso mora nessas chaves e os outros ficam guardados em mystream.profile.<id>. Trocar
// de perfil = marcar a troca e recarregar; na abertura, ANTES do core iniciar, os dados trocam de
// lugar (applyPendingSwitch). Assim o core nunca vê duas bibliotecas misturadas.

const {
    RECENT_KEY, LIBRARY_KEY, AUDIO_KEY, PROFILES_KEY, MAIN,
    readLocalLibrary, readAudio, readBucket, readProfiles, writeProfiles, readSlot, writeSlot, slotKey,
} = require('../GoogleSync/snapshot');

const PENDING_KEY = 'mystream.profiles.pending';
const CHOSEN_KEY = 'mystream.profiles.chosen'; // sessionStorage: já escolheu nesta abertura
const MAX_PROFILES = 5;
const COLORS = ['#7B61FF', '#FF6B4A', '#2BB673', '#F5B400', '#2F8CFF', '#E0457B'];

const defaultStorage = () => {
    try {
        return globalThis.localStorage || null;
    } catch (_) {
        return null;
    }
};

const listProfiles = (storage = defaultStorage()) => (storage ? readProfiles(storage) : { active: MAIN.id, list: [{ ...MAIN }], deleted: [] });

/** Garante que existe pelo menos o perfil principal (com o nome da conta, se houver). */
const ensureProfiles = (name, storage = defaultStorage()) => {
    if (!storage) return listProfiles(storage);
    const exists = storage.getItem('mystream.profiles') !== null;
    const state = readProfiles(storage);
    if (!exists) {
        state.list = [{ ...MAIN, name: (name || '').trim() || MAIN.name }];
        writeProfiles(storage, state);
    }
    return state;
};

const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// o teclado da TV digita em minúsculas: "ana maria" → "Ana Maria"
const cleanName = (name) => String(name || '').trim().replace(/\s+/g, ' ').slice(0, 20).replace(/(^|\s)(\S)/g, (_, space, letter) => space + letter.toUpperCase());

/**
 * Foto do perfil: imagem de um filme/série (pôster do Cinemeta, recortado no quadrado) ou nada
 * (a inicial sobre a cor do perfil). Só aceita https, para não guardar lixo vindo da nuvem.
 * @returns {{ url: string, title: string }|null}
 */
const cleanAvatar = (avatar) => {
    if (!avatar || typeof avatar !== 'object' || typeof avatar.url !== 'string' || !/^https:\/\//.test(avatar.url)) return null;
    return { url: avatar.url.slice(0, 500), title: String(avatar.title || '').slice(0, 80) };
};

/** Uma foto sorteada da galeria (que não esteja em uso por outro perfil, se der). */
const randomAvatar = (gallery, profiles = [], random = Math.random) => {
    const options = (Array.isArray(gallery) ? gallery : []).map(cleanAvatar).filter(Boolean);
    if (options.length === 0) return null;
    const used = new Set(profiles.map((profile) => profile.avatar && profile.avatar.url));
    const free = options.filter((option) => !used.has(option.url));
    const pool = free.length > 0 ? free : options;
    return pool[Math.floor(random() * pool.length) % pool.length];
};

/**
 * @param {string} name
 * @param {Storage|null} [storage]
 * @param {{ avatar?: { url: string, title?: string }|null, kids?: boolean }} [options] kids: perfil infantil (services/Kids)
 * @returns {string|null} id do perfil novo (null se o nome for vazio ou já houver 5)
 */
const createProfile = (name, storage = defaultStorage(), { avatar = null, kids = false } = {}) => {
    const clean = cleanName(name);
    if (!storage || clean.length === 0) return null;
    const state = readProfiles(storage);
    if (state.list.length >= MAX_PROFILES) return null;
    const used = new Set(state.list.map((profile) => profile.color));
    const color = COLORS.find((value) => !used.has(value)) || COLORS[state.list.length % COLORS.length];
    const id = newId();
    const now = new Date().toISOString();
    const photo = cleanAvatar(avatar);
    state.list = [...state.list, { id, name: clean, color, ...(photo ? { avatar: photo } : {}), ...(kids ? { kids: true } : {}), createdAt: now, updatedAt: now }];
    writeProfiles(storage, state);
    writeSlot(storage, id, { library: {}, audio: { last: null, titles: {} } });
    return id;
};

/**
 * Edita nome, foto (avatar: null volta para a inicial) e/ou o modo infantil. A edição chega às outras TVs: na
 * sincronização, vale a versão do perfil com o updatedAt mais novo.
 * @param {{ name?: string, avatar?: { url: string, title?: string }|null, kids?: boolean }} changes
 * @returns {boolean} mudou algo
 */
const updateProfile = (id, changes = {}, storage = defaultStorage(), now = Date.now()) => {
    if (!storage) return false;
    const state = readProfiles(storage);
    const index = state.list.findIndex((profile) => profile.id === id);
    if (index < 0) return false;
    const current = state.list[index];
    const next = { ...current };
    if (changes.name !== undefined) {
        const clean = cleanName(changes.name);
        if (clean.length === 0) return false;
        next.name = clean;
    }
    if (changes.avatar !== undefined) {
        const photo = cleanAvatar(changes.avatar);
        if (photo) next.avatar = photo;
        else delete next.avatar;
    }
    if (changes.kids !== undefined) {
        if (changes.kids) next.kids = true;
        else delete next.kids;
    }
    if (next.name === current.name && (next.kids === true) === (current.kids === true) && JSON.stringify(next.avatar) === JSON.stringify(current.avatar)) return false;
    next.updatedAt = new Date(now).toISOString();
    state.list = state.list.map((profile, position) => (position === index ? next : profile));
    writeProfiles(storage, state);
    return true;
};

/** Exclui um perfil que não está em uso (o histórico dele vai junto; a exclusão sincroniza). */
const deleteProfile = (id, storage = defaultStorage()) => {
    if (!storage) return false;
    const state = readProfiles(storage);
    if (id === state.active || state.list.length <= 1 || !state.list.some((profile) => profile.id === id)) return false;
    state.list = state.list.filter((profile) => profile.id !== id);
    state.deleted = [...new Set([...state.deleted, id])];
    writeProfiles(storage, state);
    try {
        storage.removeItem(slotKey(id));
    } catch (_) {
        // sem removeItem
    }
    return true;
};

/** Marca a troca de perfil. @returns {boolean} true se precisa recarregar o app */
const requestSwitch = (id, storage = defaultStorage()) => {
    if (!storage) return false;
    const state = readProfiles(storage);
    if (id === state.active || !state.list.some((profile) => profile.id === id)) return false;
    storage.setItem(PENDING_KEY, id);
    return true;
};

/**
 * Na abertura, antes do core: guarda a biblioteca do perfil que estava em uso e coloca a do
 * perfil escolhido nas chaves do core.
 * @returns {boolean} houve troca
 */
const applyPendingSwitch = (storage = defaultStorage()) => {
    if (!storage) return false;
    const target = storage.getItem(PENDING_KEY);
    if (!target) return false;
    storage.removeItem(PENDING_KEY);
    const state = readProfiles(storage);
    if (target === state.active || !state.list.some((profile) => profile.id === target)) return false;
    const touched = [slotKey(state.active), RECENT_KEY, LIBRARY_KEY, AUDIO_KEY, PROFILES_KEY];
    const before = touched.map((key) => [key, storage.getItem(key)]);
    try {
        writeSlot(storage, state.active, { library: readLocalLibrary(storage), audio: readAudio(storage) });
        const next = readSlot(storage, target);
        const uid = readBucket(storage, RECENT_KEY).uid ?? null;
        storage.setItem(RECENT_KEY, JSON.stringify({ uid, items: {} }));
        storage.setItem(LIBRARY_KEY, JSON.stringify({ uid, items: next.library }));
        storage.setItem(AUDIO_KEY, JSON.stringify(next.audio));
        writeProfiles(storage, { ...state, active: target });
        return true;
    } catch (error) {
        // armazenamento cheio: volta tudo como estava e abre no perfil de antes. Primeiro libera
        // espaço, depois regrava (nunca mistura as bibliotecas de dois perfis)
        console.warn('[Profiles] troca de perfil:', error.message);
        before.forEach(([key]) => storage.removeItem(key));
        before.forEach(([key, value]) => {
            if (value !== null) storage.setItem(key, value);
        });
        return false;
    }
};

const chosenThisLaunch = () => {
    try {
        return globalThis.sessionStorage.getItem(CHOSEN_KEY) === '1';
    } catch (_) {
        return false;
    }
};

const markChosen = (value = true) => {
    try {
        if (value) globalThis.sessionStorage.setItem(CHOSEN_KEY, '1');
        else globalThis.sessionStorage.removeItem(CHOSEN_KEY);
    } catch (_) {
        // sem sessionStorage: pergunta de novo
    }
};

const initialOf = (name) => (String(name || '?').trim().charAt(0) || '?').toUpperCase();

module.exports = {
    MAX_PROFILES, COLORS,
    listProfiles, ensureProfiles, createProfile, updateProfile, deleteProfile, cleanName, cleanAvatar, randomAvatar, requestSwitch, applyPendingSwitch,
    chosenThisLaunch, markChosen, initialOf,
};
