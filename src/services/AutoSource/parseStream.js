// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { saysAds } = require('./adCopies');
const { isWebPage, onlyIndianAudio } = require('./hdHub');

// Extrai características de um stream a partir do que os addons escrevem em name/title/description.
// Os addons não seguem um padrão, então tudo aqui é heurística tolerante.

const normalize = (text) => text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

const RESOLUTIONS = [
    [2160, /\b(2160p|4k|uhd)\b/],
    [1440, /\b1440p\b/],
    [1080, /\b(1080p|fhd|full ?hd)\b/],
    [720, /\b(720p|hd ?rip)\b|\bhd\b/],
    [480, /\b(480p|576p|sd)\b/],
];

// Addons de lançamentos brasileiros (neles, DUAL = português + áudio original).
const BRAZILIAN_ADDONS = /brazuca|brazilian|mico|dublad|fenix|iracema|cinetorrent|frost/i;
// Sites brasileiros dentro do Torrentio ("⚙️ BluDV"): o título diz só "DUAL".
const BRAZILIAN_SITES = /^(comando|bludv|mico)/i;

// Sites de vídeo pronto: o rótulo "Legendado" quer dizer só "áudio original". Conferido em dez/2026
// abrindo 4 vídeos do FenixFlix: em 3 não havia legenda em português na imagem nem em faixa
// separada (I Play Rocky só tinha uma em inglês).
const VIDEO_SITES = /fenix|iracema|frost/i;

// Gravação de cinema (CAM, telesync, telecine) e cópia de divulgação (screener).
const CINEMA = /\b((hd|hq)?[ -]?cam([ -]?rip)?|(hd|hq)[ -]?t[sc]([ -]?rip)?|t[sc]([ -]?rip)?|telesync|telecine|pre[ -]?dvd([ -]?rip)?|(dvd|bd|web|hd)?[ -]?scr|screener|workprint)\b/;
// Versão de casa escrita por extenso. "WEB" sozinho não vale: é o que os arquivos falsos usam.
const HOME_RELEASE = /\b(web[ ._-]?(dl|rip)|blu[ ._-]?ray|bd[ ._-]?(rip|remux)|br[ ._-]?rip|dvd[ ._-]?rip|remux)\b/;
// torrent-isca: o "vídeo" se chama readme.mkv
const FAKE = /\breadme\.(mkv|mp4|avi)\b/;
const YEAR = /\b(19|20)\d{2}\b/;
// Só o que vem depois do ano descreve a versão: o filme "Cam" (2018) não é gravação de cinema.
const isCinema = (text) => text.split('\n').some((line) => {
    const year = YEAR.exec(line);
    return CINEMA.test((year ? line.slice(year.index + 4) : line).replace(/[._]/g, ' '));
});

// MyStream PC Boost (servidor no computador, pasta boost-server/). O add-on dele marca no título
// se a fonte é um arquivo completo no disco do PC ou um torrent que o PC baixa e repassa.
const PC_BOOST_ADDON = 'community.mystream.boost';
const pcSource = (addonId, text) => {
    if (/\[pc-file\]/.test(text)) return 'file';
    if (/\[pc-boost\]/.test(text)) return 'boost';
    return addonId === PC_BOOST_ADDON ? 'file' : null;
};

// Codec de áudio escrito no nome do lançamento. O player do navegador não toca AC3/E-AC3/DTS/TrueHD;
// o player nativo da TV toca AC3/E-AC3/DTS (decodificador de hardware).
const AUDIO_CODECS = [
    ['truehd', /\b(truehd|true ?hd|atmos)\b/],
    ['dts', /\bdts(-?hd|-?x|-?ma)?\b/],
    ['eac3', /\b(e-?ac-?3|ddp(?=\d|\b)|dd\+|dolby digital plus)/],
    ['ac3', /\b(ac-?3|dd ?5[ .]1|dolby digital)\b/],
];

// Vídeo em ".ts" (MPEG-TS) não é gravação de cinema ("TS" = telesync). A extensão vem em
// minúsculas no fim do nome; no filename o fim é sempre a extensão.
const withoutTsExtension = (stream) => [
    ...[stream.name, stream.title, stream.description].map((part) => (typeof part === 'string' ? part.replace(/\.m?2?ts(?=\s|$)/g, '') : '')),
    stream.behaviorHints && typeof stream.behaviorHints.filename === 'string' ? stream.behaviorHints.filename.replace(/\.m?2?ts$/i, '') : '',
].join('\n');

const parseSize = (text) => {
    const match = text.match(/(?:💾\s*)?(\d+(?:[.,]\d+)?)\s*(gb|gib|mb|mib)\b/);
    if (!match) return null;
    const value = parseFloat(match[1].replace(',', '.'));
    return match[2].startsWith('g') ? value * 1024 : value; // MB
};

