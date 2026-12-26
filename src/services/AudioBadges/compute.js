// Copyright (C) 2026 MyStream contributors — GPL-2.0

// O que dá para assistir de um título, a partir das fontes e das legendas dos addons.
// Roda no Web Worker (app) ou direto (testes).

const { availableAudio, audioBadge } = require('../AutoSource/availableAudio');
const { brazilianOnly } = require('../../routes/Player/nativeStream');

const TIMEOUT_MS = 6000;
// O Torrentio devolve até 500 fontes por resolução, e as brasileiras (poucos seeds) ficam no
// meio: olhar só as 80 primeiras perdia o dublado.
const MAX_STREAMS_PER_ADDON = 600;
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
 * Há legenda em português do Brasil nestes endereços?
 * @param {string[]} urls recurso de legendas de cada addon
 * @returns {Promise<{ found: boolean, failed: boolean }>} failed: algum não respondeu
 */
const findSubtitles = async (urls, fetchImpl) => {
    const answers = await Promise.all(urls.map((url) => fetchJson(url, fetchImpl)));
    return {
        found: answers.some(({ json }) => brazilianOnly(json && Array.isArray(json.subtitles) ? json.subtitles : []).length > 0),
        failed: answers.some(({ failed }) => failed),
    };
};

/**
 * Selo, os addons que responderam 429 (quem chama tira esses das próximas consultas) e se deu
 * para conferir. "Legendado" só conta se existir mesmo legenda do Brasil: no próprio torrent ou
 * nos addons de legenda. Sem addon de legenda para o título (anime do Kitsu), não há como conferir
 * e a legendada fica.
 * @param {Array<{ url: string, addon: object }>} sources URL de streams de cada addon
 * @param {string[]} subtitleUrls URL de legendas de cada addon de legenda
 * @returns {Promise<{ badge: 'dub'|'leg'|'dub/leg'|null, limited: object[], failed: boolean, unknown: boolean, missingSubtitles: boolean }>}
 *   failed: algum addon não respondeu, então o selo pode estar incompleto (quem chama não guarda);
 *   unknown: nenhum respondeu; missingSubtitles: há versão com o áudio original, mas sem legenda
 */
const computeBadgeReport = async (sources, fetchImpl, subtitleUrls = []) => {
    const limited = [];
    let failures = 0;
    const responses = await Promise.all(sources.map(async ({ url, addon }) => {
        const { json, limited: overQuota, failed } = await fetchJson(url, fetchImpl);
        if (overQuota) limited.push(addon);
        if (failed) failures += 1;
        return { addon, streams: json && Array.isArray(json.streams) ? json.streams.slice(0, MAX_STREAMS_PER_ADDON) : [] };
    }));
    const audio = availableAudio(responses, BADGE_DEVICE);
    let failed = failures > 0;
    let missingSubtitles = false;
    if (audio.sub && !audio.subbed && subtitleUrls.length > 0) {
        const subtitles = await findSubtitles(subtitleUrls, fetchImpl);
        // addon de legenda fora do ar: não dá para dizer que não tem
        missingSubtitles = !subtitles.found && !subtitles.failed;
        failed = failed || (!subtitles.found && subtitles.failed);
    }
    return {
        badge: audioBadge({ dub: audio.dub, sub: audio.sub && !missingSubtitles }),
        limited,
        failed,
        unknown: sources.length > 0 && failures === sources.length,
        missingSubtitles,
    };
};

/** @returns {Promise<'dub'|'leg'|'dub/leg'|null>} */
const computeBadge = async (sources, fetchImpl, subtitleUrls) => (await computeBadgeReport(sources, fetchImpl, subtitleUrls)).badge;

module.exports = { computeBadge, computeBadgeReport, findSubtitles };
