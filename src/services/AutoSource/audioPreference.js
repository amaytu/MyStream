// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Lembra se o usuário prefere Dublado ou Legendado, por título (série/filme) e no geral.
// O título herda a última escolha geral até o usuário escolher algo específico para ele.

const KEY = 'mystream.audioPreference';
const MAX_TITLES = 200; // evita crescer sem limite no localStorage da TV

const isAudio = (value) => value === 'dub' || value === 'sub';

const read = (storage) => {
    try {
        const parsed = JSON.parse(storage.getItem(KEY));
        if (parsed && typeof parsed === 'object' && parsed.titles && typeof parsed.titles === 'object') {
            return parsed;
        }
    } catch (_) {
        // storage indisponível ou corrompido: usa o padrão
    }
    return { last: null, titles: {} };
};

const defaultStorage = () => {
    try {
        return globalThis.localStorage || null;
    } catch (_) {
        return null;
    }
};

const getAudioPreference = (titleId, storage = defaultStorage()) => {
    if (!storage) return 'dub';
    const data = read(storage);
    if (typeof titleId === 'string' && isAudio(data.titles[titleId])) return data.titles[titleId];
    return isAudio(data.last) ? data.last : 'dub';
};

// O usuário já escolheu Dublado/Legendado para este título (não só herdou a escolha geral)?
// Série/anime com escolha feita: abrir um episódio já começa a tocar nesse áudio.
const hasAudioChoice = (titleId, storage = defaultStorage()) => {
    if (!storage || typeof titleId !== 'string') return false;
    return isAudio(read(storage).titles[titleId]);
};

// As datas (lastAt/at/clearedAt) servem à sincronização entre TVs: vale a escolha mais nova.
const setAudioPreference = (titleId, audio, storage = defaultStorage(), now = Date.now()) => {
    if (!storage || !isAudio(audio)) return;
    const data = read(storage);
    data.last = audio;
    data.lastAt = now;
    if (typeof titleId === 'string') {
        delete data.titles[titleId]; // reinsere no fim: a ordem das chaves marca o mais recente
        data.titles[titleId] = audio;
        data.at = { ...data.at, [titleId]: now };
        const ids = Object.keys(data.titles);
        ids.slice(0, Math.max(0, ids.length - MAX_TITLES)).forEach((id) => {
            delete data.titles[id];
            delete data.at[id];
        });
    }
    try {
        storage.setItem(KEY, JSON.stringify(data));
    } catch (_) {
        // sem espaço ou bloqueado: a escolha vale só nesta sessão
    }
};

/** Ajustes: apaga as escolhas por série (o áudio padrão continua). */
const clearTitleChoices = (storage = defaultStorage(), now = Date.now()) => {
    if (!storage) return;
    const data = read(storage);
    try {
        storage.setItem(KEY, JSON.stringify({ last: data.last, ...(data.lastAt ? { lastAt: data.lastAt } : {}), titles: {}, clearedAt: now }));
    } catch (_) {
        // storage bloqueado
    }
};

module.exports = { getAudioPreference, setAudioPreference, hasAudioChoice, clearTitleChoices };
