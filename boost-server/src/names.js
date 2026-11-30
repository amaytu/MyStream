// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Funções puras para entender nomes de arquivos/torrents e casar com o ID do Stremio
// (tt1234567 para filme, tt1234567:temporada:episódio para série).

import path from 'node:path';
import ptt from 'parse-torrent-title';

export const VIDEO_EXTENSIONS = new Set(['.mp4', '.m4v', '.mkv', '.webm', '.avi', '.mov', '.ts', '.m2ts', '.wmv']);

export const isVideo = (name) => VIDEO_EXTENSIONS.has(path.extname(name).toLowerCase()) && !/\bsample\b/i.test(name);

const IMDB = /\b(tt\d{7,9})\b/;
// anime do catálogo Anime Kitsu: "[kitsu-12345]" ou "kitsu:12345" no nome do arquivo/pasta
const KITSU = /\bkitsu[-: ]?(\d+)\b/i;

/** Lê título, ano, temporada/episódio, resolução e idioma do nome (e da pasta, para séries). */
export const parseName = (filePath) => {
    const base = path.basename(filePath);
    const parent = path.basename(path.dirname(filePath));
    const parsed = ptt.parse(base);
    const parentParsed = ptt.parse(parent);
    const imdbMatch = IMDB.exec(base) || IMDB.exec(parent);
    const kitsuMatch = KITSU.exec(base) || KITSU.exec(parent);
    // "Série/Season 2/S02E05.mkv": o título vem da pasta de cima
    let title = parsed.title;
    if (!title || /^(s\d+e\d+|ep?\s*\d+|\d+)$/i.test(title)) title = parentParsed.title || path.basename(path.dirname(path.dirname(filePath)));
    const season = parsed.season ?? parentParsed.season ?? null;
    // anime com numeração absoluta: "[Grupo] Título - 05 (1080p)", "Título EP 12"
    const absolute = /\s-\s(\d{1,4})(?:v\d)?(?=\s|\[|\(|\.|$)/.exec(base) || /\b(?:ep|episodio|episode)\.?\s*(\d{1,4})\b/i.exec(base);
    const episode = parsed.episode ?? (absolute ? Number(absolute[1]) : null);
    if (absolute && title) title = title.replace(/\s-\s\d{1,4}.*$/, '').replace(/\s*\b(ep|episodio|episode)\.?\s*\d+.*$/i, '');
    return {
        // "Breaking Bad Dublado" → "Breaking Bad" (a busca no Cinemeta não acharia com o idioma)
        title: title ? title.replace(/\b(dublado|legendado|dual( audio)?|nacional|pt-?br)\b/gi, '').replace(/^\[[^\]]*\]\s*/, '').replace(/\s+/g, ' ').trim() : base,
        year: parsed.year ?? parentParsed.year ?? null,
        season: Array.isArray(season) ? season[0] : season,
        episode: Array.isArray(episode) ? episode[0] : episode,
        resolution: parsed.resolution ?? parentParsed.resolution ?? null,
        language: languageOf(`${parent} ${base}`),
        imdbId: imdbMatch ? imdbMatch[1] : null,
        kitsuId: kitsuMatch ? `kitsu:${kitsuMatch[1]}` : null,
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

/**
 * IDs do Stremio:
 *   "tt123"         filme (IMDb)        "tt123:1:2"   série, temporada 1, episódio 2
 *   "kitsu:456"     anime filme/OVA     "kitsu:456:7" anime, episódio 7 (numeração do Kitsu)
 */
export const parseStremioId = (id) => {
    const parts = String(id).split(':');
    if (parts[0] === 'kitsu') {
        return {
            imdbId: null,
            kitsuId: `kitsu:${parts[1]}`,
            season: null,
            episode: parts[2] !== undefined ? Number(parts[2]) : null,
        };
    }
    const [imdbId, season, episode] = parts;
    return {
        imdbId,
        kitsuId: null,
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
