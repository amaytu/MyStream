// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Textos das linhas "Legendas.net" e "SubSource" dos Ajustes. Puro: testado em
// tests/accountSubtitles.spec.js.

const SITES = [
    {
        id: 'legendas',
        title: 'Legendas.net',
        off: 'Mais legendas brasileiras, boas para lançamentos. Crie a conta grátis em legendas.net e entre aqui.',
        on: (account) => `Conectado como ${account}. A conta grátis baixa até 15 legendas por dia.`,
        connect: 'Entrar',
        remove: 'Sair',
    },
    {
        id: 'subsource',
        title: 'SubSource',
        off: 'Mais legendas brasileiras. Gere a chave grátis em subsource.net/api e digite aqui.',
        on: () => 'Chave salva nesta TV.',
        connect: 'Digitar chave',
        remove: 'Remover chave',
    },
];

const TEXT = {
    checking: 'Conferindo…',
    limited: 'O limite de hoje acabou. Volta a baixar amanhã.',
};

const siteLine = (site, status) => {
    if (!status) return site.off;
    if (status.state === 'checking') return TEXT.checking;
    if (status.state === 'error') return status.error || site.off;
    if (status.state === 'on') return status.limited ? TEXT.limited : site.on(status.account);
    return site.off;
};

module.exports = { SITES, siteLine };
