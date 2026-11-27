// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Web Worker dos selos dub/leg: baixa a lista de fontes de cada addon, faz o parse do JSON
// (o do Torrentio tem centenas de itens) e calcula o selo FORA da thread da interface.
// Antes isso rodava na thread principal e travava a navegação ~160 ms a cada resposta.

const { computeBadge } = require('./compute');

self.addEventListener('message', async (event) => {
    const { id, sources } = event.data || {};
    try {
        const badge = await computeBadge(sources || [], self.fetch.bind(self));
        self.postMessage({ id, badge });
    } catch (_) {
        self.postMessage({ id, badge: null });
    }
});
