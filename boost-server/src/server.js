#!/usr/bin/env node
// Copyright (C) 2026 MyStream contributors — GPL-2.0

// MyStream PC Boost — servidor pessoal na rede local.
//
//   GET  /manifest.json                 manifest do add-on (protocolo Stremio)
//   GET  /stream/:type/:id.json         streams: arquivos locais + torrents via PC
//   GET  /library/:fileId/:name         arquivo do disco (Range 206)
//   GET  /boost/:infoHash/:fileIdx      torrent baixado pelo PC (Range 206, cache progressivo)
//   GET  /health                        a TV usa para saber se o PC está ligado

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { APP_ROOT, loadConfig } from './config.js';
import { Library } from './library.js';
import { Engine } from './engine.js';
import { createAddon, manifestFor } from './addon.js';
import { serveRange } from './rangeStream.js';
import { qbittorrentRoots } from './qbittorrent.js';
import { advertise, isPrivateAddress, lanAddresses } from './network.js';

const VERSION = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8')).version;

/** URLs relativas do handler viram absolutas com o host que a TV usou. */
const absolutize = (req, streams) => {
    const base = `${req.protocol}://${req.get('host')}`;
    return streams.map((stream) => (stream.url && stream.url.startsWith('/') ? { ...stream, url: base + stream.url } : stream));
};

export const createApp = ({ config, library, engine }) => {
    const app = express();
    const addon = createAddon({ config, version: VERSION, library, engine });
    const started = Date.now();
    app.disable('x-powered-by');

    // Só a rede de casa: o servidor não tem senha e entrega arquivos do seu disco
    app.use((req, res, next) => {
        if (!config.allowPublicNetwork && !isPrivateAddress(req.socket.remoteAddress)) return res.status(403).end();
        // a página do app da TV roda em https://appassets.androidplatform.net
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
        if (req.method === 'OPTIONS') return res.status(204).end();
        next();
    });

    app.get('/manifest.json', (_req, res) => res.json(manifestFor(config, VERSION)));

    app.get('/stream/:type/:id.json', async (req, res) => {
        try {
            const { streams } = await addon.get('stream', req.params.type, req.params.id);
            res.setHeader('Cache-Control', 'no-store');
            res.json({ streams: absolutize(req, streams) });
        } catch (error) {
            console.warn(`[stream] ${req.params.id}: ${error.message}`);
            res.json({ streams: [] });
        }
    });

    app.get('/health', (_req, res) => res.json({
        name: config.name,
        version: VERSION,
        uptimeSec: Math.round((Date.now() - started) / 1000),
        library: library.files.size,
        engine: engine ? engine.stats() : null,
    }));

    const library_ = (req, res) => {
        const entry = library.get(req.params.fileId);
        if (!entry || !fs.existsSync(entry.path)) return res.status(404).end();
        return serveRange(req, res, {
            size: entry.size,
            name: entry.name,
            // highWaterMark maior: menos syscalls, leitura do disco mais rápida para a LAN
            open: (start, end) => fs.createReadStream(entry.path, { start, end, highWaterMark: 1024 * 1024 }),
        });
    };
    app.get('/library/:fileId/{:name}', library_);
    app.head('/library/:fileId/{:name}', library_);

    const boost = async (req, res) => {
        if (!engine) return res.status(503).end();
        const trackers = [].concat(req.query.tr || []).filter((value) => typeof value === 'string');
        const fileIdx = Number(req.params.fileIdx);
        try {
            const torrent = await engine.ensure(req.params.infoHash, { trackers, fileIdx, id: typeof req.query.id === 'string' ? req.query.id : null });
            const file = engine.pickFile(torrent, fileIdx);
            if (!file) return res.status(404).end();
            return serveRange(req, res, { size: file.length, name: file.name, open: (start, end) => engine.open(torrent, file, start, end) });
        } catch (error) {
            // 504: o player da TV troca sozinho para a próxima fonte
            if (!res.headersSent) res.status(504).json({ error: error.message });
        }
    };
    app.get('/boost/:infoHash/:fileIdx', boost);
    app.head('/boost/:infoHash/:fileIdx', boost);

    return app;
};

const main = async () => {
    const config = loadConfig();
    const library = new Library(config, { extraRoots: qbittorrentRoots(config) });
    const engine = config.torrent.enabled ? new Engine(config) : null;
    const app = createApp({ config, library, engine });

    const server = app.listen(config.port, '0.0.0.0', () => {
        console.log(`MyStream PC Boost ${VERSION} na porta ${config.port}`);
        for (const ip of lanAddresses()) console.log(`  add-on: http://${ip}:${config.port}/manifest.json`);
    });
    // conexões longas de vídeo: sem timeout de requisição
    server.requestTimeout = 0;
    server.keepAliveTimeout = 65000;

    library.start();
    engine?.resume();
    const stopAdvertising = advertise({ name: config.name, port: config.port, version: VERSION });

    const shutdown = async () => {
        console.log('Encerrando…');
        library.stop();
        await stopAdvertising().catch(() => null);
        await engine?.destroy();
        server.close();
        process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((error) => {
        console.error(error);
        process.exit(1);
    });
}
