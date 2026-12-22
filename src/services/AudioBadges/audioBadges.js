// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Selo "dub" / "leg" / "dub/leg" nos cartões. Para saber, é preciso perguntar aos addons de
// conteúdo quais fontes existem — o que custa rede e CPU numa TV fraca. Por isso:
//   - só cartões visíveis pedem (quem chama usa IntersectionObserver);
//   - uma consulta por vez, só com o controle parado, cada uma com limite de 6 s, num Web Worker;
//   - resultado guardado em memória e no localStorage por 12 h (no máximo 400 títulos);
//   - addons de cota pequena (Brazuca) ficam de fora: a cota é do episódio que a pessoa abre.

const { computeBadgeReport } = require('./compute');
const { backgroundAddons, pauseAddon } = require('../AutoSource/limitedAddons');

const STORAGE_KEY = 'mystream.audioBadges';
const TTL_MS = 12 * 60 * 60 * 1000;
const MAX_ENTRIES = 400;
// addon fora do ar: o selo do que respondeu vale por pouco tempo e não vai para o localStorage
const RETRY_FAILED_MS = 10 * 60 * 1000;
const CONCURRENCY = 1;
// selos são "extra": só trabalham com o controle parado, para não disputar CPU com a navegação
const IDLE_AFTER_KEY_MS = 700;

// ---------- funções puras ----------

const resourceFor = (manifest, name) => (manifest && Array.isArray(manifest.resources) ? manifest.resources : [])
    .map((resource) => (typeof resource === 'string' ? { name: resource } : resource))
    .find((resource) => resource && resource.name === name) || null;

/** O addon responde streams para este tipo/id? (segue types/idPrefixes do manifesto) */
const supportsStreams = (manifest, type, id) => {
    const resource = resourceFor(manifest, 'stream');
    if (resource === null) return false;
    const types = resource.types || manifest.types || [];
    if (!types.includes(type)) return false;
    const prefixes = resource.idPrefixes || manifest.idPrefixes;
    return !Array.isArray(prefixes) || prefixes.some((prefix) => id.startsWith(prefix));
};

const streamUrl = (transportUrl, type, id) => (
    `${transportUrl.replace(/\/manifest\.json$/, '')}/stream/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`
);

// Série: o selo vale pelo 1º episódio (o idioma costuma ser o mesmo na temporada).
const streamIdFor = (type, id) => (type === 'series' ? `${id}:1:1` : id);

// ---------- cache ----------

const memory = new Map();

const loadStored = () => {
    try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
};

const saveStored = (key, badge, now) => {
    try {
        const stored = loadStored();
        delete stored[key];
        stored[key] = { b: badge, t: now };
        const keys = Object.keys(stored);
        keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES)).forEach((old) => delete stored[old]);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
    } catch (_) {
        // sem storage: fica só na memória
    }
};

const cached = (key, now = Date.now()) => {
    if (memory.has(key)) {
        const { badge, until } = memory.get(key);
        if (now < until) return { badge };
        memory.delete(key);
    }
    const entry = loadStored()[key];
    if (entry && now - entry.t < TTL_MS) {
        memory.set(key, { badge: entry.b, until: entry.t + TTL_MS });
        return { badge: entry.b };
    }
    return null;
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
            const { id, badge, limited, failed } = event.data || {};
            const callback = workerCallbacks.get(id);
            workerCallbacks.delete(id);
            if (callback) callback({ badge: badge ?? null, limited: Array.isArray(limited) ? limited : [], failed: failed === true });
        });
        // script não carregou ou o worker caiu: responde o que estava esperando (senão a fila de
        // selos parava para sempre) e cria outro na próxima
        worker.addEventListener('error', () => {
            worker.terminate();
            worker = null;
            const waiting = [...workerCallbacks.values()];
            workerCallbacks.clear();
            waiting.forEach((callback) => callback({ badge: null, limited: [], failed: true }));
        });
    } catch (_) {
        worker = null;
    }
    return worker;
};

// resolve com { badge, limited, failed } (limited: addons que responderam 429)
const runBadgeJob = (sources, fetchImpl) => {
    const target = fetchImpl === globalThis.fetch ? getWorker() : null;
    if (target === null) return computeBadgeReport(sources, fetchImpl);
    return new Promise((resolve) => {
        const id = ++workerJobs;
        workerCallbacks.set(id, resolve);
        target.postMessage({ id, sources });
    });
};

/**
 * Selo de um título. Resolve com 'dub' | 'leg' | 'dub/leg' | null.
 * @param {Array<{ transportUrl: string, manifest: object }>} addons addons instalados
 */
const requestBadge = (addons, type, id, fetchImpl = globalThis.fetch) => {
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
            const { badge, limited, failed } = await runBadgeJob(sources, fetchImpl);
            limited.forEach((addon) => pauseAddon(addon));
            const now = Date.now();
            memory.set(key, { badge, until: now + (failed ? RETRY_FAILED_MS : TTL_MS) });
            if (!failed) saveStored(key, badge, now);
            pending.delete(key);
            resolve(badge);
        });
        next();
    });
    pending.set(key, promise);
    return promise;
};

/** Ajustes: apaga os selos guardados (são calculados de novo aos poucos). */
const clearBadges = () => {
    memory.clear();
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch (_) {
        // storage bloqueado
    }
};

module.exports = { requestBadge, supportsStreams, streamUrl, streamIdFor, cached, clearBadges };
