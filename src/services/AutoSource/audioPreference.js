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

const setAudioPreference = (titleId, audio, storage = defaultStorage()) => {
    if (!storage || !isAudio(audio)) return;
    const data = read(storage);
    data.last = audio;
    if (typeof titleId === 'string') {
        delete data.titles[titleId]; // reinsere no fim: a ordem das chaves marca o mais recente
        data.titles[titleId] = audio;
        const ids = Object.keys(data.titles);
        ids.slice(0, Math.max(0, ids.length - MAX_TITLES)).forEach((id) => delete data.titles[id]);
    }
    try {
        storage.setItem(KEY, JSON.stringify(data));
    } catch (_) {
        // sem espaço ou bloqueado: a escolha vale só nesta sessão
    }
};

module.exports = { getAudioPreference, setAudioPreference };
