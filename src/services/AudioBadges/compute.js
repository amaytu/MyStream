// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Cálculo do selo a partir das fontes dos addons. Roda no Web Worker (app) ou direto (testes).

const { availableAudio, audioBadge } = require('../AutoSource/availableAudio');

const TIMEOUT_MS = 6000;
const MAX_STREAMS_PER_ADDON = 80;
// Para o selo vale "existe a versão": torrents contam (o servidor vem embutido no app da TV).
const BADGE_DEVICE = { maxResolution: 2160, hevc: true, av1: true, hdr: true, torrents: true, nativePlayer: true, audio: { ac3: true, eac3: true, dts: true, truehd: false } };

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

/**
 * @param {Array<{ url: string, addon: object }>} sources URL de streams de cada addon
 * @returns {Promise<'dub'|'leg'|'dub/leg'|null>}
 */
const computeBadge = async (sources, fetchImpl) => {
    const responses = await Promise.all(sources.map(async ({ url, addon }) => {
        const json = await fetchJson(url, fetchImpl);
        return { addon, streams: json && Array.isArray(json.streams) ? json.streams.slice(0, MAX_STREAMS_PER_ADDON) : [] };
    }));
    return audioBadge(availableAudio(responses, BADGE_DEVICE));
};

module.exports = { computeBadge };
