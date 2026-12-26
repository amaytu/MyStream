// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Selo "dub" / "leg" / "dub/leg" nos cartões, e a regra de só mostrar o que dá para assistir em
// português (src/services/Watchable). Para saber, é preciso perguntar aos addons de
// conteúdo quais fontes existem — o que custa rede e CPU numa TV fraca. Por isso:
//   - quem chama pede aos poucos (o que está na tela e um pouco adiante);
//   - três consultas por vez, só com o controle parado, cada uma com limite de 6 s, num Web Worker;
//   - resultado guardado em memória e no localStorage (12 h a 7 dias, no máximo 1500 títulos);
//   - addons de cota pequena (Brazuca) ficam de fora: a cota é do episódio que a pessoa abre.

const { computeBadgeReport } = require('./compute');
const { backgroundAddons, pauseAddon } = require('../AutoSource/limitedAddons');
const { supportsSubtitles, subtitlesUrl } = require('../../routes/Player/subtitleMatch');
const { searchAccountSubtitles, hasAccounts } = require('../../routes/Player/accountSubtitles');

const STORAGE_KEY = 'mystream.audioBadges.v3';
// até a 1.5.0: "leg" valia com legenda de Portugal ou só pelo rótulo do FenixFlix
const OLD_STORAGE_KEYS = ['mystream.audioBadges', 'mystream.audioBadges.v2'];
const HOUR_MS = 60 * 60 * 1000;
// com as duas versões não há mais o que aparecer; com uma, a outra pode sair
const TTL_BOTH_MS = 7 * 24 * HOUR_MS;
const TTL_ONE_MS = 48 * HOUR_MS;
const TTL_NONE_MS = 12 * HOUR_MS;
const MAX_ENTRIES = 1500;
const SAVE_DELAY_MS = 1000;
// addon fora do ar: o selo do que respondeu vale por pouco tempo e não vai para o localStorage
const RETRY_FAILED_MS = 10 * 60 * 1000;
const CONCURRENCY = 3;
const ACCOUNT_INTERVAL_MS = 4000;
const MAX_ACCOUNT_QUEUE = 60;
// selos são "extra": só trabalham com o controle parado, para não disputar CPU com a navegação
const IDLE_AFTER_KEY_MS = 700;

// ---------- funções puras ----------

const resourceFor = (manifest, name) => (manifest && Array.isArray(manifest.resources) ? manifest.resources : [])
    .map((resource) => (typeof resource === 'string' ? { name: resource } : resource))
    .find((resource) => resource && resource.name === name) || null;

const supports = (manifest, name, type, id) => {
    const resource = resourceFor(manifest, name);
    if (resource === null) return false;
    const types = resource.types || manifest.types || [];
    if (!types.includes(type)) return false;
    const prefixes = resource.idPrefixes || manifest.idPrefixes;
    return !Array.isArray(prefixes) || prefixes.some((prefix) => id.startsWith(prefix));
};

/** O addon responde streams para este tipo/id? (segue types/idPrefixes do manifesto) */
const supportsStreams = (manifest, type, id) => supports(manifest, 'stream', type, id);

const resourceUrl = (transportUrl, name, type, id) => (
    `${transportUrl.replace(/\/manifest\.json$/, '')}/${name}/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`
);

const streamUrl = (transportUrl, type, id) => resourceUrl(transportUrl, 'stream', type, id);

// Série: começa pelo 1º episódio; se ele não tem as duas versões, compute.js olha o mais recente,
// com a lista de episódios do Cinemeta (ou do Kitsu, para anime).
const seriesInfo = (addons, type, id) => {
    if (type !== 'series') return null;
    const source = (Array.isArray(addons) ? addons : []).find((addon) => addon && typeof addon.transportUrl === 'string' && supports(addon.manifest, 'meta', type, id));
    return source ? { videoId: streamIdFor(type, id), metaUrl: resourceUrl(source.transportUrl, 'meta', type, id) } : null;
};

const streamIdFor = (type, id) => {
    if (type !== 'series') return id;
    return id.startsWith('kitsu:') ? `${id}:1` : `${id}:1:1`;
};

// ---------- cache ----------

const memory = new Map(); // key -> { badge, until, unknown? }
let loadedFrom = null;
let saveTimer = null;

const storage = () => {
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch (_) {
        return null;
    }
};

