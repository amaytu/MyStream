// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Addons com cota pequena de consultas.
//
// O Brazuca Torrents, a fonte de dublados, responde no máximo 5 listas de fontes por dia para
// cada casa (cabeçalho X-RateLimit-Limit: 5, janela de 24 h). Depois disso só responde
// "429 Too Many Requests" até o dia seguinte. As consultas de fundo do app (Top 10, com até 30
// títulos por fileira; selo dub/leg dos cartões; fonte do próximo episódio) gastavam essa cota em
// segundos, logo na abertura, e o episódio que a pessoa abria ficava sem opção dublada.
//
// Regra: consulta de fundo não usa addon de cota pequena. A cota fica para o pedido do core,
// quando a pessoa abre um episódio. O PC Boost também fica de fora: ele repassa a consulta aos
// mesmos addons, do mesmo endereço de internet. O FrostStream (conta pessoal) também: ele responde
// 403 "Acesso permanentemente bloqueado" a parte das consultas em série (dez/2026), e a conferência
// dos cartões são centenas. Um addon que responde 429 a uma consulta de fundo sai delas por 12 h.
// O HdHub fica de fora por ser mantido por doações e às vezes levar 8 s: ele nunca tem dublado, e
// para o selo "legendado" os torrents já bastam.

const { ADDON_ID: HDHUB } = require('./hdHub');

const STORAGE_KEY = 'mystream.limitedAddons';
const PAUSE_MS = 12 * 60 * 60 * 1000;
// ids de manifesto com cota pequena, ou que bloqueiam quem consulta muito
const SMALL_QUOTA = ['com.stremio.brazuca.addon', 'com.froststream', HDHUB];
// pergunta aos addons acima pelo mesmo endereço de internet
const FORWARDS = ['community.mystream.boost'];

const defaultStorage = () => {
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch (_) {
        return null;
    }
};

// id do manifesto (como o core entrega: addon.manifest.id; o selo manda { id } direto) ou a origem
const keyOf = (addon) => {
    if (!addon) return null;
    const id = (addon.manifest && addon.manifest.id) || addon.id;
    if (typeof id === 'string' && id.length > 0) return id;
    try {
        return new URL(addon.transportUrl).origin;
    } catch (_) {
        return null;
    }
};

const readPaused = (storage) => {
    try {
        const parsed = JSON.parse(storage.getItem(STORAGE_KEY));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
};

/** Consultas de fundo devem deixar este addon de fora? */
const skipInBackground = (addon, { storage = defaultStorage(), now = Date.now() } = {}) => {
    const key = keyOf(addon);
    if (key === null) return false;
    if (SMALL_QUOTA.includes(key) || FORWARDS.includes(key)) return true;
    if (storage === null) return false;
    const at = readPaused(storage)[key];
    return typeof at === 'number' && now >= at && now - at < PAUSE_MS;
};

/** Uma consulta de fundo levou 429: o addon sai delas por 12 h. */
const pauseAddon = (addon, { storage = defaultStorage(), now = Date.now() } = {}) => {
    const key = keyOf(addon);
    if (key === null || storage === null) return;
    try {
        const paused = readPaused(storage);
        Object.keys(paused).forEach((old) => {
            if (!(typeof paused[old] === 'number' && now - paused[old] < PAUSE_MS)) delete paused[old];
        });
        paused[key] = now;
        storage.setItem(STORAGE_KEY, JSON.stringify(paused));
    } catch (_) {
        // sem storage: a pausa vale só até a próxima consulta
    }
};

/** Addons que uma consulta de fundo pode usar. */
const backgroundAddons = (addons, options) => (Array.isArray(addons) ? addons : [])
    .filter((addon) => !skipInBackground(addon, options));

module.exports = { skipInBackground, pauseAddon, backgroundAddons, SMALL_QUOTA };
