// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Pontua um stream já analisado. Retorna -Infinity para streams que não servem
// (idioma errado, codec que a TV não toca, torrent sem streaming server, sem seeds).

const RESOLUTION_POINTS = { 2160: 100, 1440: 90, 1080: 80, 720: 55, 480: 25 };
const UNKNOWN_RESOLUTION_POINTS = 40;

const languagePoints = (p, audio) => {
    if (audio === 'dub') {
        if (!p.dubbed) return -Infinity;
        return p.dual ? 5 : 10; // dublado "puro" costuma ter a faixa PT como padrão
    }
    // legendado: precisa do áudio original
    if (p.dubbed && !p.dual) return -Infinity;
    return p.subbedPt ? 15 : 0; // legenda PT embutida é melhor; senão vem dos addons de legenda
};

const qualityPoints = (p, device) => {
    if (p.resolution === null) return UNKNOWN_RESOLUTION_POINTS;
    if (p.resolution > device.maxResolution) {
        // a TV não aproveita: mesma nota da resolução máxima, menos o custo de banda
        return (RESOLUTION_POINTS[device.maxResolution] || UNKNOWN_RESOLUTION_POINTS) - 10;
    }
    return RESOLUTION_POINTS[p.resolution] || UNKNOWN_RESOLUTION_POINTS;
};

// PC Boost na rede local: arquivo pronto no PC vai para o topo; torrent baixado pelo PC ganha do
// mesmo torrent tocado pela TV (o PC tem banda, CPU e disco melhores), mas seeds ainda contam.
const PC_FILE_POINTS = 200;
const PC_BOOST_POINTS = 70;

const torrentPoints = (seeders) => {
    if (seeders === null) return 5;
    return Math.min(50, 12 * Math.log2(seeders + 1));
};

const speedPoints = (p, device) => {
    if (p.local === 'file') return PC_FILE_POINTS;
    if (p.local === 'boost') return p.seeders === 0 ? -Infinity : PC_BOOST_POINTS + torrentPoints(p.seeders);
    if (p.kind === 'http') return p.cached ? 60 : 40;
    if (p.kind === 'torrent') {
        if (!device.torrents) return -Infinity;
        if (p.seeders === 0) return -Infinity;
        return torrentPoints(p.seeders);
    }
    return -Infinity; // YouTube/links externos: fora do fluxo automático
};

const compatibilityPoints = (p, device) => {
    if (p.hevc && !device.hevc) return -Infinity;
    if (p.av1 && !device.av1) return -Infinity;
    if (p.notWebReady && !device.nativePlayer) return -Infinity;
    // áudio que o player desta TV não decodifica (ex.: AC3/DTS no navegador) = vídeo mudo
    if (p.audioCodec && device.audio && device.audio[p.audioCodec] === false) return -Infinity;
    let points = 0;
    if (p.hdr && !device.hdr) points -= 20; // toca, mas com cores lavadas
    if (p.cam) points -= 300;
    if (p.sizeMb !== null && p.sizeMb > 20 * 1024) points -= 20; // arquivos gigantes demoram para bufferizar
    return points;
};

const scoreStream = (parsed, { audio, device }) => {
    const parts = [
        languagePoints(parsed, audio),
        speedPoints(parsed, device),
        compatibilityPoints(parsed, device),
    ];
    if (parts.some((value) => value === -Infinity)) return -Infinity;
    return parts.reduce((sum, value) => sum + value, 0) + qualityPoints(parsed, device);
};

module.exports = scoreStream;
