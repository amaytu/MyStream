// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Preferências da tela Ajustes que mudam a escolha da fonte.

const QUALITY_KEY = 'mystream.maxQuality';
const QUALITIES = ['auto', '1080', '720'];

const storage = () => {
    try {
        return globalThis.localStorage || null;
    } catch (_) {
        return null;
    }
};

/** 'auto' (o que a TV aguenta) | '1080' | '720' */
const getMaxQuality = (store = storage()) => {
    try {
        const value = store ? store.getItem(QUALITY_KEY) : null;
        return QUALITIES.includes(value) ? value : 'auto';
    } catch (_) {
        return 'auto';
    }
};

const setMaxQuality = (value, store = storage()) => {
    if (!QUALITIES.includes(value) || !store) return;
    try {
        store.setItem(QUALITY_KEY, value);
    } catch (_) {
        // sem storage: vale só nesta sessão
    }
};

/** Resolução máxima efetiva: o menor entre o que a TV aguenta e o limite escolhido. */
const capResolution = (deviceMax, quality) => (quality === 'auto' ? deviceMax : Math.min(deviceMax, Number(quality)));

module.exports = { getMaxQuality, setMaxQuality, capResolution, QUALITIES };
