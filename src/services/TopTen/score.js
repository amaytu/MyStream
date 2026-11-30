// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Top 10 "mais assistidos agora": regras puras (testadas em tests/topTen.spec.js).
//
// Popularidade = quantas pessoas estão semeando AGORA o conteúdo mais recente do título:
//   - filme: as fontes do próprio filme;
//   - série/anime: as fontes do episódio lançado mais recentemente (é o que está sendo visto).
// Pontuação = soma dos seeds das 5 maiores fontes distintas (por infoHash). Somar só as 5 maiores
// evita que um título com 80 lançamentos minúsculos passe na frente de um com 3 enormes.

const TOP_SOURCES = 5;
const TOP_SIZE = 10;
// sem seeds suficientes, a lista não aparece (melhor nada que um "Top 10" de 2 itens)
const MIN_RANKED = 5;

const seedersOf = (stream) => {
    const text = [stream && stream.name, stream && stream.title, stream && stream.description].filter((part) => typeof part === 'string').join('\n');
    const match = /👤\s*(\d+)/.exec(text) || /\bseed(?:ers|s)?\s*[:=]?\s*(\d+)/i.exec(text);
    return match ? parseInt(match[1], 10) : 0;
};

/** Pontos de um título a partir das fontes de todos os add-ons. */
const scoreStreams = (streams) => {
    const best = new Map(); // infoHash -> maior número de seeds visto
    for (const stream of Array.isArray(streams) ? streams : []) {
        if (!stream || typeof stream.infoHash !== 'string') continue;
        const hash = stream.infoHash.toLowerCase();
        best.set(hash, Math.max(best.get(hash) || 0, seedersOf(stream)));
    }
    return [...best.values()].sort((a, b) => b - a).slice(0, TOP_SOURCES).reduce((sum, value) => sum + value, 0);
};

/** Episódio lançado mais recentemente (ignora os que ainda não saíram e os especiais). */
const latestEpisodeId = (meta, now = Date.now()) => {
    const videos = meta && Array.isArray(meta.videos) ? meta.videos : [];
    let best = null;
    let bestTime = -Infinity;
    for (const video of videos) {
        if (!video || typeof video.id !== 'string') continue;
        if (video.season === 0) continue; // especiais
        const time = Date.parse(video.released);
        if (Number.isFinite(time) && time > now) continue; // ainda não lançado
        const order = Number.isFinite(time) ? time : (video.season || 0) * 10000 + (video.episode || 0);
        if (order >= bestTime) {
            bestTime = order;
            best = video.id;
        }
    }
    return best;
};

/**
 * Ordena e corta. Empate: mantém a ordem do catálogo (que já é por popularidade).
 * @param {Array<{ id: string, score: number }>} scored na ordem do catálogo
 * @returns {string[]} ids do Top 10 (vazio se não houver dados suficientes)
 */
const rank = (scored) => {
    const ranked = scored
        .map((entry, index) => ({ ...entry, index }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .slice(0, TOP_SIZE)
        .map((entry) => entry.id);
    return ranked.length >= MIN_RANKED ? ranked : [];
};

/** Catálogos que ganham Top 10: Cinemeta (top/lançamentos, com ou sem gênero) e Anime Kitsu. */
const supportsTopTen = (transportUrl, type, catalogId) => {
    const url = decodeURIComponent(String(transportUrl || ''));
    if (/v3-cinemeta\.strem\.io/.test(url)) return (type === 'movie' || type === 'series') && (catalogId === 'top' || catalogId === 'year');
    if (/anime-kitsu/.test(url)) return /^kitsu-anime-(popular|trending|rating|airing)/.test(String(catalogId));
    return false;
};

module.exports = { seedersOf, scoreStreams, latestEpisodeId, rank, supportsTopTen, TOP_SIZE, MIN_RANKED };