// O localStorage é lido uma vez só: o filtro das telas pergunta por centenas de títulos.
const loadStored = () => {
    const target = storage();
    if (target === null || target === loadedFrom) return;
    loadedFrom = target;
    try {
        OLD_STORAGE_KEYS.forEach((key) => target.removeItem(key));
        const parsed = JSON.parse(target.getItem(STORAGE_KEY));
        Object.keys(parsed || {}).forEach((key) => {
            const { b, u } = parsed[key] || {};
            if (typeof u === 'number' && !memory.has(key)) memory.set(key, { badge: b ?? null, until: u, saved: true });
        });
    } catch (_) {
        // guardado estragado: calcula de novo
    }
};

const saveStored = () => {
    if (saveTimer !== null) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        const target = storage();
        if (target === null) return;
        const now = Date.now();
        const entries = [...memory].filter(([, entry]) => entry.saved && entry.until > now).slice(-MAX_ENTRIES);
        try {
            target.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries.map(([key, { badge, until }]) => [key, { b: badge, u: until }]))));
        } catch (_) {
            // sem espaço: fica só na memória
        }
    }, SAVE_DELAY_MS);
    // nos testes (Node) o relógio não pode segurar o processo aberto
    if (typeof saveTimer === 'object' && typeof saveTimer.unref === 'function') saveTimer.unref();
};

/** { badge, unknown } do que já foi conferido, ou null. unknown: sem versão achada, mas faltou resposta de addon. */
const cached = (key, now = Date.now()) => {
    loadStored();
    const entry = memory.get(key);
    if (entry === undefined) return null;
    if (now >= entry.until) {
        memory.delete(key);
        return null;
    }
    return { badge: entry.badge, unknown: entry.unknown === true };
};

// ---------- fila ----------

const pending = new Map(); // key -> Promise
const queue = [];
let running = 0;

let lastKeyAt = 0;
let idleTimer = null;
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('keydown', () => {
        lastKeyAt = Date.now();
    }, { capture: true, passive: true });
}

const next = () => {
    const wait = lastKeyAt + IDLE_AFTER_KEY_MS - Date.now();
    if (wait > 0 && queue.length > 0) {
        if (idleTimer === null) {
            idleTimer = setTimeout(() => {
                idleTimer = null;
                next();
            }, wait);
        }
        return;
    }
    while (running < CONCURRENCY && queue.length > 0) {
        const job = queue.shift();
        running++;
        job().finally(() => {
            running--;
            next();
        });
    }
};

// No app, o download + parse + cálculo roda num Web Worker (fora da thread da interface).
// Nos testes (sem Worker/COMMIT_HASH) roda direto.
let worker = null;
let workerJobs = 0;
const workerCallbacks = new Map();
const getWorker = () => {
    if (worker !== null) return worker;
    if (typeof Worker === 'undefined' || !process.env.COMMIT_HASH) return null;
    try {
        worker = new Worker(`${process.env.COMMIT_HASH}/scripts/badges-worker.js`);
        worker.addEventListener('message', (event) => {
            const { id, badge, limited, failed, unknown, missingSubtitles, missingId } = event.data || {};
            const callback = workerCallbacks.get(id);
            workerCallbacks.delete(id);
            if (callback) callback({ badge: badge ?? null, limited: Array.isArray(limited) ? limited : [], failed: failed === true, unknown: unknown === true, missingSubtitles: missingSubtitles === true, missingId });
        });
        // script não carregou ou o worker caiu: responde o que estava esperando (senão a fila de
        // selos parava para sempre) e cria outro na próxima
        worker.addEventListener('error', () => {
            worker.terminate();
            worker = null;
            const waiting = [...workerCallbacks.values()];
            workerCallbacks.clear();
            waiting.forEach((callback) => callback({ badge: null, limited: [], failed: true, unknown: true }));
        });
    } catch (_) {
        worker = null;
    }
    return worker;
};

// Endereço das legendas de um título em cada addon de legenda que o atende.
const subtitleUrlsFor = (addons, type, videoId) => (Array.isArray(addons) ? addons : [])
    .filter((addon) => supportsSubtitles(addon, type, videoId))
    .map((addon) => subtitlesUrl(addon.transportUrl, type, videoId, { filename: null, videoHash: null, videoSize: null }));

