// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Fontes reserva da fonte que começou a tocar. Quem escolhe a fonte (tela do título) guarda as
// próximas da lista; o player nativo recebe essas URLs e troca sozinho se a primeira falhar ou
// demorar demais para começar.

const MAX_FALLBACKS = 3;
const MAX_SESSIONS = 20;
const sessions = new Map();

const streamKey = (stream) => {
    if (!stream) return '';
    if (typeof stream.infoHash === 'string' && stream.infoHash.length > 0) return `${stream.infoHash.toLowerCase()}:${stream.fileIdx ?? 0}`;
    return typeof stream.url === 'string' ? stream.url : '';
};

const rememberFallbacks = (stream, fallbacks) => {
    const key = streamKey(stream);
    if (key === '') return;
    sessions.delete(key);
    sessions.set(key, (Array.isArray(fallbacks) ? fallbacks : []).filter(Boolean).slice(0, MAX_FALLBACKS));
    while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
};

const fallbacksFor = (stream) => sessions.get(streamKey(stream)) || [];

module.exports = { rememberFallbacks, fallbacksFor, streamKey };