const parseSeeders = (text) => {
    const match = text.match(/👤\s*(\d+)/) || text.match(/\bseed(?:ers|s)?\s*[:=]?\s*(\d+)/);
    return match ? parseInt(match[1], 10) : null;
};

const parseStream = (stream, addon = {}) => {
    const raw = [stream.name, stream.title, stream.description, stream.behaviorHints && stream.behaviorHints.filename]
        .filter((part) => typeof part === 'string')
        .join('\n');
    const text = normalize(raw);

    const resolution = (RESOLUTIONS.find(([, re]) => re.test(text)) || [null])[0];
    const dual = /\b(dual|dual ?audio|multi ?audio|multi)\b/.test(text);
    const subbedLabel = /(legendad|sub(s|title)?s? ?pt|pt-?br ?subs?)/.test(text);
    // "PT-BR"/bandeira sozinhos são ambíguos (podem ser da legenda): só contam como dublado se não for legendado
    const dubExplicit = /(dublad|nacional)/.test(text);
    // "Dub" em inglês não diz o idioma: lançamentos russos marcam "Dub" na dublagem russa
    const dubHint = /(pt-?br|portugues|🇧🇷|\bptbr\b)/.test(text);
    // "DUAL" sozinho não diz quais idiomas (há DUAL russo/inglês, por exemplo): só conta como
    // dublado com indício de português ou vindo de um addon brasileiro.
    // o core entrega o addon com o nome em manifest; os selos, com o nome direto
    const addonName = addon.name || (addon.manifest && addon.manifest.name) || '';
    const addonId = addon.id || (addon.manifest && addon.manifest.id) || null;
    const local = pcSource(addonId, text);
    // fonte do PC: o nome do addon de origem vem no texto ("⚙️ Brazuca Torrents")
    const origin = (/⚙️\s*([^\n🖥]+)/u.exec(text) || [])[1] || '';
    const upstream = local === 'boost' ? origin : '';
    const brazilianAddon = BRAZILIAN_ADDONS.test(addonName) || BRAZILIAN_ADDONS.test(upstream) || BRAZILIAN_SITES.test(origin);
    const dubWord = /\bdub\b/.test(text) && (dubHint || brazilianAddon);
    const dubbed = dubExplicit || dubWord || (dual && (dubHint || brazilianAddon)) || (dubHint && !subbedLabel);
    const videoSite = VIDEO_SITES.test(addonName) || VIDEO_SITES.test(upstream);

    let kind = 'other';
    if (typeof stream.url === 'string') kind = 'http';
    else if (typeof stream.infoHash === 'string') kind = 'torrent';

    return {
        stream,
        addonName: addonName || null,
        addonId,
        kind,
        // 'file' (arquivo no PC) | 'boost' (torrent baixado pelo PC) | null
        local,
        resolution,
        dubbed,
        dual,
        // a legenda em português vem no arquivo
        subbedPt: subbedLabel && !videoSite,
        // no FenixFlix o ⚡ é o nome de um servidor ("⚡ Zeus"), não um torrent já no debrid
        cached: !videoSite && /\[(rd|ad|pm|tb|dl|ed|oc|pk)\+\]|⚡|\bcached\b|\binstant\b/.test(text),
        cam: isCinema(normalize(withoutTsExtension(stream))),
        homeRelease: HOME_RELEASE.test(text),
        videoSite,
        // propaganda gravada na imagem: toca só se não houver outra
        ads: saysAds(text),
        fake: FAKE.test(text) || isWebPage(addonId, stream.url),
        indianOnly: onlyIndianAudio(addonId, text),
        hevc: /\b(x265|h\.?265|hevc)\b/.test(text),
        av1: /\bav1\b/.test(text),
        hdr: /\b(hdr10\+?|hdr|dolby ?vision|dovi|dv)\b/.test(text),
        // Dolby Vision; com HDR10 junto (perfil 8 / "DV HDR") a TV sem DV ainda mostra a imagem
        dolbyVision: /\b(dolby ?vision|dovi|dv)\b/.test(text),
        hdr10: /\bhdr(10\+?)?\b/.test(text),
        tenBit: /\b10 ?-?bits?\b/.test(text),
        sizeMb: parseSize(text),
        seeders: parseSeeders(raw.toLowerCase()),
        notWebReady: Boolean(stream.behaviorHints && stream.behaviorHints.notWebReady),
        // o link só abre com cabeçalhos que o navegador não deixa mandar (o player nativo manda)
        needsHeaders: Boolean(stream.behaviorHints && stream.behaviorHints.proxyHeaders && stream.behaviorHints.proxyHeaders.request),
        audioCodec: (AUDIO_CODECS.find(([, re]) => re.test(text)) || [null])[0],
    };
};

module.exports = parseStream;
