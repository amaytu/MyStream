// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Perfil infantil: só aparece o que é feito para criança ou para ver em família.
//
// Os gêneros do Cinemeta não servem: "Toy Story", "Rick and Morty" e "Festa da Salsicha" têm os
// mesmos (Animation, Adventure, Comedy). Os do TMDB separam: ele tem "Família" e, nas séries,
// "Kids". A resposta é a mesma do nome em português (services/PtBr), então não custa um pedido a
// mais. Na dúvida (título sem gênero, serviço fora do ar), esconde.

const { listProfiles } = require('../Profiles');
const { supports, loadPt } = require('../PtBr');

const STORAGE_KEY = 'mystream.kids';
const MAX_ENTRIES = 1500;
const SAVE_DELAY_MS = 2000;

const FAMILY = /^(fam[ií]lia|family)$/i;
const KIDS = /^kids$/i;
const ANIMATION = /^(anima[cç][aã]o|animation)$/i;
const NOT_FOR_KIDS = /terror|horror|crime|thriller|guerra|war/i;

/**
 * @param {string} type 'movie' | 'series'
 * @param {string[]} genres gêneros do TMDB
 */
const isChildFriendly = (type, genres) => {
    const list = Array.isArray(genres) ? genres.filter((genre) => typeof genre === 'string') : [];
    const has = (pattern) => list.some((genre) => pattern.test(genre));
    if (has(NOT_FOR_KIDS)) return false;
    if (type === 'movie') return has(FAMILY);
    // "Família" sozinho, em série, traz comédia de adulto (Frasier, The Nanny)
    return has(KIDS) || (has(ANIMATION) && has(FAMILY));
};

/** O perfil em uso é infantil? */
const isKidsProfile = (storage) => {
    try {
        const { active, list } = listProfiles(storage);
        return list.some((profile) => profile.id === active && profile.kids === true);
    } catch (_) {
        return false;
    }
};

const defaultStorage = () => {
    try {
        return globalThis.localStorage || null;
    } catch (_) {
        return null;
    }
};

let known = null; // Map "tipo:id" → boolean
let saveTimer = null;

const loadKnown = () => {
    if (known !== null) return known;
    known = new Map();
    try {
        const storage = defaultStorage();
        const parsed = storage ? JSON.parse(storage.getItem(STORAGE_KEY)) : null;
        Object.keys(parsed || {}).forEach((key) => known.set(key, parsed[key] === 1));
    } catch (_) {
        // guardado estragado: confere de novo
    }
    return known;
};

const rememberKids = (type, id, friendly) => {
    loadKnown().set(`${type}:${id}`, friendly);
    if (saveTimer !== null) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        try {
            const storage = defaultStorage();
            const entries = [...loadKnown()].slice(-MAX_ENTRIES).map(([key, value]) => [key, value ? 1 : 0]);
            if (storage) storage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
        } catch (_) {
            // sem espaço: fica só na memória
        }
    }, SAVE_DELAY_MS);
    // nos testes (Node) o relógio não pode segurar o processo aberto
    if (typeof saveTimer === 'object' && typeof saveTimer.unref === 'function') saveTimer.unref();
};

/** true/false já conferido; undefined = falta conferir. O TMDB não conhece os animes do Kitsu. */
const cachedKids = (type, id) => (supports(type, id) ? loadKnown().get(`${type}:${id}`) : false);

/** @returns {Promise<boolean>} dá para mostrar no perfil infantil? */
const loadKids = async (type, id, options) => {
    const hit = cachedKids(type, id);
    if (hit !== undefined) return hit;
    const pt = await loadPt(type, id, options);
    if (pt === null) return false; // sem resposta: não mostra, mas pergunta de novo na próxima tela
    const friendly = isChildFriendly(type, pt.genres);
    rememberKids(type, id, friendly);
    return friendly;
};

/** Só para os testes: esquece o que está na memória. */
const resetForTests = () => {
    known = null;
    if (saveTimer !== null) clearTimeout(saveTimer);
    saveTimer = null;
};

module.exports = { isChildFriendly, isKidsProfile, cachedKids, loadKids, rememberKids, resetForTests };
