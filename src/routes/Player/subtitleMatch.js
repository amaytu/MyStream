// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Legenda feita para a mesma versão do vídeo.
//
// Cada versão de um episódio começa num ponto diferente (a HDTV corta a abertura de um jeito, a
// WEB-DL de outro), então uma legenda sincronizada para outra versão aparece adiantada ou
// atrasada o episódio inteiro. O OpenSubtitles diz, em cada legenda, para qual versão ela foi
// feita ("WEB-DL NTb", "HDTV LOL"…), mas o core do Stremio descarta esse dado. Por isso o player
// nativo pede as legendas direto aos addons e ordena: mesma versão primeiro.
//
// Sem hash do arquivo de propósito: calcular o hash de um torrent baixa o último pedaço dele
// enquanto o vídeo ainda está começando. Se o addon já mandar o hash, ele é usado.

const { BRAZILIAN } = require('./nativeStream');

const TIMEOUT_MS = 4000;

// Família da versão: é ela que decide onde o vídeo começa. WEB por último: "web" sozinho
// também aparece em nome de título.
const SOURCES = [
    ['bluray', /\b(blu ?ray|bd ?rip|br ?rip|bd ?remux|remux|bd25|bd50)\b/],
    ['hdtv', /\b(a?hdtv|pdtv|hdtv ?rip|tv ?rip|dsr|sat ?rip)\b/],
    ['dvd', /\b(dvd ?rip|dvd ?scr|dvd ?r|dvd)\b/],
    ['web', /\b(web ?dl|web ?rip|web|amzn|nf|hulu|dsnp|hmax|atvp|pcok|pmtp)\b/],
];
// WEB e Blu-ray costumam sair do mesmo master; a HDTV tem os cortes da emissora.
const CLOSE_SOURCES = new Set(['web:bluray', 'bluray:web']);
const SERVICE = /\b(amzn|nf|hulu|dsnp|hmax|atvp|pcok|pmtp)\b/;
const RESOLUTION = /\b(2160p|1080p|720p|576p|480p)\b/;
// "-GRUPO" no fim do nome (antes da extensão e de um "[site]")
const GROUP = /-([a-z0-9]{2,20})(?:\s*\[[^\]]*\])?(?:\.(?:mkv|mp4|avi|m4v|ts|srt|sub|ass|ssa|vtt))?\s*$/i;
const NOT_GROUP = /^(dl|rip|web|hd|sd|tv|uhd|hdr|x26[45]|h26[45]|26[45]|hevc|avc|dual|audio|br|bd|dd|ddp|aac|ac3|eac3|dts|subs?|leg|legendado|dublado|nacional)$/i;
// título acaba no SxxEyy (série) ou no ano (filme); o que vem depois descreve a versão
const TITLE_END = /\b(s\d{1,2}e\d{1,3}|s\d{1,2}|(?:19|20)\d{2})\b/;

const words = (text) => String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// só a parte depois do título: "Charlotte's Web 2006 DVDRip" é DVD, não WEB
const releasePart = (text) => {
    const plain = words(text);
    const match = TITLE_END.exec(plain);
    return match ? plain.slice(match.index + match[0].length) : plain;
};

const sourceOf = (text) => {
    const part = releasePart(text);
    const found = SOURCES.find(([, pattern]) => pattern.test(part));
    return found ? found[0] : null;
};

const firstMatch = (pattern, text) => {
    const match = pattern.exec(releasePart(text));
    return match ? match[1].replace(/\s+/g, '') : null;
};

const groupOf = (name) => {
    const match = GROUP.exec(String(name || '').trim());
    return match && !NOT_GROUP.test(match[1]) ? match[1].toLowerCase() : null;
};

// O que se sabe da versão do vídeo: nome do arquivo primeiro, depois o texto da fonte.
const videoRelease = (stream) => {
    const hints = (stream && stream.behaviorHints) || {};
    const names = [];
    if (typeof hints.filename === 'string') names.push(hints.filename);
    [stream && stream.title, stream && stream.description, stream && stream.name].forEach((text) => {
        if (typeof text === 'string') text.split('\n').forEach((line) => names.push(line));
    });
    const clean = names.map((name) => name.trim()).filter((name) => name.length > 0);
    const first = (read) => clean.reduce((found, name) => (found !== null ? found : read(name)), null);
    return {
        group: first(groupOf),
        source: first(sourceOf),
        service: first((name) => firstMatch(SERVICE, name)),
        resolution: first((name) => firstMatch(RESOLUTION, name)),
        filename: typeof hints.filename === 'string' && hints.filename.length > 0 ? hints.filename : null,
        videoHash: typeof hints.videoHash === 'string' && hints.videoHash.length > 0 ? hints.videoHash : null,
        videoSize: Number.isFinite(hints.videoSize) && hints.videoSize > 0 ? hints.videoSize : null,
    };
};

