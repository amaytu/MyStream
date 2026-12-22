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
//
// Quase nunca há legenda do Brasil da mesma versão. Aí entra a régua (subtitleSync.js): uma
// legenda em qualquer língua feita para a versão do vídeo mede quanto cada legenda do Brasil tem de
// andar, e a escolhida vai para o player com o acerto ("shift").

const { inPortuguese, isBrazilian } = require('./nativeStream');
const { searchAccountSubtitles } = require('./accountSubtitles');
const { parseCueStarts, alignCues, sameTiming } = require('./subtitleSync');

const TIMEOUT_MS = 4000;
// Régua: o player espera a legenda até 7 s depois de abrir, e a busca começa junto com ele. Do
// pedido aos addons até a legenda acertada, no máximo isto; sem tempo, vai sem acerto, como antes.
const SYNC_BUDGET_MS = 6000;
const DOWNLOAD_TIMEOUT_MS = 3000;
const MIN_SYNC_MS = 800;
// quantas réguas e quantas legendas do Brasil baixar (arquivos de ~40 KB, em paralelo)
const MAX_REFERENCES = 3;
const MAX_CANDIDATES = 4;
// legendas de conta que vão para o player (cada download gasta o limite do dia)
const MAX_ACCOUNT = 4;
// legenda com menos falas que isto não serve para medir
const MIN_CUES = 20;
// duas réguas da mesma família "concordam" se a diferença não passa disto em nenhum trecho
// (cada tradutor marca as falas um pouco diferente; outra versão erra por 1 s ou mais)
const AGREE_MS = 500;
// acerto menor que isto não vale a pena
const MIN_SHIFT_MS = 50;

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

// ---------------------------------------------------------------- régua

/**
 * Serve de régua? "exact": achada pelo hash do arquivo ou do mesmo grupo do vídeo. "family": da
 * mesma família (Blu-ray, DVD, WEB do mesmo serviço). HDTV só do mesmo grupo: cada grupo corta a
 * captura da TV num ponto. WEB e Blu-ray, apesar de saírem do mesmo master, têm intervalos
 * comerciais de durações diferentes, então uma não é régua da outra.
 */
const referenceTrust = (subtitle, video) => {
    const release = subtitleRelease(subtitle);
    if (release.hashMatch || (video.group !== null && release.words.has(video.group))) return 'exact';
    if (video.source === null || release.source !== video.source || video.source === 'hdtv') return null;
    if (video.service !== null && release.service !== null && release.service !== video.service) return null;
    return 'family';
};

/** Réguas possíveis, da mais confiável: hash/grupo, depois pontuação, inglês (a original), ordem do addon. */
const referencesFor = (subtitles, video) => (Array.isArray(subtitles) ? subtitles : [])
    .filter((subtitle) => subtitle && typeof subtitle.url === 'string')
    .map((subtitle, index) => ({
        subtitle,
        index,
        trust: referenceTrust(subtitle, video),
        score: scoreSubtitle(subtitle, video),
        english: /^en/i.test(String(subtitle.lang || '')) ? 1 : 0,
    }))
    .filter((entry) => entry.trust !== null)
    .sort((a, b) => (a.trust === b.trust ? 0 : a.trust === 'exact' ? -1 : 1) || b.score - a.score || b.english - a.english || a.index - b.index)
    .slice(0, MAX_REFERENCES);

// A régua usada: a de hash/grupo; senão uma da mesma família que outra confirme (uma sozinha
// pode estar com o nome errado). Blu-ray sozinha vale: sai sempre do mesmo disco.
const chooseReference = (references, cues, video) => {
    const usable = references
        .map((entry) => ({ ...entry, times: cues.get(entry.subtitle.url) }))
        .filter((entry) => Array.isArray(entry.times) && entry.times.length >= MIN_CUES);
    const exact = usable.find((entry) => entry.trust === 'exact');
    if (exact) return exact;
    const confirmed = usable.find((entry) => usable.some((other) => other !== entry && sameTiming(entry.times, other.times, AGREE_MS)));
    if (confirmed) return confirmed;
    return usable.length === 1 && video.source === 'bluray' ? usable[0] : null;
};

/**
 * Acerta as primeiras legendas do Brasil pela régua (puro: recebe os tempos já baixados).
 * As que casaram vão na frente, com o acerto, da que casou mais falas para a que casou menos;
 * as que não deu para medir vêm depois; as que não casam (outro episódio, outro corte) saem.
 * Sem régua, ou se nenhuma casar, a lista volta como estava.
 * @param {Map<string, number[]|null>} cues instantes das falas de cada legenda baixada, por url
 */
