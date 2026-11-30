// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateStreams } from '../examples/aggregateStreams.mjs';

// fetch falso: o "PC" nunca responde (desligado) e respeita o AbortSignal
const fakeFetch = (pcAlive) => (url, { signal }) => new Promise((resolve, reject) => {
    const reply = (streams) => resolve({ ok: true, json: async () => ({ streams }) });
    if (url.startsWith('http://pc')) {
        if (pcAlive) return reply([{ url: 'http://pc/library/a/f.mkv' }]);
        signal.addEventListener('abort', () => reject(new Error('aborted')));
        return undefined;
    }
    setTimeout(() => reply([{ infoHash: 'abc', title: 'público' }]), 50);
    return undefined;
});

const addons = { local: 'http://pc:7000/manifest.json', public: ['https://torrentio/manifest.json'] };

test('PC ligado: fontes do PC primeiro', async () => {
    const result = await aggregateStreams({ type: 'movie', id: 'tt1', addons, fetchImpl: fakeFetch(true) });
    assert.equal(result.pcOnline, true);
    assert.equal(result.streams[0].source, 'local');
    assert.equal(result.streams.length, 2);
});

test('PC desligado: desiste em ~1,2 s e entrega os públicos', async () => {
    const started = Date.now();
    const partials = [];
    const result = await aggregateStreams({ type: 'movie', id: 'tt1', addons, fetchImpl: fakeFetch(false), onPartial: (p) => partials.push(p) });
    const elapsed = Date.now() - started;
    assert.equal(result.pcOnline, false);
    assert.deepEqual(result.streams.map((s) => s.source), ['https://torrentio/manifest.json']);
    assert.ok(elapsed < 1600, `demorou ${elapsed} ms`);
    // o público chegou antes do PC desistir: a UI já pode mostrar
    assert.equal(partials[0].source, 'https://torrentio/manifest.json');
});
