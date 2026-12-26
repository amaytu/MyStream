// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Web Worker dos selos dub/leg: baixa a lista de fontes de cada addon, faz o parse do JSON
// (o do Torrentio tem centenas de itens) e calcula o selo FORA da thread da interface.
// Antes isso rodava na thread principal e travava a navegação ~160 ms a cada resposta.

const { computeBadgeReport } = require('./compute');

// "limited": addons que responderam 429; a página tira esses das próximas consultas (o worker
// não tem localStorage)
self.addEventListener('message', async (event) => {
    const { id, sources, subtitleUrls, series } = event.data || {};
    try {
        const report = await computeBadgeReport(sources || [], self.fetch.bind(self), subtitleUrls || [], series || null);
        self.postMessage({ id, ...report });
    } catch (_) {
        self.postMessage({ id, badge: null, limited: [], failed: true, unknown: true });
    }
});
