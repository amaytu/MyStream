// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Enquanto um episódio toca, descobre a melhor fonte do próximo (mesmo áudio) e aquece o
// torrent dela no servidor local. Quando o "Próximo episódio" chega, a parte lenta já passou.
// Addons de cota pequena (Brazuca) ficam de fora: sem fonte aqui, o próximo episódio é escolhido
// pela tela dele, com a consulta do core (a mesma que um episódio aberto faz).

const selectStreams = require('./selectStreams');
const { prewarmTorrent } = require('./prewarm');
const { backgroundAddons, pauseAddon } = require('./limitedAddons');
const { withStandardHeaders } = require('../../core/streamHeaders');
const { supportsStreams, streamUrl } = require('../AudioBadges/audioBadges');

const TIMEOUT_MS = 8000;
// as brasileiras (poucos seeds) ficam no meio da lista do Torrentio: com 80, o próximo episódio
// ficava sem o dublado
const MAX_STREAMS_PER_ADDON = 600;

// De qual addon veio cada fonte (transportUrl): com ele o player do próximo episódio abre direto,
// sem passar pela tela do episódio (o core precisa dele para saber qual episódio está tocando).
const origins = new WeakMap();

/** transportUrl do addon que devolveu esta fonte em pickNextEpisode (ou null). */
const streamOrigin = (stream) => (stream && typeof stream === 'object' ? origins.get(stream) ?? null : null);

// onLimited: o addon respondeu 429 (cota esgotada)
const fetchJson = async (url, fetchImpl, onLimited) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetchImpl(url, { signal: controller.signal });
        if (response.status === 429) onLimited();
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
    const usable = backgroundAddons(addons).filter((addon) => addon && addon.manifest && supportsStreams(addon.manifest, type, videoId));
    const groups = await Promise.all(usable.map(async (addon) => {
        const json = await fetchJson(streamUrl(addon.transportUrl, type, videoId), fetchImpl, () => pauseAddon(addon));
        const streams = json && Array.isArray(json.streams) ? json.streams.slice(0, MAX_STREAMS_PER_ADDON).map(withStandardHeaders) : [];
        streams.forEach((stream) => {
            if (stream && typeof stream === 'object' && typeof addon.transportUrl === 'string') origins.set(stream, addon.transportUrl);
        });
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

module.exports = { pickNextEpisode, prewarmNextEpisode, streamOrigin };
