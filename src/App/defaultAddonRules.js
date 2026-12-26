// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Regra de troca dos addons padrão. Pura, sem React: testada em tests/tvFeatures.spec.js.

/**
 * O addon padrão pode ser instalado? E o que sai no lugar dele?
 * Mesmo addon em outro endereço: se foi o app que instalou aquele endereço e ele saiu da lista
 * padrão (mudou nesta versão), troca; se foi a pessoa, ou outro da lista, fica o que já está.
 * @param {string} manifestId
 * @param {{ transportUrl: string, manifest: { id: string }, flags?: { protected?: boolean } }[]} installed
 * @param {Set<string>} defaultUrls endereços da lista padrão desta versão
 * @param {(url: string) => boolean} installedByApp
 * @returns {object[]|null} addons a remover antes de instalar; null = não instala
 */
const toReplace = (manifestId, installed, defaultUrls, installedByApp) => {
    const same = installed.filter((addon) => addon.manifest.id === manifestId);
    const outdated = same.filter((addon) => installedByApp(addon.transportUrl) && !defaultUrls.has(addon.transportUrl) && !addon.flags?.protected);
    return outdated.length === same.length ? outdated : null;
};

// Fontes que funcionam sem conta nem chave: vêm em todo build, além das de
// config/default-addons.json. Testadas em dez/2026 (docs/AUTO-SOURCE.md diz as que ficaram de fora).
const BUILT_IN = [
    { name: 'Torrentio', transportUrl: 'https://torrentio.strem.fun/manifest.json' },
    { name: 'TorrentsDB', transportUrl: 'https://torrentsdb.com/manifest.json' },
    { name: 'FenixFlix', transportUrl: 'https://fenixflix.fenixhub.online/manifest.json' },
    { name: 'Mico-Leão Dublado', transportUrl: 'https://27a5b2bfe3c0-stremio-brazilian-addon.baby-beamup.club/manifest.json' },
    // o trecho longo é a configuração pública do catálogo (qualidades e ordem), sem chave de ninguém
    { name: 'HdHub', transportUrl: 'https://hdhub.thevolecitor.qzz.io/eyJ0b3Jib3giOiJ1bnNldCIsInF1YWxpdGllcyI6IjIxNjBwLDEwODBwLDcyMHAiLCJzb3J0IjoiZGVzYyJ9/manifest.json' },
    { name: 'OpenSubtitles v3', transportUrl: 'https://opensubtitles-v3.strem.io/manifest.json' },
];

// Mesmo addon com outra configuração ("torrentio.strem.fun/<opções>/manifest.json").
const hostOf = (url) => (/^https?:\/\/([^/]+)/i.exec(String(url)) || [])[1] || String(url);

/** Lista do build + as embutidas; a configurada pela pessoa vale mais que a embutida. */
const withBuiltIn = (list) => {
    const hosts = new Set(list.map(({ transportUrl }) => hostOf(transportUrl)));
    return list.concat(BUILT_IN.filter(({ transportUrl }) => !hosts.has(hostOf(transportUrl))));
};

module.exports = { toReplace, withBuiltIn, BUILT_IN };
