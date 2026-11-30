// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Textos e regras da linha "Conta Google" dos Ajustes. Puro: testado em tests/googleSync.spec.js.

const TEXT = {
    title: 'Conta Google',
    unavailable: 'Disponível no app da TV.',
    unconfigured: 'Esta versão do app foi gerada sem o ID de cliente do Google (veja docs/CONTA-GOOGLE.md).',
    signedOut: 'Entre com o Google para guardar o que você assiste (progresso, vistos e Assistir mais tarde) e continuar em outra TV.',
    signIn: 'Entrar com Google',
    cancel: 'Cancelar',
    retry: 'Gerar outro código',
    syncNow: 'Sincronizar agora',
    signOut: 'Sair',
    syncing: 'Sincronizando…',
    synced: (pulled) => (pulled > 0 ? `Pronto: ${pulled} ${pulled === 1 ? 'item veio' : 'itens vieram'} da nuvem. Recarregando…` : 'Tudo sincronizado.'),
    syncFailed: 'Não deu para sincronizar agora. Tentaremos de novo sozinhos.',
    signedIn: (name, email) => (name && name !== email ? `${name} · ${email}` : email),
    lastSync: (text) => `Seu histórico fica salvo no seu Google Drive, numa pasta que só o MyStream vê. Última sincronização: ${text}.`,
    stepScan: 'Aponte a câmera do celular para o QR code',
    stepOr: (url) => `ou abra ${url.replace(/^https?:\/\/(www\.)?/, '')} em qualquer aparelho`,
    stepCode: 'Digite este código:',
    stepAllow: 'Escolha sua conta e toque em Permitir. A TV continua sozinha.',
    expiresIn: (text) => `O código vale por ${text}.`,
};

/** "agora", "há 5 min", "há 2 h", "há 3 dias", "nunca" */
const timeAgo = (timestamp, now = Date.now()) => {
    if (!(timestamp > 0)) return 'nunca';
    const minutes = Math.floor((now - timestamp) / 60000);
    if (minutes < 1) return 'agora';
    if (minutes < 60) return `há ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `há ${hours} h`;
    const days = Math.floor(hours / 24);
    return `há ${days} ${days === 1 ? 'dia' : 'dias'}`;
};

/** "14:32" → para o contador do código */
const remaining = (expiresAt, now = Date.now()) => {
    const seconds = Math.max(0, Math.round((expiresAt - now) / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** Desenho do QR code: um único path SVG (barato para a TV) a partir das linhas "0101…". */
const qrPath = (rows) => (Array.isArray(rows) ? rows : [])
    .map((row, y) => Array.from(row).map((cell, x) => (cell === '1' ? `M${x} ${y}h1v1h-1z` : '')).join(''))
    .join('');

/** Linha de estado (sem painel aberto). */
const accountLine = (status, now = Date.now()) => {
    if (status === null) return TEXT.unavailable;
    switch (status.state) {
        case 'unconfigured': return TEXT.unconfigured;
        case 'signedIn': return TEXT.lastSync(timeAgo(status.lastSyncAt, now));
        case 'error': return status.error || TEXT.syncFailed;
        default: return status.error || TEXT.signedOut;
    }
};

module.exports = { TEXT, timeAgo, remaining, qrPath, accountLine };
