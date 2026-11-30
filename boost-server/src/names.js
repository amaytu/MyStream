// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Funções puras para entender nomes de arquivos/torrents e casar com o ID do Stremio
// (tt1234567 para filme, tt1234567:temporada:episódio para série).

import path from 'node:path';
import ptt from 'parse-torrent-title';

export const VIDEO_EXTENSIONS = new Set(['.mp4', '.m4v', '.mkv', '.webm', '.avi', '.mov', '.ts', '.m2ts', '.wmv']);

export const isVideo = (name) => VIDEO_EXTENSIONS.has(path.extname(name).toLowerCase()) && !/\bsample\b/i.test(name);

const IMDB = /\b(tt\d{7,9})\b/;

/** Lê título, ano, temporada/episódio, resolução e idioma do nome (e da pasta, para séries). */
export const parseName = (filePath) => {
    const base = path.basename(filePath);
    const parent = path.basename(path.dirname(filePath));
    const parsed = ptt.parse(base);
    const parentParsed = ptt.parse(parent);
    const imdbMatch = IMDB.exec(base) || IMDB.exec(parent);
    // "Série/Season 2/S02E05.mkv": o título vem da pasta de cima
    let title = parsed.title;
    if (!title || /^(s\d+e\d+|ep?\s*\d+|\d+)$/i.test(title)) title = parentParsed.title || path.basename(path.dirname(path.dirname(filePath)));
    const season = parsed.season ?? parentParsed.season ?? null;
    const episode = parsed.episode ?? null;
    return {
        // "Breaking Bad Dublado" → "Breaking Bad" (a busca no Cinemeta não acharia com o idioma)
        title: title ? title.replace(/\b(dublado|legendado|dual( audio)?|nacional|pt-?br)\b/gi, '').replace(/\s+/g, ' ').trim() : base,
        year: parsed.year ?? parentParsed.year ?? null,
        season: Array.isArray(season) ? season[0] : season,
        episode: Array.isArray(episode) ? episode[0] : episode,
        resolution: parsed.resolution ?? parentParsed.resolution ?? null,
        language: languageOf(`${parent} ${base}`),
        imdbId: imdbMatch ? imdbMatch[1] : null,
        type: episode !== null && episode !== undefined ? 'series' : 'movie',
    };
};

/** 'dub' | 'sub' | 'dual' | null — mesmas palavras que o AutoSource da TV entende. */
export const languageOf = (text) => {
    const t = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (/\b(dual|dual ?audio|multi)\b/.test(t)) return 'dual';
    if (/(dublad|\bdub\b|nacional)/.test(t)) return 'dub';
    if (/legendad/.test(t)) return 'sub';
    return null;
};

/** Tag de idioma escrita no título do stream (o parseStream da TV lê estas palavras). */
export const languageTag = (language) => ({ dub: 'DUBLADO PT-BR', dual: 'DUAL PT-BR', sub: 'LEGENDADO' }[language] || '');

/** "tt123:1:2" → { imdbId, season, episode } */
export const parseStremioId = (id) => {
    const [imdbId, season, episode] = String(id).split(':');
    return {
        imdbId,
        season: season !== undefined ? Number(season) : null,
        episode: episode !== undefined ? Number(episode) : null,
    };
};

const simplify = (text) => String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

/** Escolhe o resultado do Cinemeta mais parecido (nome igual e ano mais próximo). */
export const bestMetaMatch = (metas, { title, year }) => {
    const wanted = simplify(title);
    let best = null;
    let bestScore = -Infinity;
    for (const meta of metas || []) {
        const name = simplify(meta.name || '');
        let score = 0;
        if (name === wanted) score += 100;
        else if (name.startsWith(wanted) || wanted.startsWith(name)) score += 40;
        else continue;
        const metaYear = parseInt(String(meta.releaseInfo || meta.year || ''), 10);
        if (year && metaYear) score -= Math.min(30, Math.abs(metaYear - year) * 10);
        if (score > bestScore) {
            bestScore = score;
            best = meta;
        }
    }
    return best && bestScore >= 40 ? best.id : null;
};

export const humanSize = (bytes) => {
    if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
    return `${Math.round(bytes / 1024 ** 2)} MB`;
};
