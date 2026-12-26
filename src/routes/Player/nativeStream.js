// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Funções puras do player nativo (testáveis sem DOM).

const requestHeaders = (stream) => {
    const request = stream && stream.behaviorHints && stream.behaviorHints.proxyHeaders && stream.behaviorHints.proxyHeaders.request;
    return request && typeof request === 'object' && Object.keys(request).length > 0 ? request : null;
};

/**
 * O core troca o link que pede cabeçalhos por um endereço do streaming server
 * (…/proxy/d=<site>&h=<Nome:Valor>/caminho), que o motor da TV não atende. Aqui volta a ser o link
 * original com os cabeçalhos, que o player nativo manda sozinho.
 */
const unproxied = (stream) => {
    const match = stream && typeof stream.url === 'string' ? /^https?:\/\/[^/]+\/proxy\/([^/]+)(\/.*)$/i.exec(stream.url) : null;
    if (match === null) return stream;
    const options = new URLSearchParams(match[1]);
    const origin = options.get('d');
    if (origin === null || !/^https?:\/\//i.test(origin)) return stream;
    const request = Object.fromEntries(options.getAll('h')
        .filter((header) => header.indexOf(':') > 0)
        .map((header) => [header.slice(0, header.indexOf(':')), header.slice(header.indexOf(':') + 1).trim()]));
    return { ...stream, url: `${origin}${match[2]}`, deepLinks: undefined, behaviorHints: { ...stream.behaviorHints, proxyHeaders: { request } } };
};

/** { url: { Referer: … } } das fontes que pedem cabeçalhos (as outras ficam de fora). */
const nativeHeaders = (streams, serverUrl) => Object.fromEntries(streams
    .filter((stream) => requestHeaders(stream) !== null)
    .map((stream) => [nativeStreamUrl(stream, serverUrl), requestHeaders(stream)])
    .filter(([url]) => typeof url === 'string'));

/**
 * URL que o player nativo abre. HTTP/debrid: a própria URL. Torrent: o streaming server local
 * (Rivulet) em /{infoHash}/{fileIdx}, com os trackers do addon para achar fontes mais rápido.
 */
const nativeStreamUrl = (stream, serverUrl) => {
    if (!stream) return null;
    // link que pede cabeçalhos: vai o original, e o player manda os cabeçalhos (nativeHeaders)
    if (requestHeaders(stream) !== null && typeof stream.url === 'string' && /^https?:\/\//i.test(stream.url)) return stream.url;
    const external = stream.deepLinks && stream.deepLinks.externalPlayer && stream.deepLinks.externalPlayer.streaming;
    if (typeof external === 'string' && external.length > 0) return external;
    if (typeof stream.url === 'string' && /^https?:\/\//i.test(stream.url)) return stream.url;
    if (typeof stream.infoHash !== 'string' || stream.infoHash.length === 0) return null;
    const base = serverUrl.endsWith('/') ? serverUrl : `${serverUrl}/`;
    const fileIdx = Number.isInteger(stream.fileIdx) ? stream.fileIdx : 0;
    const trackers = (Array.isArray(stream.sources) ? stream.sources : [])
        .filter((source) => typeof source === 'string' && source.startsWith('tracker:'))
        .map((source) => `tr=${encodeURIComponent(source.slice('tracker:'.length))}`);
    return `${base}${stream.infoHash.toLowerCase()}/${fileIdx}${trackers.length > 0 ? `?${trackers.join('&')}` : ''}`;
};

/** De onde continuar (ms): o ponto salvo, se for o mesmo vídeo; senão do início. */
const resumeTime = (player) => {
    const item = player && player.libraryItem;
    const path = player && player.selected && player.selected.streamRequest && player.selected.streamRequest.path;
    if (!item || !path || item.state.video_id !== path.id) return 0;
    return Math.max(0, item.state.timeOffset || 0);
};

// Só legendas do Brasil. "por"/"pt" é português de Portugal (no OpenSubtitles o do Brasil é "pob")
// e nunca entra, nem quando é a única: para o app, é como se o vídeo não tivesse legenda.
// O player nativo tenta uma por uma e fica com a primeira que baixar e for válida.
const BRAZILIAN = /^(pob|pb|pt[-_]?br|ptbr|bra[sz]il|portugu.*(bra[sz]il|\bbr\b))/i;
const isBrazilian = (subtitle) => BRAZILIAN.test(String((subtitle && subtitle.lang) || ''));
const brazilianOnly = (subtitles) => subtitles.filter(isBrazilian);
const MAX_SUBTITLES = 8;

// O acerto medido pela régua (subtitleMatch/subtitleSync) vai junto: o player desloca a legenda
// antes de mostrar.
const brazilianSubtitles = (lists) => {
    const seen = new Set();
    const ranked = [];
    for (const subtitle of brazilianOnly(lists.flat())) {
        if (!subtitle || typeof subtitle.url !== 'string' || subtitle.url.length === 0 || seen.has(subtitle.url)) continue;
        const lang = String(subtitle.lang);
        seen.add(subtitle.url);
        ranked.push(Array.isArray(subtitle.shift) && subtitle.shift.length > 0 ? { url: subtitle.url, lang, shift: subtitle.shift } : { url: subtitle.url, lang });
    }
    return ranked.slice(0, MAX_SUBTITLES);
};

// Já foi ao ar? Sem data (alguns addons não mandam), considera que sim.
const aired = (video, now) => {
    const released = video.released ? new Date(video.released).getTime() : NaN;
    return !Number.isFinite(released) || released <= now;
};

/**
 * Próximo episódio na ordem temporada/episódio. Especiais (temporada 0) só seguem especiais.
 * @returns {object|null} o vídeo seguinte, ou null no último episódio / filme / quando o seguinte
 *   ainda não foi lançado (série em exibição)
 */
const nextEpisode = (videos, currentId, now = Date.now()) => {
    if (!Array.isArray(videos) || typeof currentId !== 'string') return null;
    const current = videos.find((video) => video && video.id === currentId);
    if (!current || typeof current.season !== 'number' || typeof current.episode !== 'number') return null;
    const specials = current.season === 0;
    const ordered = videos
        .filter((video) => video && typeof video.season === 'number' && typeof video.episode === 'number' && (video.season === 0) === specials)
        .sort((a, b) => a.season - b.season || a.episode - b.episode);
    const index = ordered.findIndex((video) => video.id === currentId);
    const next = index >= 0 ? ordered[index + 1] : undefined;
    return next !== undefined && aired(next, now) ? next : null;
};

/** Etiqueta do episódio ao lado do nome: "T2EP4"; especiais: "Especial EP3"; filme: "". */
const episodeTag = (video) => {
    if (!video || typeof video.season !== 'number' || typeof video.episode !== 'number') return '';
    return video.season === 0 ? `Especial EP${video.episode}` : `T${video.season}EP${video.episode}`;
};

// "Episode 3", "Episódio 3", "Ep. 3", "E03", "3": o addon não tem o nome de verdade
const GENERIC_TITLE = /^(?:(?:episode|epis[oó]dio|cap[ií]tulo|ep\.?|e)\s*#?\s*)?\d+$/i;

/** Nome do episódio para mostrar ao lado da etiqueta ("Piloto"); '' se não tiver um de verdade. */
const episodeTitle = (video) => {
    if (!video || typeof video.season !== 'number' || typeof video.episode !== 'number') return '';
    const raw = typeof video.title === 'string' && video.title.trim().length > 0 ? video.title : video.name;
    const title = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
    if (title.length === 0 || GENERIC_TITLE.test(title) || title.toLowerCase() === episodeTag(video).toLowerCase()) return '';
    return title;
};

/** Episódio a partir do link da tela dele (…/{id}/{videoId}). */
const videoFromHref = (videos, href) => {
    if (!Array.isArray(videos) || typeof href !== 'string') return null;
    const last = href.split('?')[0].split('/').pop();
    let id = last;
    try {
        id = decodeURIComponent(last);
    } catch (_) {
        // link malformado: compara como está
    }
    return videos.find((video) => video && video.id === id) ?? null;
};

/**
 * Rota do player para um episódio (o mesmo formato do deepLinks.player do core). Sem o addon da
 * fonte ou o do título o core não sabe qual episódio está tocando (nem salva o progresso): null.
 */
const playerPath = ({ encodedStream, streamTransportUrl, metaTransportUrl, type, id, videoId }) => {
    const parts = [encodedStream, streamTransportUrl, metaTransportUrl, type, id, videoId];
    if (!parts.every((part) => typeof part === 'string' && part.length > 0)) return null;
    return `/player/${parts.map((part) => encodeURIComponent(part)).join('/')}`;
};

/** Rota da tela de um episódio. */
const episodePath = ({ type, id, videoId }) => `/detail/${encodeURIComponent(type)}/${encodeURIComponent(id)}/${encodeURIComponent(videoId)}`;

/**
 * O evento do player nativo é deste episódio? Ele manda a etiqueta ("T2EP4") do que está
 * tocando: logo depois do "Próximo" ele já toca o seguinte enquanto a página ainda está no
 * anterior, e o tempo de um episódio não pode ir parar no outro. Sem etiqueta (versão antiga do
 * app), aceita.
 */
const sameEpisode = (detail, episode) => !detail || typeof detail.episode !== 'string' || detail.episode === episode;

module.exports = { nativeStreamUrl, nativeHeaders, unproxied, resumeTime, brazilianSubtitles, nextEpisode, episodeTag, episodeTitle, videoFromHref, playerPath, episodePath, sameEpisode, brazilianOnly };
