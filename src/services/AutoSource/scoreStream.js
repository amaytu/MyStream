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
    // 4K numa TV que não é 4K: o decodificador costuma não dar conta (na Mi TV 720p o HEVC 4K
    // falhou com erro de decodificação). Só como último recurso, abaixo até do 480p.
    if (p.resolution >= 2160 && device.maxResolution < 2160) return 15;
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

// Arquivo grande em enxame pequeno: cada GB a mais é mais tempo dependendo dos poucos seeders, e
// é aí que o vídeo trava. Até -20 (6 GB com 14 seeders ≈ -10); com 25+ seeders não conta.
const SMALL_SWARM = 25;
const swarmPoints = (p) => {
    if (p.seeders === null || p.sizeMb === null || p.seeders >= SMALL_SWARM) return 0;
    const gb = p.sizeMb / 1024;
    return -Math.min(20, gb * 4 * ((SMALL_SWARM - p.seeders) / SMALL_SWARM));
};

// Vídeo pronto muito grande (o HdHub tem 1080p de 19 GB) trava no Wi-Fi da TV: até -20, para a
// cópia menor da mesma resolução ganhar.
const COMFORTABLE_GB = 6;
const directPoints = (p) => (p.sizeMb === null ? 0 : -Math.min(20, Math.max(0, p.sizeMb / 1024 - COMFORTABLE_GB) * 2));

const speedPoints = (p, device) => {
    if (p.local === 'file') return PC_FILE_POINTS;
    if (p.local === 'boost') return p.seeders === 0 ? -Infinity : PC_BOOST_POINTS + torrentPoints(p.seeders);
    if (p.kind === 'http') return (p.cached ? 60 : 40) + directPoints(p);
    if (p.kind === 'torrent') {
        if (!device.torrents) return -Infinity;
        if (p.seeders === 0) return -Infinity;
        return torrentPoints(p.seeders) + swarmPoints(p);
    }
    return -Infinity; // YouTube/links externos: fora do fluxo automático
};

// Maior que qualquer diferença entre fontes: a cópia com propaganda fica atrás de todas as limpas.
const AD_COPY_POINTS = 250;
// mesma ideia: só dublagem indiana fica atrás de tudo que tem o áudio original
const INDIAN_ONLY_POINTS = 250;

const compatibilityPoints = (p, device) => {
    let points = 0;
    // gravação de cinema nunca entra (arquivo do próprio PC é escolha da pessoa)
    if (p.fake) return -Infinity;
    if (p.cam && p.local !== 'file') return -Infinity;
    if (p.hevc && !device.hevc) return -Infinity;
    if (p.av1 && !device.av1) return -Infinity;
    // HEVC 10-bit (HDR é sempre 10-bit) num decodificador só 8-bit: toca o áudio com a tela preta
    if (p.hevc && (p.tenBit || p.hdr) && device.hevc10 === false) return -Infinity;
    // Dolby Vision sem camada HDR10 (perfil 5) numa TV sem DV: não há decodificador, tela preta
    if (p.dolbyVision && !device.dolbyVision) {
        if (!p.hdr10) return -Infinity;
        points -= 15; // "DV HDR": mostra a camada HDR10, mas é a aposta mais arriscada
    }
    if ((p.notWebReady || p.needsHeaders) && !device.nativePlayer) return -Infinity;
    // áudio que o player desta TV não decodifica (ex.: AC3/DTS no navegador) = vídeo mudo
    if (p.audioCodec && device.audio && device.audio[p.audioCodec] === false) return -Infinity;
    if (p.ads) points -= AD_COPY_POINTS;
    if (p.indianOnly) points -= INDIAN_ONLY_POINTS;
    if (p.hdr && !device.hdr) points -= 20; // toca, mas com cores lavadas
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