// O que a legenda diz da versão para a qual foi feita.
const subtitleRelease = (subtitle) => {
    const text = [subtitle.releaseFormat, subtitle.movieReleaseName, subtitle.subtitleFileName]
        .filter((part) => typeof part === 'string')
        .join(' ');
    return {
        // "HDTV: AFG + EVO + LOL" serve para todos esses grupos
        words: new Set(words(text).split(' ')),
        source: sourceOf(text),
        service: firstMatch(SERVICE, text),
        resolution: firstMatch(RESOLUTION, text),
        // o OpenSubtitles marca com "h" a legenda achada pelo hash do arquivo
        hashMatch: subtitle.m === 'h',
    };
};

const scoreSubtitle = (subtitle, video) => {
    const release = subtitleRelease(subtitle);
    let score = 0;
    if (release.hashMatch) score += 100;
    if (video.group !== null && release.words.has(video.group)) score += 40;
    if (video.source === null || release.source === null) score += 6; // sem informação: no meio
    else if (video.source === release.source) score += 30;
    else if (CLOSE_SOURCES.has(`${video.source}:${release.source}`)) score += 12;
    if (video.service !== null && release.service === video.service) score += 8;
    if (video.resolution !== null && release.resolution === video.resolution) score += 2;
    return score;
};

/** Legendas na ordem de quem tem mais chance de estar sincronizada; empate mantém a do addon. */
const rankSubtitles = (subtitles, video) => (Array.isArray(subtitles) ? subtitles : [])
    .map((subtitle, index) => ({ subtitle, index, score: scoreSubtitle(subtitle, video) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ subtitle }) => subtitle);

const resourceOf = (manifest) => (Array.isArray(manifest.resources) ? manifest.resources : [])
    .find((resource) => (typeof resource === 'string' ? resource : resource && resource.name) === 'subtitles');

const supportsSubtitles = (addon, type, id) => {
    const manifest = addon && addon.manifest;
    if (!manifest || typeof addon.transportUrl !== 'string' || !/^https?:\/\//i.test(addon.transportUrl)) return false;
    const resource = resourceOf(manifest);
    if (!resource) return false;
    const types = typeof resource === 'object' && Array.isArray(resource.types) ? resource.types : manifest.types;
    const prefixes = typeof resource === 'object' && Array.isArray(resource.idPrefixes) ? resource.idPrefixes : manifest.idPrefixes;
    if (!Array.isArray(types) || !types.includes(type)) return false;
    return !Array.isArray(prefixes) || prefixes.length === 0 || prefixes.some((prefix) => id.startsWith(prefix));
};

/** Endereço do recurso de legendas, como o core monta (extras: nome, hash e tamanho do vídeo). */
const subtitlesUrl = (transportUrl, type, id, video) => {
    const base = transportUrl.replace(/\/manifest\.json$/, '');
    const extra = [
        ['filename', video.filename],
        ['videoHash', video.videoHash],
        ['videoSize', video.videoSize !== null ? String(video.videoSize) : null],
    ]
        .filter(([, value]) => typeof value === 'string' && value.length > 0)
        .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
        .join('&');
    const path = `${encodeURIComponent(type)}/${encodeURIComponent(id).replace(/%3A/gi, ':')}`;
    return `${base}/subtitles/${path}${extra.length > 0 ? `/${extra}` : ''}.json`;
};

const fetchSubtitles = (url, timeoutMs, fetchImpl) => new Promise((resolve) => {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => {
        if (controller) controller.abort();
        resolve([]);
    }, timeoutMs);
    Promise.resolve()
        .then(() => fetchImpl(url, controller ? { signal: controller.signal } : undefined))
        .then((response) => (response && response.ok ? response.json() : null))
        .then((body) => (body && Array.isArray(body.subtitles) ? body.subtitles : []))
        .catch(() => [])
        .then((subtitles) => {
            clearTimeout(timer);
            resolve(subtitles);
        });
});

/**
 * Legendas do Brasil para este vídeo, da mesma versão primeiro. Nunca falha: sem resposta dos
 * addons no tempo, devolve [] e o player fica com as que o core trouxer.
 */
const matchSubtitles = ({ addons, type, videoId, stream, timeoutMs = TIMEOUT_MS, fetchImpl }) => {
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (doFetch === null || typeof type !== 'string' || typeof videoId !== 'string') return Promise.resolve([]);
    const video = videoRelease(stream);
    const sources = (Array.isArray(addons) ? addons : []).filter((addon) => supportsSubtitles(addon, type, videoId));
    return Promise.all(sources.map((addon) => fetchSubtitles(subtitlesUrl(addon.transportUrl, type, videoId, video), timeoutMs, doFetch)))
        .then((lists) => rankSubtitles(
            lists.flat().filter((subtitle) => subtitle && typeof subtitle.url === 'string' && BRAZILIAN.test(String(subtitle.lang || ''))),
            video
        ))
        .catch(() => []);
};

module.exports = { matchSubtitles, rankSubtitles, videoRelease, subtitlesUrl, supportsSubtitles };
