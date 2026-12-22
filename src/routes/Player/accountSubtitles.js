// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Legendas do Brasil do Legendas.net e do SubSource, com a conta guardada nesta TV (Ajustes).
// O app nativo procura e baixa: aqui só chegam a versão e um endereço interno (mystream-sub://),
// que o player sabe abrir. Senha, token e chave nunca passam pela página.

// o nativo responde em até 4,2 s; o resto é folga
const TIMEOUT_MS = 4600;
const EVENT = 'mystream-account-subtitles';
const ACCOUNT_URL = /^mystream-sub:\/\/(legendas|subsource)\//;

let lastRequest = 0;

const isAccountSubtitle = (subtitle) => Boolean(subtitle) && ACCOUNT_URL.test(String(subtitle.url || ''));

/** No formato dos addons de legenda, para entrar na mesma ordenação. As para surdos por último. */
const toSubtitles = (items) => (Array.isArray(items) ? items : [])
    .filter(isAccountSubtitle)
    .map((item, index) => ({ item, index }))
    .sort((a, b) => Number(a.item.hi === true) - Number(b.item.hi === true) || a.index - b.index)
    .map(({ item }) => ({ id: item.url, url: item.url, lang: 'pob', movieReleaseName: typeof item.release === 'string' ? item.release : '' }));

/** Alguma conta de legenda ligada nesta TV? */
const hasAccounts = (target = typeof window === 'undefined' ? null : window) => {
    const bridge = target && target.MyStreamTV;
    if (!bridge || typeof bridge.subtitleAccounts !== 'function') return false;
    try {
        const status = JSON.parse(bridge.subtitleAccounts());
        return Object.values(status).some((site) => site && site.state === 'on' && site.limited !== true);
    } catch (_) {
        return false;
    }
};

/** Procura nas contas ligadas. Nunca falha: sem app da TV, sem conta ou sem resposta, []. */
const searchAccountSubtitles = (videoId, target = typeof window === 'undefined' ? null : window) => new Promise((resolve) => {
    const bridge = target && target.MyStreamTV;
    if (!bridge || typeof bridge.searchAccountSubtitles !== 'function' || !/^tt\d+(:\d+:\d+)?$/.test(String(videoId))) {
        resolve([]);
        return;
    }
    const requestId = ++lastRequest;
    const finish = (items) => {
        clearTimeout(timer);
        target.removeEventListener(EVENT, onAnswer);
        resolve(toSubtitles(items));
    };
    const onAnswer = (event) => {
        if (event.detail && event.detail.requestId === requestId) finish(event.detail.subtitles);
    };
    const timer = setTimeout(() => finish([]), TIMEOUT_MS);
    target.addEventListener(EVENT, onAnswer);
    try {
        bridge.searchAccountSubtitles(requestId, videoId);
    } catch (_) {
        finish([]);
    }
});

module.exports = { searchAccountSubtitles, hasAccounts, isAccountSubtitle, toSubtitles };
