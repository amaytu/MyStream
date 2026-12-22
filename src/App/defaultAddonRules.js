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

module.exports = { toReplace };