const alignRanked = (ranked, references, cues, video) => {
    const reference = chooseReference(references, cues, video);
    if (reference === null) return ranked;
    const results = ranked.slice(0, MAX_CANDIDATES).map((subtitle, index) => {
        const times = cues.get(subtitle.url);
        if (!Array.isArray(times) || times.length < MIN_CUES) return { subtitle, index, state: 'unknown' };
        if (subtitle.url === reference.subtitle.url) return { subtitle, index, state: 'aligned', ratio: 1, shift: [] };
        const result = alignCues(reference.times, times);
        return result.confident ?
            { subtitle, index, state: 'aligned', ratio: result.ratio, shift: result.shift } :
            { subtitle, index, state: 'mismatch' };
    });
    const aligned = results
        .filter(({ state }) => state === 'aligned')
        .sort((a, b) => b.ratio - a.ratio || a.index - b.index);
    if (aligned.length === 0) return ranked;
    return aligned
        .map(({ subtitle, shift }) => (shift.some(([, delta]) => Math.abs(delta) >= MIN_SHIFT_MS) ? { ...subtitle, shift } : subtitle))
        .concat(results.filter(({ state }) => state === 'unknown').map(({ subtitle }) => subtitle))
        .concat(ranked.slice(MAX_CANDIDATES));
};

// instantes das falas de um arquivo de legenda (null se não deu)
const fetchCues = (url, timeoutMs, fetchImpl) => new Promise((resolve) => {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => {
        if (controller) controller.abort();
        resolve(null);
    }, timeoutMs);
    Promise.resolve()
        .then(() => fetchImpl(url, controller ? { signal: controller.signal } : undefined))
        .then((response) => (response && response.ok && typeof response.text === 'function' ? response.text() : null))
        .then((text) => (typeof text === 'string' ? parseCueStarts(text) : null))
        .catch(() => null)
        .then((times) => {
            clearTimeout(timer);
            resolve(times);
        });
});

// baixa régua e candidatas juntas e acerta; qualquer falha devolve a lista como estava
const syncToReference = ({ ranked, all, video, deadline, fetchImpl }) => {
    if (ranked.length === 0) return Promise.resolve(ranked);
    // a primeira já é da mesma versão do vídeo: nada a acertar
    if (referenceTrust(ranked[0], video) === 'exact') return Promise.resolve(ranked);
    const references = referencesFor(all, video);
    const remaining = deadline - Date.now();
    if (references.length === 0 || remaining < MIN_SYNC_MS) return Promise.resolve(ranked);
    const urls = [...new Set(references.map(({ subtitle }) => subtitle.url).concat(ranked.slice(0, MAX_CANDIDATES).map(({ url }) => url)))];
    return Promise.all(urls.map((url) => fetchCues(url, Math.min(remaining, DOWNLOAD_TIMEOUT_MS), fetchImpl)))
        .then((lists) => alignRanked(ranked, references, new Map(urls.map((url, index) => [url, lists[index]])), video))
        .catch(() => ranked);
};

/**
 * Legendas do Brasil (sem nenhuma, as de Portugal) para este vídeo, da mesma versão primeiro, acertadas pela régua quando dá
 * (campo `shift`). Nunca falha: sem resposta dos addons no tempo, devolve [] e o player fica com
 * as que o core trouxer.
 * @param {number} budgetMs tempo máximo até a lista acertada (sem tempo para a régua, vai sem acerto)
 */
const matchSubtitles = ({ addons, type, videoId, stream, timeoutMs = TIMEOUT_MS, budgetMs = SYNC_BUDGET_MS, fetchImpl, searchAccounts = searchAccountSubtitles }) => {
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (doFetch === null || typeof type !== 'string' || typeof videoId !== 'string') return Promise.resolve([]);
    const deadline = Date.now() + budgetMs;
    const video = videoRelease(stream);
    const sources = (Array.isArray(addons) ? addons : []).filter((addon) => supportsSubtitles(addon, type, videoId));
    return Promise.all([
        Promise.all(sources.map((addon) => fetchSubtitles(subtitlesUrl(addon.transportUrl, type, videoId, video), timeoutMs, doFetch))),
        searchAccounts(videoId).catch(() => []),
    ])
        .then(([lists, found]) => {
            const all = lists.flat().filter((subtitle) => subtitle && typeof subtitle.url === 'string');
            const ranked = rankSubtitles(inPortuguese(all), video);
            const accounts = rankSubtitles(found, video).slice(0, MAX_ACCOUNT);
            const sync = () => syncToReference({ ranked, all, video, deadline, fetchImpl: doFetch });
            if (accounts.length === 0) return sync();
            // só há de Portugal nos addons: a do Brasil vai antes, seja de que versão for
            if (ranked.length === 0 || !isBrazilian(ranked[0])) return accounts.concat(ranked);
            const mixed = rankSubtitles(ranked.concat(accounts), video);
            if (referenceTrust(mixed[0], video) === 'exact') return mixed;
            // As de conta não são baixadas para medir (gastaria o limite). Se a régua acertou uma
            // dos addons, ela ganha de uma de conta feita para outra versão.
            return sync().then((synced) => (synced === ranked ? mixed : synced.concat(accounts)));
        })
        .catch(() => []);
};

module.exports = { matchSubtitles, rankSubtitles, videoRelease, subtitlesUrl, supportsSubtitles, referencesFor, alignRanked };
