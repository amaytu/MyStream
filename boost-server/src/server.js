#!/usr/bin/env node
// Copyright (C) 2026 MyStream contributors — GPL-2.0

// MyStream PC Boost — servidor pessoal na rede local.
//
//   GET  /manifest.json                 manifest do add-on (protocolo Stremio)
//   GET  /stream/:type/:id.json         streams: arquivos locais + torrents via PC
//   GET  /library/:fileId/:name         arquivo do disco (Range 206)
//   GET  /boost/:infoHash/:fileIdx      torrent baixado pelo PC (Range 206, cache progressivo)
//   GET  /subtitle/:fileId/:index       legenda .srt/.vtt ao lado do vídeo (sempre em UTF-8)
//   POST /upstreams                     a TV manda os add-ons de torrent dela
//   GET  /health                        a TV usa para saber se o PC está ligado
//   POST /pair                          troca o código da janela pela chave (src/pairing.js)
//
// Fora /health, /pair e /manifest.json, tudo exige a chave do pareamento.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { APP_ROOT, loadConfig } from './config.js';
import { Library } from './library.js';
import { Engine } from './engine.js';
import { createAddon, manifestFor } from './addon.js';
import { serveRange } from './rangeStream.js';
import { QBittorrent } from './qbittorrent.js';
import { getTvUpstreams, setTvUpstreams } from './upstream.js';
import { Pairing } from './pairing.js';
import { advertise, isPrivateAddress, lanAddresses } from './network.js';

const VERSION = process.env.MYSTREAM_BOOST_VERSION || JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8')).version;

// a página do app da TV; nenhum outro site aberto na rede lê as respostas
const APP_ORIGIN = 'https://appassets.androidplatform.net';

/**
 * URLs relativas do handler (vídeo e legendas) viram absolutas com o host que a TV usou. A chave
 * vai na URL porque o player abre o endereço direto, sem cabeçalhos nossos.
 */
const absolutize = (req, streams, token) => {
    const base = `${req.protocol}://${req.get('host')}`;
    const fix = (url) => (typeof url === 'string' && url.startsWith('/') ? `${base}${url}${url.includes('?') ? '&' : '?'}k=${token}` : url);
    return streams.map((stream) => ({
        ...stream,
        url: fix(stream.url),
        ...(Array.isArray(stream.subtitles) ? { subtitles: stream.subtitles.map((subtitle) => ({ ...subtitle, url: fix(subtitle.url) })) } : {}),
    }));
};

/** Legendas antigas costumam estar em Latin-1/Windows-1252: converte para UTF-8. */
export const decodeSubtitle = (buffer) => {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
    } catch (_) {
        return new TextDecoder('windows-1252').decode(buffer);
    }
};

