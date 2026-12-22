// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Pairing } from '../src/pairing.js';
import { createApp } from '../src/server.js';
import { Engine } from '../src/engine.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mystream-pair-'));

test('pareamento: a chave sobrevive ao reinício; o código, não vale para sempre', () => {
    const dir = tmp();
    const first = new Pairing(dir);
    const second = new Pairing(dir);
    assert.equal(second.token, first.token);
    assert.equal(second.id, first.id);
    assert.match(first.code, /^\d{6}$/);
});

test('pareamento: 5 códigos errados travam por 1 minuto', () => {
    let now = 0;
    const pairing = new Pairing(null, { now: () => now });
    const wrong = pairing.code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) assert.equal(pairing.pair(wrong).status, 403);
    assert.equal(pairing.pair(pairing.code).status, 429, 'nem o certo passa durante a trava');
    now = 61_000;
    assert.deepEqual(pairing.pair(pairing.code), { status: 200, token: pairing.token });
    assert.equal(pairing.pair(undefined).status, 403);
});

test('HTTP: sem a chave não sai arquivo, stream nem entra add-on', async () => {
    const dir = tmp();
    const library = { files: new Map(), get: () => null, find: () => [] };
    const pairing = new Pairing(dir);
    const server = createApp({ config: { name: 'PC', allowPublicNetwork: false, boost: { enabled: false } }, library, engine: null, dataDir: dir, pairing }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (url, body, headers = {}) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    try {
        for (const url of ['/stream/movie/tt1.json', '/library/abc/x.mkv', `/boost/${'a'.repeat(40)}/0`, '/subtitle/abc/0.srt', '/library/abc/x.mkv?k=errada']) {
            assert.equal((await fetch(base + url)).status, 401, url);
        }
        assert.equal((await post('/upstreams', { addons: ['https://x.example/manifest.json'] })).status, 401);
        assert.ok(!fs.existsSync(path.join(dir, 'upstreams.json')));

        const nonce = 'ab'.repeat(16);
        const response = await fetch(`${base}/health?nonce=${nonce}`);
        assert.equal(response.headers.get('access-control-allow-origin'), 'https://appassets.androidplatform.net');
        const health = await response.json();
        assert.deepEqual(Object.keys(health).sort(), ['id', 'name', 'proof', 'version']);

        assert.equal((await post('/pair', { code: 'abc' })).status, 403);
        const paired = await (await post('/pair', { code: pairing.code })).json();
        assert.equal(paired.id, health.id);
        assert.equal(crypto.createHmac('sha256', paired.token).update(nonce).digest('hex'), health.proof);

        const full = await (await fetch(`${base}/health`, { headers: { Authorization: `Bearer ${paired.token}` } })).json();
        assert.equal(full.library, 0);
        assert.equal((await fetch(`${base}/library/abc/x.mkv?k=${paired.token}`)).status, 404, 'com a chave passa da porta');
    } finally {
        server.close();
    }
});

test('motor: torrent sem metadados sai do cliente e da lista', async () => {
    const dir = tmp();
    const engine = new Engine({ dataDir: dir, torrent: { downloadDir: path.join(dir, 't'), maxConnections: 10, port: 0, maxActive: 2, maxCacheGB: 1, headPercent: 3, tailPercent: 1, metadataTimeoutSec: 0.05, downloadLimitMBps: 0, uploadLimitMBps: 0 } });
    await engine.destroy(); // cliente falso: sem rede no teste
    const torrents = new Map();
    engine.client = {
        get torrents() {
            return [...torrents.values()];
        },
        get: async (hash) => torrents.get(hash) || null,
        add: () => {
            const torrent = { infoHash: 'b'.repeat(40), ready: false, once: () => null };
            torrents.set(torrent.infoHash, torrent);
            return torrent;
        },
        remove: async (hash) => torrents.delete(hash),
    };
    await assert.rejects(engine.ensure('b'.repeat(40), { id: 'tt1' }), /metadados/);
    assert.equal(torrents.size, 0);
    assert.equal(engine.state.size, 0);
    assert.equal(engine.pending.size, 0);
});
