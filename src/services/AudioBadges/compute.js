// Copyright (C) 2026 MyStream contributors — GPL-2.0

// O que dá para assistir de um título, a partir das fontes e das legendas dos addons.
// Roda no Web Worker (app) ou direto (testes).

const { availableAudio, audioBadge } = require('../AutoSource/availableAudio');
const { brazilianOnly } = require('../../routes/Player/nativeStream');
const { latestEpisodeId } = require('../TopTen/score');

const TIMEOUT_MS = 6000;
// O Torrentio devolve até 500 fontes por resolução, e as brasileiras (poucos seeds) ficam no
// meio: olhar só as 80 primeiras perdia o dublado.
const MAX_STREAMS_PER_ADDON = 600;
// o dublado e a legenda de um episódio novo levam uns dias para sair
const SETTLED_MS = 3 * 24 * 60 * 60 * 1000;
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
const reportFor = async (sources, fetchImpl, subtitleUrls) => {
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

const has = (badge, kind) => typeof badge === 'string' && badge.includes(kind);

/**
 * Série: a 1ª consulta é a do 1º episódio. Se ele não tem as duas versões, vale também o último
 * lançado há mais de 3 dias: em muita série antiga só as temporadas novas têm fonte, e em muita
 * nova o 1º episódio saiu antes do dublado.
 * @param {{ videoId: string, metaUrl: string }|null} series episódio consultado e onde está a lista deles
 */
const computeBadgeReport = async (sources, fetchImpl, subtitleUrls = [], series = null, now = Date.now()) => {
    const first = await reportFor(sources, fetchImpl, subtitleUrls);
    if (series === null || first.unknown || first.badge === 'dub/leg') return first;
    const { json, failed: noMeta } = await fetchJson(series.metaUrl, fetchImpl);
    const latest = latestEpisodeId(json && json.meta, now - SETTLED_MS);
    // sem a lista de episódios não dá para dizer que a série não tem nada
    if (latest === null || latest === series.videoId) return { ...first, failed: first.failed || (noMeta && first.badge === null) };
    // no endereço de legendas o ":" vai sem codificar (subtitlesUrl)
    const swap = (url) => url.replace(encodeURIComponent(series.videoId), encodeURIComponent(latest)).replace(series.videoId, latest);
    const second = await reportFor(
        sources.filter(({ addon }) => !first.limited.includes(addon)).map(({ url, addon }) => ({ url: swap(url), addon })),
        fetchImpl,
        subtitleUrls.map(swap)
    );
    const sub = has(first.badge, 'leg') || has(second.badge, 'leg');
    return {
        badge: audioBadge({ dub: has(first.badge, 'dub') || has(second.badge, 'dub'), sub }),
        limited: [...first.limited, ...second.limited],
        failed: first.failed || second.failed,
        unknown: false,
        missingSubtitles: !sub && (first.missingSubtitles || second.missingSubtitles),
        // episódio em que só falta a legenda (as contas de legenda procuram nele)
        missingId: first.missingSubtitles ? series.videoId : latest,
    };
};

/** @returns {Promise<'dub'|'leg'|'dub/leg'|null>} */
const computeBadge = async (sources, fetchImpl, subtitleUrls) => (await computeBadgeReport(sources, fetchImpl, subtitleUrls)).badge;

module.exports = { computeBadge, computeBadgeReport, findSubtitles };
