// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Enquanto um episódio toca, descobre a melhor fonte do próximo (mesmo áudio) e aquece o
// torrent dela no servidor local. Quando o "Próximo episódio" chega, a parte lenta já passou.

const selectStreams = require('./selectStreams');
const { prewarmTorrent } = require('./prewarm');
const { supportsStreams, streamUrl } = require('../AudioBadges/audioBadges');

const TIMEOUT_MS = 8000;
const MAX_STREAMS_PER_ADDON = 80;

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
 * Fontes do próximo episódio no mesmo áudio, da melhor para a pior (sem aquecer nada).
 * @returns {Promise<object[]>}
 */
const pickNextEpisode = async ({ addons, type, videoId, audio, device, fetchImpl = globalThis.fetch }) => {
    if (!Array.isArray(addons) || typeof videoId !== 'string' || typeof fetchImpl !== 'function') return [];
    const usable = addons.filter((addon) => addon && addon.manifest && supportsStreams(addon.manifest, type, videoId));
    const groups = await Promise.all(usable.map(async (addon) => {
        const json = await fetchJson(streamUrl(addon.transportUrl, type, videoId), fetchImpl);
        const streams = json && Array.isArray(json.streams) ? json.streams.slice(0, MAX_STREAMS_PER_ADDON) : [];
        return { addon: { name: addon.manifest.name, id: addon.manifest.id }, streams };
    }));
    const ranked = await selectStreams(groups, { audio, device, probe: false, fetchImpl });
    return ranked.map((entry) => entry.stream);
};

/**
 * @returns {Promise<object|null>} a fonte aquecida (ou null)
 */
const prewarmNextEpisode = async ({ serverUrl, fetchImpl = globalThis.fetch, ...options }) => {
    const ranked = await pickNextEpisode({ ...options, fetchImpl });
    const best = ranked.length > 0 ? ranked[0] : null;
    if (best !== null && typeof best.infoHash === 'string') prewarmTorrent(best, serverUrl, fetchImpl);
    return best;
};

module.exports = { pickNextEpisode, prewarmNextEpisode };
