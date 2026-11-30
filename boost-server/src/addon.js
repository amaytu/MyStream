// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Add-on Stremio (stremio-addon-sdk): manifest + handler de streams.
// As URLs saem relativas ("/library/..."); a rota HTTP completa com o endereço que a TV usou
// para chegar aqui (o IP do PC na LAN), assim funciona mesmo se o IP mudar.
//
// Marcadores no título (lidos pelo AutoSource da TV para priorizar):
//   [pc-file]  arquivo completo no disco do PC  → topo da lista
//   [pc-boost] torrent baixado pelo PC          → acima do mesmo torrent tocado na TV

import sdk from 'stremio-addon-sdk';
import { humanSize, languageTag, parseStremioId } from './names.js';
import { trackersOf, upstreamTorrents } from './upstream.js';

export const ADDON_ID = 'community.mystream.boost';

export const manifestFor = (config, version) => ({
    id: ADDON_ID,
    version,
    name: config.name,
    description: 'Seus arquivos e torrents do PC, entregues pela rede local.',
    resources: ['stream'],
    types: ['movie', 'series', 'anime'],
    // tt = IMDb (filmes/séries); kitsu = anime do catálogo Anime Kitsu
    idPrefixes: ['tt', 'kitsu'],
    catalogs: [],
    behaviorHints: { configurable: false, configurationRequired: false },
});

const resolutionLabel = (value) => (value ? String(value).toLowerCase() : '');

const subtitleExt = (file) => (file.toLowerCase().endsWith('.vtt') ? 'vtt' : 'srt');

export const libraryStream = (entry) => ({
    url: `/library/${entry.id}/${encodeURIComponent(entry.name)}`,
    name: `${'MyStream PC'}\n${resolutionLabel(entry.resolution)}`.trim(),
    // baixando no qBittorrent: entra como "boost" (rápido, mas não tão garantido quanto arquivo pronto)
    title: [
        entry.name,
        languageTag(entry.language),
        entry.source === 'qbit' ?
            `💾 ${humanSize(entry.size)} ⏬ ${Math.round((entry.progress || 0) * 100)}% no qBittorrent 🖥️ PC [pc-boost]` :
            `💾 ${humanSize(entry.size)} 🖥️ Local [pc-file]`,
    ].filter(Boolean).join('\n'),
    // legendas .srt/.vtt ao lado do vídeo (a TV escolhe a PT-BR sozinha)
    subtitles: (entry.subtitles || []).map((subtitle, index) => ({
        id: `mystream-pc-${entry.id}-${index}`,
        url: `/subtitle/${entry.id}/${index}.${subtitleExt(subtitle.path)}`,
        lang: subtitle.lang,
    })),
    behaviorHints: {
        bingeGroup: `mystream-pc-${entry.resolution || 'x'}`,
        filename: entry.name,
        videoSize: entry.size,
        // MKV/AVI: o player nativo (ExoPlayer) toca; o do navegador não
        notWebReady: !/\.(mp4|m4v|webm)$/i.test(entry.name),
    },
});

export const boostStream = ({ stream, text }, id) => {
    const query = new URLSearchParams();
    trackersOf(stream).forEach((tracker) => query.append('tr', tracker));
    query.set('id', id);
    const fileIdx = Number.isInteger(stream.fileIdx) ? stream.fileIdx : -1;
    return {
        url: `/boost/${stream.infoHash.toLowerCase()}/${fileIdx}?${query}`,
        name: `MyStream PC ⚡\n${(stream.name || '').split('\n').slice(1).join(' ')}`.trim(),
        // o texto original (qualidade, idioma, 👤 seeds, 💾 tamanho) continua para a TV pontuar
        title: `${text.replace(/^[^\n]*\n/, '')}\n⚙️ ${stream.upstream} 🖥️ PC [pc-boost]`,
        behaviorHints: {
            ...(stream.behaviorHints || {}),
            bingeGroup: `mystream-pc-boost-${stream.behaviorHints?.bingeGroup || ''}`,
            notWebReady: true,
        },
    };
};

export const createAddon = ({ config, version, library, engine }) => {
    const builder = new sdk.addonBuilder(manifestFor(config, version));
    builder.defineStreamHandler(async ({ type, id }) => {
        const { imdbId, kitsuId, season, episode } = parseStremioId(id);
        const streams = library.find({ type, imdbId, kitsuId, season, episode }).map(libraryStream);

        if (engine && config.boost.enabled) {
            const picked = await upstreamTorrents(config, type, id);
            streams.push(...picked.map((item) => boostStream(item, id)));
        }
        return { streams, cacheMaxAge: 0 };
    });
    return builder.getInterface();
};
