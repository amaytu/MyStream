// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import { parseName, parseStremioId } from '../src/names.js';
import { findSubtitles, subtitleLang, Library } from '../src/library.js';
import { QBittorrent, withOffsets, pieceAt } from '../src/qbittorrent.js';
import { setTvUpstreams, upstreamList } from '../src/upstream.js';
import { createApp, decodeSubtitle } from '../src/server.js';
import { Pairing } from '../src/pairing.js';
import { libraryStream, manifestFor } from '../src/addon.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mystream-'));

test('Kitsu: IDs de anime e tag no nome', () => {
    assert.deepEqual(parseStremioId('kitsu:1376:12'), { imdbId: null, kitsuId: 'kitsu:1376', season: null, episode: 12 });
    assert.deepEqual(parseStremioId('kitsu:1376'), { imdbId: null, kitsuId: 'kitsu:1376', season: null, episode: null });
    assert.equal(parseName('/a/Death Note [kitsu-1376]/Death Note - 12.mkv').kitsuId, 'kitsu:1376');
    assert.ok(manifestFor({ name: 'x' }, '1').idPrefixes.includes('kitsu'));
    const absolute = parseName('/a/[SubsPlease] Frieren - 05 (1080p).mkv');
    assert.equal(absolute.title, 'Frieren');
    assert.equal(absolute.episode, 5);
    assert.equal(parseName('/a/Spider-Man - No Way Home (2021).mkv').episode, null);
});

test('Library.find casa anime por Kitsu + episódio', () => {
    const library = new Library({ dataDir: tmp(), library: { folders: [] } });
    library.files = new Map([
        ['a', { id: 'a', kitsuId: 'kitsu:1', episode: 12, imdbId: null }],
        ['b', { id: 'b', kitsuId: 'kitsu:1', episode: 13, imdbId: null }],
    ]);
    assert.deepEqual(library.find({ type: 'series', ...parseStremioId('kitsu:1:12') }).map((e) => e.id), ['a']);
    assert.deepEqual(library.find({ type: 'series', ...parseStremioId('tt1:1:12') }), []);
});

test('legendas ao lado do vídeo e em Subs/', () => {
    const dir = tmp();
    const video = path.join(dir, 'Filme.2020.1080p.mkv');
    fs.writeFileSync(video, 'x');
    fs.writeFileSync(path.join(dir, 'Filme.2020.1080p.eng.srt'), '1');
    fs.writeFileSync(path.join(dir, 'Filme.2020.1080p.pt-BR.srt'), '1');
    fs.writeFileSync(path.join(dir, 'Outro.srt'), '1');
    fs.mkdirSync(path.join(dir, 'Legendas'));
    fs.writeFileSync(path.join(dir, 'Legendas', 'portugues.srt'), '1');
    const subs = findSubtitles(video, 'pob');
    assert.equal(subs.length, 3);
    assert.equal(subs[0].lang, 'pob');
    assert.deepEqual(subs.map((s) => s.lang).sort(), ['eng', 'pob', 'pob']);
    assert.equal(subtitleLang('', 'pob'), 'pob');
    assert.equal(subtitleLang('.por', 'pob'), 'por');
    const stream = libraryStream({ id: 'z', name: 'F.mkv', size: 1, subtitles: subs, language: null });
    assert.match(stream.subtitles[0].url, /^\/subtitle\/z\/0\.srt$/);
});

test('legenda Latin-1 vira UTF-8', () => {
    assert.equal(decodeSubtitle(Buffer.from([0x61, 0xe7, 0xe3, 0x6f])), 'ação');
    assert.equal(decodeSubtitle(Buffer.from('﻿ação', 'utf8')), 'ação');
});

test('add-ons da TV substituem os padrões do mesmo servidor', () => {
    setTvUpstreams([
        'https://torrentio.strem.fun/providers=yts/manifest.json',
        'https://mico.example/manifest.json',
        'http://127.0.0.1:11471/manifest.json',
        'nao-e-url',
    ]);
    assert.deepEqual(upstreamList(['https://torrentio.strem.fun/manifest.json', 'https://brazuca.example/manifest.json']), [
        'https://torrentio.strem.fun/providers=yts/manifest.json',
        'https://mico.example/manifest.json',
        'https://brazuca.example/manifest.json',
    ]);
    setTvUpstreams([]);
});

test('qBittorrent: posição das peças por arquivo', () => {
    const files = withOffsets([{ index: 1, size: 300 }, { index: 0, size: 100 }]);
    assert.deepEqual(files.map((f) => f.offset), [0, 100]);
    assert.equal(pieceAt({ fileOffset: 100, pieceSize: 64 }, 0), 1);
    assert.equal(pieceAt({ fileOffset: 100, pieceSize: 64 }, 28), 2);
});

