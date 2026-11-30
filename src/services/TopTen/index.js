// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Top 10 de uma categoria/tema, calculado na TV a partir dos add-ons de torrent instalados.
//
// Custo controlado (TV fraca):
//   - candidatos: só os 30 primeiros do catálogo (que já vem ordenado por popularidade);
//   - 2 consultas por vez, cada uma com limite de 6 s, e só com o controle parado;
//   - no máximo 4 add-ons de streams por título;
//   - resultado guardado por 6 h por catálogo (abre na hora nas próximas vezes).

const { supportsStreams, streamUrl } = require('../AudioBadges/audioBadges');
const { scoreStreams, latestEpisodeId, rank } = require('./score');

const STORAGE_KEY = 'mystream.topTen';
const TTL_MS = 6 * 60 * 60 * 1000;
const CANDIDATES = 30;
const CONCURRENCY = 2;
const TIMEOUT_MS = 6000;
const MAX_ADDONS = 4;
const IDLE_AFTER_KEY_MS = 700;
const PC_BOOST_ID = 'community.mystream.boost';

let lastKeyAt = 0;
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('keydown', () => {
        lastKeyAt = Date.now();
    }, { capture: true, passive: true });
}

const waitIdle = async () => {
    for (;;) {
        const wait = lastKeyAt + IDLE_AFTER_KEY_MS - Date.now();
        if (wait <= 0) return;
        await new Promise((resolve) => setTimeout(resolve, wait));
    }
};

const fetchJson = async (url, fetchImpl) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetchImpl(url, { signal: controller.signal });
        return response.ok ? await response.json() : null;
    } catch (_) {
        return null;
    } finally {
        clearTimeout(timer);
    }
};

const readCache = () => {
    try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
};

const cachedTopTen = (key, now = Date.now()) => {
    const entry = readCache()[key];
    return entry && now - entry.t < TTL_MS && Array.isArray(entry.ids) ? entry.ids : null;
};

const saveTopTen = (key, ids, now = Date.now()) => {
    try {
        const all = readCache();
        all[key] = { t: now, ids };
        // guarda só os 40 catálogos mais recentes
        const keys = Object.keys(all).sort((a, b) => all[b].t - all[a].t);
        keys.slice(40).forEach((old) => delete all[old]);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch (_) {
        // sem storage: recalcula na próxima
    }
};

/** Add-ons que respondem streams para o tipo (sem o PC Boost: ele repete fontes dos outros). */
const streamAddons = (addons, type, id) => (Array.isArray(addons) ? addons : [])
    .filter((addon) => addon && addon.manifest && addon.manifest.id !== PC_BOOST_ID && supportsStreams(addon.manifest, type, id))
    .slice(0, MAX_ADDONS);

/** Id que representa o "agora" do título: o próprio filme ou o último episódio lançado. */
const currentVideoId = async (item, metaBase, fetchImpl) => {
    if (item.type === 'movie') return item.id;
    const meta = await fetchJson(`${metaBase}/meta/${encodeURIComponent(item.type)}/${encodeURIComponent(item.id)}.json`, fetchImpl);
    return latestEpisodeId(meta && meta.meta) || (item.id.startsWith('kitsu:') ? `${item.id}:1` : `${item.id}:1:1`);
};

const scoreItem = async (item, { addons, metaBase, fetchImpl }) => {
    await waitIdle();
    const videoId = await currentVideoId(item, metaBase, fetchImpl);
    const sources = streamAddons(addons, item.type, videoId);
    const results = await Promise.all(sources.map((addon) => fetchJson(streamUrl(addon.transportUrl, item.type, videoId), fetchImpl)));
    return scoreStreams(results.flatMap((json) => (json && Array.isArray(json.streams) ? json.streams : [])));
};

const pending = new Map();

/**
 * @param {{ key: string, items: object[], addons: object[], metaBase: string, fetchImpl?: Function }} options
 *   items: itens do catálogo (MetaItemPreview do core), na ordem do catálogo
 *   metaBase: URL base do add-on do catálogo (para buscar o último episódio)
 * @returns {Promise<string[]>} ids do Top 10 (vazio se não houver seeds suficientes)
 */
const computeTopTen = ({ key, items, addons, metaBase, fetchImpl = globalThis.fetch }) => {
    const hit = cachedTopTen(key);
    if (hit !== null) return Promise.resolve(hit);
    if (pending.has(key)) return pending.get(key);
    const candidates = items.slice(0, CANDIDATES);
    const promise = (async () => {
        const scores = new Array(candidates.length).fill(0);
        let cursor = 0;
        const worker = async () => {
            while (cursor < candidates.length) {
                const index = cursor++;
                scores[index] = await scoreItem(candidates[index], { addons, metaBase, fetchImpl }).catch(() => 0);
            }
        };
        await Promise.all(Array.from({ length: CONCURRENCY }, worker));
        const ids = rank(candidates.map((item, index) => ({ id: item.id, score: scores[index] })));
        // só guarda se deu certo (sem internet agora: tenta de novo na próxima visita)
        if (ids.length > 0) saveTopTen(key, ids);
        return ids;
    })().finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
};

const clearTopTen = () => {
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch (_) {
        // storage bloqueado
    }
};

module.exports = { computeTopTen, cachedTopTen, clearTopTen, streamAddons };
