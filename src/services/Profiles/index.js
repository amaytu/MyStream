// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Perfis ("Quem está assistindo?"): cada pessoa da casa tem o próprio Continuar assistindo,
// progresso, vistos, Assistir mais tarde e escolhas Dublado/Legendado.
//
// O core só conhece UMA biblioteca (chaves library_recent/library do localStorage). Então o
// perfil em uso mora nessas chaves e os outros ficam guardados em mystream.profile.<id>. Trocar
// de perfil = marcar a troca e recarregar; na abertura, ANTES do core iniciar, os dados trocam de
// lugar (applyPendingSwitch). Assim o core nunca vê duas bibliotecas misturadas.

const {
    RECENT_KEY, LIBRARY_KEY, AUDIO_KEY, MAIN,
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

/** @returns {string|null} id do perfil novo (null se o nome for vazio ou já houver 5) */
const createProfile = (name, storage = defaultStorage()) => {
    // o teclado da TV digita em minúsculas: "ana maria" → "Ana Maria"
    const clean = String(name || '').trim().slice(0, 20).replace(/(^|\s)(\S)/g, (_, space, letter) => space + letter.toUpperCase());
    if (!storage || clean.length === 0) return null;
    const state = readProfiles(storage);
    if (state.list.length >= MAX_PROFILES) return null;
    const used = new Set(state.list.map((profile) => profile.color));
    const color = COLORS.find((value) => !used.has(value)) || COLORS[state.list.length % COLORS.length];
    const id = newId();
    state.list = [...state.list, { id, name: clean, color, createdAt: new Date().toISOString() }];
    writeProfiles(storage, state);
    writeSlot(storage, id, { library: {}, audio: { last: null, titles: {} } });
    return id;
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
    writeSlot(storage, state.active, { library: readLocalLibrary(storage), audio: readAudio(storage) });
    const next = readSlot(storage, target);
    const uid = readBucket(storage, RECENT_KEY).uid ?? null;
    storage.setItem(RECENT_KEY, JSON.stringify({ uid, items: {} }));
    storage.setItem(LIBRARY_KEY, JSON.stringify({ uid, items: next.library }));
    storage.setItem(AUDIO_KEY, JSON.stringify(next.audio));
    writeProfiles(storage, { ...state, active: target });
    return true;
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
    listProfiles, ensureProfiles, createProfile, deleteProfile, requestSwitch, applyPendingSwitch,
    chosenThisLaunch, markChosen, initialOf,
};
