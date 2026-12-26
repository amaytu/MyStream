// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Atualização automática (lado da página). O trabalho é do AppUpdater.java; aqui só a ponte e as
// regras do aviso (puras, testadas em tests/profiles.spec.js).

const DISMISS_KEY = 'mystream.update.dismissed';
const SNOOZE_MS = 24 * 60 * 60 * 1000;

const bridge = () => {
    const value = typeof window !== 'undefined' ? window.MyStreamTV : undefined;
    return value && typeof value.updateStatus === 'function' ? value : null;
};

const readStatus = () => {
    const target = bridge();
    if (target === null) return null;
    try {
        return JSON.parse(target.updateStatus());
    } catch (_) {
        return null;
    }
};

const readDismissed = (storage) => {
    try {
        return JSON.parse(storage.getItem(DISMISS_KEY)) || null;
    } catch (_) {
        return null;
    }
};

/** Mostrar o aviso? Versão nova, e o "Depois" desta versão foi há mais de 1 dia. */
const shouldPrompt = (status, dismissed, now = Date.now()) => {
    if (!status || !status.latest) return false;
    if (!['available', 'downloading', 'ready', 'error'].includes(status.state)) return false;
    // erro na verificação: silencioso. Erro ao baixar/instalar uma versão achada: mostra
    if (status.state === 'error' && status.failedAt !== 'install') return false;
    if (dismissed && dismissed.version === status.latest && now - dismissed.at < SNOOZE_MS) return false;
    return true;
};

const dismiss = (version, storage = globalThis.localStorage, now = Date.now()) => {
    try {
        storage.setItem(DISMISS_KEY, JSON.stringify({ version, at: now }));
    } catch (_) {
        // sem storage: o aviso volta na próxima abertura
    }
};

/** Há uma versão mais nova para instalar? A última Release pode ser igual ou mais antiga. */
const canInstall = (status) => Boolean(status && status.latest && status.newer === true && ['available', 'ready', 'error'].includes(status.state));

const checkedAt = (status) => {
    if (!(status.lastCheckAt > 0)) return '';
    const date = new Date(status.lastCheckAt);
    const two = (value) => String(value).padStart(2, '0');
    return ` Conferido em ${two(date.getDate())}/${two(date.getMonth() + 1)} às ${two(date.getHours())}:${two(date.getMinutes())}.`;
};

/** Texto da situação (Ajustes > Sobre e o aviso). */
const describe = (status) => {
    if (status === null) return '';
    switch (status.state) {
        case 'checking': return 'Procurando atualização…';
        // com a hora: apertar "Procurar atualização" de novo mostra que a TV conferiu mesmo
        case 'upToDate': return `Você já está na versão mais nova (${status.current}).${checkedAt(status)}`;
        case 'available': return status.error || `Versão ${status.latest} disponível.`;
        case 'downloading': return `Baixando a versão ${status.latest}… ${status.progress}%`;
        case 'ready': return 'Download concluído. Confirme a instalação na tela da TV.';
        case 'error': return status.error || 'Não deu para atualizar agora.';
        default: return '';
    }
};

module.exports = { bridge, readStatus, readDismissed, shouldPrompt, dismiss, describe, canInstall, DISMISS_KEY };
