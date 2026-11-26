// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Textos do fluxo AutoSource. O MyStream é só PT-BR por enquanto; quando houver outros
// idiomas, estes viram chaves do i18n.
const strings = {
    audioLabel: 'Áudio',
    dub: 'Dublado',
    sub: 'Legendado',
    watch: 'Assistir',
    searching: 'Procurando a melhor fonte…',
    episodes: 'Episódios',
    noAddons: 'Nenhuma fonte disponível para este título.',
    empty: { dub: 'Não achamos versão dublada.', sub: 'Não achamos versão legendada.' },
    tryOther: { dub: 'Ver dublado', sub: 'Ver legendado' },
    needsServer: 'Há fontes por torrent, mas elas precisam do servidor de streaming ligado.',
    alternatives: (count: number) => (count === 1 ? '1 fonte reserva pronta' : `${count} fontes reserva prontas`),
};

export default strings;