test('qBittorrent em andamento: só entrega o pedaço quando a peça fica pronta', async () => {
    const dir = tmp();
    const file = path.join(dir, 'Serie.S01E01.mkv');
    fs.writeFileSync(file, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'); // 36 bytes
    let states = [2, 0, 0]; // pieceSize 16: peças 0..2
    const calls = [];
    const server = http.createServer((req, res) => {
        calls.push(req.url);
        if (req.url.startsWith('/api/v2/auth/login')) {
            res.setHeader('set-cookie', 'SID=abc; path=/');
            return res.end('Ok.');
        }
        if (req.url.startsWith('/api/v2/torrents/info')) return res.end(JSON.stringify([{ hash: 'h', seq_dl: false, f_l_piece_prio: false }]));
        if (req.url.startsWith('/api/v2/torrents/pieceStates')) return res.end(JSON.stringify(states));
        if (req.url.startsWith('/api/v2/torrents/start')) {
            res.statusCode = 404;
            return res.end();
        }
        return res.end('Ok.');
    }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    try {
        const qb = new QBittorrent({ qbittorrent: { enabled: true, url: `http://127.0.0.1:${server.address().port}`, username: 'a', password: 'b' } });
        const entry = { hash: 'h', fileIndex: 0, path: file, size: 36, pieceSize: 16, fileOffset: 0 };
        setTimeout(() => {
            states = [2, 2, 2];
        }, 300);
        const started = Date.now();
        const out = await text(qb.open(entry, 10, 20));
        assert.equal(out, 'KLMNOPQRSTU');
        assert.ok(Date.now() - started >= 250, 'esperou a peça 1');
        assert.ok(calls.some((url) => url.includes('toggleSequentialDownload')));
        assert.ok(calls.some((url) => url.includes('toggleFirstLastPiecePrio')));
        assert.ok(calls.some((url) => url.includes('filePrio')));
        assert.ok(calls.some((url) => url.includes('torrents/resume')), 'cai para o "resume" do qBittorrent 4');
    } finally {
        server.close();
    }
});

test('HTTP: /subtitle, /upstreams e stream de anime (kitsu)', async () => {
    const dir = tmp();
    const video = path.join(dir, 'Anime - 05.mkv');
    const sub = path.join(dir, 'Anime - 05.srt');
    fs.writeFileSync(video, '0123456789');
    fs.writeFileSync(sub, Buffer.from([0x63, 0x6f, 0x72, 0xe7, 0xe3, 0x6f])); // "corção" em Latin-1
    const entry = { id: 'k1', path: video, name: 'Anime - 05.mkv', size: 10, kitsuId: 'kitsu:9', episode: 5, imdbId: null, language: null, source: 'disk', subtitles: [{ path: sub, lang: 'pob' }] };
    const library = new Library({ dataDir: dir, library: { folders: [] } });
    library.files = new Map([['k1', entry]]);
    const pairing = new Pairing();
    const Authorization = `Bearer ${pairing.token}`;
    const app = createApp({ config: { name: 'PC', allowPublicNetwork: false, boost: { enabled: false } }, library, engine: null, dataDir: dir, pairing });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const { streams } = await (await fetch(`${base}/stream/series/kitsu:9:5.json`, { headers: { Authorization } })).json();
        assert.equal(streams.length, 1);
        assert.equal(streams[0].subtitles[0].url, `${base}/subtitle/k1/0.srt?k=${pairing.token}`);
        const subtitle = await fetch(streams[0].subtitles[0].url);
        assert.match(subtitle.headers.get('content-type'), /utf-8/);
        assert.equal(await subtitle.text(), 'corção');
        const posted = await (await fetch(`${base}/upstreams`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization },
            body: JSON.stringify({ addons: ['https://mico.example/manifest.json'] }),
        })).json();
        assert.equal(posted.count, 1);
        assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'upstreams.json'), 'utf8')), ['https://mico.example/manifest.json']);
        assert.equal((await (await fetch(`${base}/health`, { headers: { Authorization } })).json()).upstreamsFromTv, 1);
    } finally {
        setTvUpstreams([]);
        server.close();
    }
});

test('motor: limite de torrents ativos e limpeza do cache em disco', async () => {
    const { Engine } = await import('../src/engine.js');
    const dir = tmp();
    const config = { dataDir: dir, torrent: { downloadDir: path.join(dir, 't'), maxConnections: 10, port: 0, maxActive: 2, maxCacheGB: 1, headPercent: 3, tailPercent: 1, metadataTimeoutSec: 1, downloadLimitMBps: 0, uploadLimitMBps: 0 } };
    const engine = new Engine(config);
    await engine.destroy(); // troca o cliente real por um falso (sem rede no teste)
    const GB = 1024 ** 3;
    const removed = [];
    const fake = (hash, downloaded) => ({ infoHash: hash, name: hash, ready: true, downloaded });
    engine.client = {
        torrents: [fake('a', 0.1 * GB), fake('b', 0.1 * GB), fake('c', 0.1 * GB)],
        async remove(hash, opts) {
            removed.push([hash, opts.destroyStore]);
            this.torrents = this.torrents.filter((t) => t.infoHash !== hash);
        },
    };
    engine.state = new Map([
        ['a', { name: 'a', ids: [], trackers: [], lastUsed: 1 }],
        ['b', { name: 'b', ids: [], trackers: [], lastUsed: 2 }],
        ['c', { name: 'c', ids: [], trackers: [], lastUsed: 3 }],
        ['old', { name: 'old', ids: [], trackers: [], lastUsed: 0, bytes: 2 * GB }],
    ]);
    fs.mkdirSync(path.join(config.torrent.downloadDir, 'old'), { recursive: true });
    await engine.trimActive('c');
    assert.deepEqual(removed, [['a', false]], 'pausa o mais antigo, mantendo os arquivos');
    assert.ok(engine.state.has('a'));
    await engine.cleanup();
    assert.ok(!engine.state.has('old'), 'o pausado mais antigo sai do cache');
    assert.ok(!fs.existsSync(path.join(config.torrent.downloadDir, 'old')), 'e os arquivos dele são apagados');
    assert.equal(engine.storagePath('../fora'), null);
});
