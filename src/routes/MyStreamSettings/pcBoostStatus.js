// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Textos e regras do sinal do PC Boost (Ajustes). Puro, sem DOM: testado em tests/autoSource.spec.js.

const TEXT = {
    title: 'PC Boost',
    unavailable: 'Disponível no app da TV. Instale o MyStream PC Boost no computador da mesma rede.',
    connected: (name, library) => `Conectado a ${name}${library > 0 ? ` · ${library} vídeos no PC` : ''}. Filmes do PC e torrents baixados por ele tocam primeiro.`,
    searching: 'Procurando o PC na rede…',
    offline: (name) => `${name} não responde (desligado ou fora da rede). A TV segue sozinha, sem esperar.`,
    none: 'Nenhum PC vinculado. Abra o MyStream PC Boost no computador e toque em Vincular PC.',
    link: 'Vincular PC',
    change: 'Trocar PC',
    unlink: 'Desvincular',
    close: 'Fechar',
    listTitle: 'PCs na rede',
    listEmpty: 'Nenhum PC encontrado ainda. Confira se o MyStream PC Boost está aberto e na mesma rede da TV.',
    online: 'disponível',
    noAnswer: 'sem resposta',
    current: 'vinculado',
    rescan: 'Procurar de novo',
    typeAddress: 'Digitar endereço',
    addressTitle: 'Endereço do PC',
    addressHint: 'O IP aparece na janela do MyStream PC Boost (ex.: 192.168.0.10). A porta padrão é 7000.',
    connect: 'Conectar',
    needsPairing: (name) => `${name} encontrado. Falta parear: digite o código de 6 números que aparece na janela dele.`,
    outdated: (name) => `${name} está com uma versão antiga do PC Boost, sem pareamento. Atualize o programa no computador.`,
    pair: 'Digitar código',
    pairTitle: 'Código do PC',
    pairHint: 'Os 6 números aparecem na janela do MyStream PC Boost (ou no arquivo data/codigo-tv.txt). Só precisa uma vez.',
    pairing: 'Conferindo…',
    pairErrors: {
        wrong: 'Código errado. Confira na janela do PC e tente de novo.',
        locked: 'Muitas tentativas. Espere 1 minuto e tente de novo.',
        failed: 'O PC não respondeu. Confira se ele está ligado e tente de novo.',
    },
    erase: 'Apagar',
    modeAuto: 'Automático: usa o PC que estiver na rede.',
    modeLinked: (name) => `Vinculado a ${name}.`,
    modeManual: (url) => `Endereço fixo: ${url}.`,
};

/**
 * Texto e cor do sinal a partir do estado da ponte nativa (MyStreamTV.boostStatus()).
 * @returns {{ tone: 'on'|'wait'|'off'|'none', text: string }}
 */
const statusLine = (status) => {
    if (status === null) return { tone: 'none', text: TEXT.unavailable };
    const server = typeof status.server === 'string' ? status.server.replace(/^https?:\/\//, '') : null;
    const name = status.name || status.linkedName || server;
    if (status.online && name) return { tone: 'on', text: TEXT.connected(name, status.library) };
    if (!name) return { tone: status.checking ? 'wait' : 'none', text: status.found.length > 0 || status.checking ? TEXT.searching : TEXT.none };
    if (status.outdated) return { tone: 'off', text: TEXT.outdated(name) };
    if (status.needsPairing) return { tone: 'wait', text: TEXT.needsPairing(name) };
    if (status.checking) return { tone: 'wait', text: TEXT.searching };
    return { tone: 'off', text: TEXT.offline(name) };
};

const modeLine = (status) => {
    if (status.mode === 'linked' && status.linkedName) return TEXT.modeLinked(status.linkedName);
    if (status.mode === 'manual' && status.server) return TEXT.modeManual(status.server.replace(/^https?:\/\//, ''));
    return TEXT.modeAuto;
};

module.exports = { TEXT, statusLine, modeLine };
