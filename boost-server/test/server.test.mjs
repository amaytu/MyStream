// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseRange } from '../src/rangeStream.js';
import { parseName, parseStremioId, bestMetaMatch, languageOf } from '../src/names.js';
import { edgePieces } from '../src/engine.js';
import { pickTorrents } from '../src/upstream.js';
import { isPrivateAddress } from '../src/network.js';
import { createApp } from '../src/server.js';
import { Pairing } from '../src/pairing.js';

test('parseRange: intervalo, aberto, sufixo e inválido', () => {
    assert.deepEqual(parseRange('bytes=0-0', 100), { start: 0, end: 0 });
    assert.deepEqual(parseRange('bytes=50-', 100), { start: 50, end: 99 });
    assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 });
    assert.deepEqual(parseRange('bytes=90-500', 100), { start: 90, end: 99 });
    assert.equal(parseRange('bytes=200-', 100), 'invalid');
    assert.equal(parseRange(undefined, 100), null);
});

test('parseName: filme, série em pasta e idioma', () => {
    const movie = parseName('/v/The.Matrix.1999.1080p.BluRay.DUAL.x264.mkv');
    assert.equal(movie.title, 'The Matrix');
    assert.equal(movie.year, 1999);
    assert.equal(movie.type, 'movie');
    assert.equal(movie.language, 'dual');
    const ep = parseName('/v/Breaking Bad Dublado/S02E05.mkv');
    assert.equal(ep.title, 'Breaking Bad');
    assert.equal(ep.season, 2);
    assert.equal(ep.episode, 5);
    assert.equal(ep.language, 'dub');
    assert.equal(parseName('/v/Filme [tt0133093].mp4').imdbId, 'tt0133093');
    assert.equal(languageOf('Filme LEGENDADO'), 'sub');
});

test('parseStremioId e bestMetaMatch', () => {
    assert.deepEqual(parseStremioId('tt1:2:3'), { imdbId: 'tt1', kitsuId: null, season: 2, episode: 3 });
    const metas = [{ id: 'tt2', name: 'The Matrix Reloaded', releaseInfo: '2003' }, { id: 'tt1', name: 'The Matrix', releaseInfo: '1999' }];
    assert.equal(bestMetaMatch(metas, { title: 'The Matrix', year: 1999 }), 'tt1');
    assert.equal(bestMetaMatch(metas, { title: 'Outro Filme', year: null }), null);
});

test('edgePieces: começo e fim do arquivo viram críticos', () => {
    const MB = 1024 * 1024;
    const [[h0, h1], [t0, t1]] = edgePieces({ offset: 0, length: 1000 * MB }, MB, { headPercent: 3, tailPercent: 1 });
    assert.equal(h0, 0);
    assert.equal(h1, 29); // 3% de 1000 MB = 30 MB
    assert.equal(t0, 990);
    assert.equal(t1, 999);
});

test('pickTorrents: separa dublado/original, descarta sem seeds e duplicados', () => {
    const list = pickTorrents([
        { infoHash: 'A', title: 'Filme 1080p DUBLADO 👤 10' },
        { infoHash: 'a', title: 'Filme 1080p DUBLADO 👤 10' },
        { infoHash: 'B', title: 'Movie 1080p 👤 0' },
        { infoHash: 'C', title: 'Movie 1080p 👤 500' },
    ], 3);
    assert.deepEqual(list.map((item) => item.stream.infoHash), ['A', 'C']);
});

test('isPrivateAddress', () => {
    assert.ok(isPrivateAddress('::ffff:192.168.0.20'));
    assert.ok(isPrivateAddress('172.20.1.1'));
    assert.ok(!isPrivateAddress('8.8.8.8'));
});

test('HTTP: manifest, stream e Range 206 de arquivo local', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystream-'));
    const file = path.join(dir, 'Filme.Teste.2020.1080p.DUBLADO.mp4');
    fs.writeFileSync(file, Buffer.from('0123456789'));
    const entry = { id: 'abc', path: file, name: path.basename(file), size: 10, imdbId: 'tt123', type: 'movie', season: null, episode: null, resolution: '1080p', language: 'dub' };
    const library = { files: new Map([['abc', entry]]), get: (id) => (id === 'abc' ? entry : null), find: ({ imdbId }) => (imdbId === 'tt123' ? [entry] : []) };
    const config = { name: 'MyStream PC', allowPublicNetwork: false, boost: { enabled: false } };
    const pairing = new Pairing();
    const auth = { headers: { Authorization: `Bearer ${pairing.token}` } };
    const server = createApp({ config, library, engine: null, pairing }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const manifest = await (await fetch(`${base}/manifest.json`)).json();
        assert.equal(manifest.id, 'community.mystream.boost');
        const { streams } = await (await fetch(`${base}/stream/movie/tt123.json`, auth)).json();
        assert.equal(streams.length, 1);
        assert.ok(streams[0].url.startsWith(`${base}/library/abc/`));
        assert.match(streams[0].title, /DUBLADO/);
        assert.match(streams[0].title, /\[pc-file\]/);
        const partial = await fetch(streams[0].url, { headers: { Range: 'bytes=2-5' } });
        assert.equal(partial.status, 206);
        assert.equal(partial.headers.get('content-range'), 'bytes 2-5/10');
        assert.equal(await partial.text(), '2345');
        const tail = await fetch(streams[0].url, { headers: { Range: 'bytes=-3' } });
        assert.equal(await tail.text(), '789');
        assert.equal((await fetch(streams[0].url, { headers: { Range: 'bytes=50-' } })).status, 416);
        const empty = await (await fetch(`${base}/stream/movie/tt999.json`, auth)).json();
        assert.deepEqual(empty.streams, []);
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