// Só falta a legenda: ela pode estar no Legendas.net ou no SubSource. As contas têm limite por
// minuto, que é do player, então é uma consulta a cada 4 s, fora da fila dos selos. Se achar, o
// título passa a aparecer da próxima vez que a tela abrir.
const accountQueue = [];
let accountTimer = null;
const nextAccount = () => {
    accountTimer = null;
    const job = accountQueue.shift();
    if (job === undefined) return;
    accountTimer = setTimeout(nextAccount, ACCOUNT_INTERVAL_MS);
    if (typeof accountTimer === 'object' && typeof accountTimer.unref === 'function') accountTimer.unref();
    job();
};
const tryAccounts = (key, videoId, searchAccounts) => {
    if (accountQueue.length >= MAX_ACCOUNT_QUEUE) return;
    accountQueue.push(async () => {
        const found = (await searchAccounts(videoId)).length > 0;
        const entry = memory.get(key);
        if (!found || entry === undefined) return;
        const badge = entry.badge === 'dub' ? 'dub/leg' : 'leg';
        memory.set(key, { ...entry, badge, until: Date.now() + (badge === 'leg' ? TTL_ONE_MS : TTL_BOTH_MS) });
        saveStored();
    });
    if (accountTimer === null) nextAccount();
};

// resolve com o relatório de compute.js
const runBadgeJob = (sources, subtitleUrls, series, fetchImpl) => {
    const target = fetchImpl === globalThis.fetch ? getWorker() : null;
    if (target === null) return computeBadgeReport(sources, fetchImpl, subtitleUrls, series);
    return new Promise((resolve) => {
        const id = ++workerJobs;
        workerCallbacks.set(id, resolve);
        target.postMessage({ id, sources, subtitleUrls, series });
    });
};

/**
 * Selo de um título. Resolve com 'dub' | 'leg' | 'dub/leg' | null.
 * @param {Array<{ transportUrl: string, manifest: object }>} addons addons instalados
 */
const requestBadge = (addons, type, id, fetchImpl = globalThis.fetch, searchAccounts = hasAccounts() ? searchAccountSubtitles : null) => {
    const key = `${type}:${id}`;
    const hit = cached(key);
    if (hit !== null) return Promise.resolve(hit.badge);
    if (pending.has(key)) return pending.get(key);

    const streamId = streamIdFor(type, id);
    const sources = backgroundAddons(addons)
        .filter((addon) => supportsStreams(addon.manifest, type, streamId))
        .map((addon) => ({ url: streamUrl(addon.transportUrl, type, streamId), addon: { name: addon.manifest.name, id: addon.manifest.id } }));
    // nenhum addon que a consulta de fundo possa usar: sem selo, e nada guardado (pode mudar)
    if (sources.length === 0) return Promise.resolve(null);
    const promise = new Promise((resolve) => {
        queue.push(async () => {
            const report = await runBadgeJob(sources, subtitleUrlsFor(addons, type, streamId), seriesInfo(addons, type, id), fetchImpl);
            report.limited.forEach((addon) => pauseAddon(addon));
            const { badge } = report;
            const ttl = badge === 'dub/leg' ? TTL_BOTH_MS : badge !== null ? TTL_ONE_MS : TTL_NONE_MS;
            // nada achado, mas algum addon não respondeu: não dá para dizer que o título não tem versão
            const unknown = report.unknown || (badge === null && report.failed);
            memory.delete(key); // volta para o fim: os mais antigos saem primeiro
            memory.set(key, { badge, until: Date.now() + (report.failed ? RETRY_FAILED_MS : ttl), unknown, saved: !report.failed });
            if (!report.failed) saveStored();
            if (report.missingSubtitles && searchAccounts !== null) tryAccounts(key, report.missingId ?? streamId, searchAccounts);
            pending.delete(key);
            resolve(badge);
        });
        next();
    });
    pending.set(key, promise);
    return promise;
};

/** Dá para conferir este título com os addons instalados? (sem nenhum, não se esconde nada) */
const checkable = (addons, type, id) => (type === 'movie' || type === 'series') && typeof id === 'string' && id.length > 0
    && backgroundAddons(addons).some((addon) => supportsStreams(addon.manifest, type, streamIdFor(type, id)));

/** Ajustes: apaga os selos guardados (são calculados de novo aos poucos). */
const clearBadges = () => {
    memory.clear();
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch (_) {
        // storage bloqueado
    }
};

module.exports = { subtitleUrlsFor, checkable, requestBadge, supportsStreams, streamUrl, streamIdFor, cached, clearBadges };
