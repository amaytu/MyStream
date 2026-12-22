// Copyright (C) 2026 MyStream contributors — GPL-2.0

// "Boost" de torrents públicos: pergunta aos add-ons de torrent configurados (Torrentio,
// Brazuca…) e devolve as melhores fontes reescritas para passar pelo PC (/boost/...).
// A TV continua recebendo os mesmos add-ons direto; isto só soma fontes mais rápidas.

import { languageOf } from './names.js';

const CACHE_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;
const cache = new Map();

// Add-ons que a TV tem instalados (mandados pela TV em POST /upstreams). Com eles, o PC também
// passa na frente as fontes do Mico-Leão, FenixFlix, CineTorrent… e usa a SUA configuração do
// Torrentio (com filtros/idiomas) em vez da padrão.
let fromTv = [];

export const setTvUpstreams = (urls) => {
    fromTv = [...new Set((Array.isArray(urls) ? urls : [])
        .filter((url) => typeof url === 'string' && /^https?:\/\//.test(url) && url.endsWith('/manifest.json'))
        .filter((url) => !/127\.0\.0\.1|localhost/.test(url)))].slice(0, 30);
    cache.clear();
    return fromTv;
};

export const getTvUpstreams = () => fromTv;

/** Lista final: os da TV + os do config.json cujo servidor a TV não tem (sem duplicar o Torrentio). */
export const upstreamList = (configured) => {
    const hostOf = (url) => {
        try {
            return new URL(url).hostname;
        } catch (_) {
            return url;
        }
    };
    const tvHosts = new Set(fromTv.map(hostOf));
    return [...fromTv, ...configured.filter((url) => !tvHosts.has(hostOf(url)))];
};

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
        const host = new URL(manifestUrl).hostname;
        // nome legível: o AutoSource da TV reconhece os add-ons brasileiros por ele
        const addonName = /brazuca/i.test(host) ? 'Brazuca Torrents' : host.replace(/^[a-f0-9]{8,}-/, '').split('.')[0];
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
        const brazilian = /brazuca|mico|dublad|fenix|iracema|cinetorrent|frost/i.test(stream.upstream || '');
        const language = languageOf(`${text} ${brazilian ? 'dual' : ''}`);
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
    const results = await Promise.all(upstreamList(upstreamAddons).map((url) => fetchStreams(url, type, id, upstreamTimeoutMs)));
    const list = pickTorrents(results.flat(), Math.max(1, Math.ceil(maxStreams / 2)));
    // sai o mais antigo: o PC fica ligado semanas e a TV pergunta por título, episódio e Top 10
    cache.delete(key);
    cache.set(key, { at: Date.now(), list });
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    return list;
};
