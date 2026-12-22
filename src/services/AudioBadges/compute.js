// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Cálculo do selo a partir das fontes dos addons. Roda no Web Worker (app) ou direto (testes).

const { availableAudio, audioBadge } = require('../AutoSource/availableAudio');

const TIMEOUT_MS = 6000;
const MAX_STREAMS_PER_ADDON = 80;
// Para o selo vale "existe a versão": torrents contam (o servidor vem embutido no app da TV).
const BADGE_DEVICE = { maxResolution: 2160, hevc: true, av1: true, hdr: true, torrents: true, nativePlayer: true, audio: { ac3: true, eac3: true, dts: true, truehd: false } };

// { json } ou { limited: true } quando o addon responde 429 (cota esgotada)
const fetchJson = async (url, fetchImpl) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetchImpl(url, { signal: controller.signal });
        if (response.status === 429) return { json: null, limited: true, failed: true };
        return { json: response.ok ? await response.json() : null, limited: false, failed: !response.ok };
    } catch (_) {
        return { json: null, limited: false, failed: true };
    } finally {
        clearTimeout(timer);
    }
};

/**
 * Selo e os addons que responderam 429 (quem chama tira esses das próximas consultas).
 * @param {Array<{ url: string, addon: object }>} sources URL de streams de cada addon
 * failed: algum addon não respondeu, então o selo pode estar incompleto (quem chama não guarda).
 * @returns {Promise<{ badge: 'dub'|'leg'|'dub/leg'|null, limited: object[], failed: boolean }>}
 */
const computeBadgeReport = async (sources, fetchImpl) => {
    const limited = [];
    let anyFailed = false;
    const responses = await Promise.all(sources.map(async ({ url, addon }) => {
        const { json, limited: overQuota, failed } = await fetchJson(url, fetchImpl);
        if (overQuota) limited.push(addon);
        if (failed) anyFailed = true;
        return { addon, streams: json && Array.isArray(json.streams) ? json.streams.slice(0, MAX_STREAMS_PER_ADDON) : [] };
    }));
    return { badge: audioBadge(availableAudio(responses, BADGE_DEVICE)), limited, failed: anyFailed };
};

/** @returns {Promise<'dub'|'leg'|'dub/leg'|null>} */
const computeBadge = async (sources, fetchImpl) => (await computeBadgeReport(sources, fetchImpl)).badge;

module.exports = { computeBadge, computeBadgeReport };