export const createApp = ({ config, library, engine, qbittorrent = null, dataDir = config.dataDir, pairing = new Pairing(dataDir) }) => {
    const app = express();
    const addon = createAddon({ config, library, engine });
    const started = Date.now();
    app.disable('x-powered-by');

    // Só a rede de casa (e, abaixo, só a TV pareada): o servidor entrega arquivos do seu disco
    app.use((req, res, next) => {
        if (!config.allowPublicNetwork && !isPrivateAddress(req.socket.remoteAddress)) return res.status(403).end();
        res.setHeader('Access-Control-Allow-Origin', APP_ORIGIN);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Authorization');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
        if (req.method === 'OPTIONS') return res.status(204).end();
        next();
    });

    app.get('/manifest.json', (_req, res) => res.json(manifestFor(config, VERSION)));

    app.get('/health', (req, res) => {
        const { nonce } = req.query;
        const basic = {
            name: config.name,
            version: VERSION,
            id: pairing.id,
            ...(typeof nonce === 'string' && /^[a-f0-9]{16,64}$/.test(nonce) ? { proof: pairing.proof(nonce) } : {}),
        };
        if (!pairing.allows(req)) return res.json(basic);
        return res.json({
            ...basic,
            uptimeSec: Math.round((Date.now() - started) / 1000),
            library: library.files.size,
            engine: engine ? engine.stats() : null,
            upstreamsFromTv: getTvUpstreams().length,
        });
    });

    app.post('/pair', express.json({ limit: '1kb' }), (req, res) => {
        const { status, token } = pairing.pair(req.body && req.body.code);
        if (status !== 200) return res.status(status).json({ ok: false });
        console.log('[pair] TV pareada');
        return res.json({ ok: true, id: pairing.id, token });
    });

    // daqui para baixo, só a TV pareada
    app.use((req, res, next) => (pairing.allows(req) ? next() : res.status(401).json({ error: 'TV não pareada' })));

    app.get('/stream/:type/:id.json', async (req, res) => {
        try {
            const { streams } = await addon.streams(req.params.type, req.params.id);
            res.setHeader('Cache-Control', 'no-store');
            res.json({ streams: absolutize(req, streams, pairing.token) });
        } catch (error) {
            console.warn(`[stream] ${req.params.id}: ${error.message}`);
            res.json({ streams: [] });
        }
    });

    app.post('/upstreams', express.json({ limit: '64kb' }), (req, res) => {
        const list = setTvUpstreams(req.body && req.body.addons);
        // guarda: depois de reiniciar o PC, vale até a TV mandar de novo
        if (dataDir) fs.writeFileSync(path.join(dataDir, 'upstreams.json'), JSON.stringify(list), { mode: 0o600 });
        res.json({ ok: true, count: list.length });
    });

    app.get('/subtitle/:fileId/:file', (req, res) => {
        const entry = library.get(req.params.fileId);
        const index = parseInt(req.params.file, 10);
        const subtitle = entry && entry.subtitles ? entry.subtitles[index] : null;
        if (!subtitle || !fs.existsSync(subtitle.path)) return res.status(404).end();
        const vtt = subtitle.path.toLowerCase().endsWith('.vtt');
        res.setHeader('Content-Type', `${vtt ? 'text/vtt' : 'application/x-subrip'}; charset=utf-8`);
        return res.send(decodeSubtitle(fs.readFileSync(subtitle.path)));
    });

    const library_ = (req, res) => {
        const entry = library.get(req.params.fileId);
        if (!entry) return res.status(404).end();
        if (entry.source === 'qbit') {
            // ainda baixando no qBittorrent: cada pedaço só sai quando a peça estiver pronta
            if (!qbittorrent) return res.status(404).end();
            return serveRange(req, res, { size: entry.size, name: entry.name, open: (start, end) => qbittorrent.open(entry, start, end) });
        }
        if (!fs.existsSync(entry.path)) return res.status(404).end();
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

export const main = async () => {
    const config = loadConfig();
    const qbittorrent = new QBittorrent(config);
    const library = new Library(config, { qbittorrent });
    const engine = config.torrent.enabled ? new Engine(config) : null;
    try {
        setTvUpstreams(JSON.parse(fs.readFileSync(path.join(config.dataDir, 'upstreams.json'), 'utf8')));
    } catch (_) {
        // a TV ainda não mandou
    }
    const pairing = new Pairing(config.dataDir);
    const app = createApp({ config, library, engine, qbittorrent, pairing });

    const server = app.listen(config.port, '0.0.0.0', () => {
        console.log(`MyStream PC Boost ${VERSION} na porta ${config.port}`);
        for (const ip of lanAddresses()) console.log(`  endereço: ${ip}:${config.port}`);
        console.log(`\n  Código para parear a TV (Ajustes > PC Boost): ${pairing.code}\n`);
        // rodando como serviço não há janela: o código também fica aqui (muda a cada início)
        fs.writeFileSync(path.join(config.dataDir, 'codigo-tv.txt'), `${pairing.code}\n`, { mode: 0o600 });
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

if (!process.env.MYSTREAM_BOOST_ROOT && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((error) => {
        console.error(error);
        process.exit(1);
    });
}
