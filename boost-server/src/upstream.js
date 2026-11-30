// Copyright (C) 2026 MyStream contributors — GPL-2.0

// "Boost" de torrents públicos: pergunta aos add-ons de torrent configurados (Torrentio,
// Brazuca…) e devolve as melhores fontes reescritas para passar pelo PC (/boost/...).
// A TV continua recebendo os mesmos add-ons direto; isto só soma fontes mais rápidas.

import { languageOf } from './names.js';

const CACHE_MS = 10 * 60 * 1000;
const cache = new Map();

export const seedersOf = (text) => {
    const match = /👤\s*(\d+)/.exec(text) || /\bseed(?:ers|s)?\s*[:=]?\s*(\d+)/i.exec(text);
    return match ? parseInt(match[1], 10) : null;
};

const baseOf = (manifestUrl) => manifestUrl.replace(/\/manifest\.json$/, '');

const fetchStreams = async (manifestUrl, type, id, timeoutMs) => {
    try {
        const response = await fetch(`${baseOf(manifestUrl)}/stream/${type}/${encodeURIComponent(id)}.json`, {
            signal: AbortSignal.timeout(timeoutMs),
            headers: { 'User-Agent': 'MyStream-Boost' },
        });
        if (!response.ok) return [];
        const body = await response.json();
        const addonName = new URL(manifestUrl).hostname.includes('brazuca') ? 'Brazuca Torrents' : new URL(manifestUrl).hostname;
        return (body.streams || []).map((stream) => ({ ...stream, upstream: addonName }));
    } catch (_) {
        return [];
    }
};

/**
 * Seleciona as melhores torrents de cada "idioma" (dublado/dual × original): o filtro de idioma
 * da TV pode descartar um lado inteiro, então os dois precisam estar representados.
 */
export const pickTorrents = (streams, maxPerBucket) => {
    const seen = new Set();
    const buckets = { pt: [], original: [] };
    for (const stream of streams) {
        if (typeof stream.infoHash !== 'string') continue;
        const key = `${stream.infoHash.toLowerCase()}:${stream.fileIdx ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const text = [stream.name, stream.title, stream.description].filter(Boolean).join('\n');
        const seeders = seedersOf(text);
        if (seeders === 0) continue; // morto: o PC também não vai conseguir
        const language = languageOf(`${text} ${/brazuca/i.test(stream.upstream || '') ? 'dual' : ''}`);
        buckets[language === 'dub' || language === 'dual' ? 'pt' : 'original'].push({ stream, seeders: seeders ?? 1, text });
    }
    const top = (list) => list.sort((a, b) => b.seeders - a.seeders).slice(0, maxPerBucket);
    return [...top(buckets.pt), ...top(buckets.original)];
};

export const trackersOf = (stream) => (Array.isArray(stream.sources) ? stream.sources : [])
    .filter((source) => typeof source === 'string' && source.startsWith('tracker:'))
    .map((source) => source.slice('tracker:'.length));

export const upstreamTorrents = async (config, type, id) => {
    const key = `${type}|${id}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.list;
    const { upstreamAddons, upstreamTimeoutMs, maxStreams } = config.boost;
    const results = await Promise.all(upstreamAddons.map((url) => fetchStreams(url, type, id, upstreamTimeoutMs)));
    const list = pickTorrents(results.flat(), Math.max(1, Math.ceil(maxStreams / 2)));
    cache.set(key, { at: Date.now(), list });
    return list;
};
