// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Cabeçalhos que o link do vídeo pede (Referer, User-Agent…).
//
// O padrão do Stremio é behaviorHints.proxyHeaders.request. Alguns addons (FrostStream) mandam
// "headers" solto na fonte, e o core descarta o que não conhece. Aqui a resposta do addon é
// ajustada antes de chegar ao core, no Web Worker dele.

const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Fonte no formato do addon → fonte com os cabeçalhos no lugar padrão. */
const withStandardHeaders = (stream) => {
    if (!isPlain(stream) || !isPlain(stream.headers)) return stream;
    const { headers, ...rest } = stream;
    const hints = isPlain(rest.behaviorHints) ? rest.behaviorHints : {};
    if (isPlain(hints.proxyHeaders) && isPlain(hints.proxyHeaders.request)) return rest;
    const request = Object.fromEntries(Object.entries(headers).filter(([, value]) => typeof value === 'string' && value.length > 0));
    if (Object.keys(request).length === 0) return rest;
    return { ...rest, behaviorHints: { ...hints, proxyHeaders: { ...hints.proxyHeaders, request } } };
};

const isStreamRequest = (url) => /\/stream\/[^/]+\/[^/]+\.json(\?|$)/.test(url);

/** Troca o fetch do worker: só mexe em listas de fontes que trazem "headers". */
const wrapFetch = (fetchImpl) => async (input, init) => {
    const response = await fetchImpl(input, init);
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (!response.ok || !isStreamRequest(url)) return response;
    try {
        const text = await response.clone().text();
        if (!text.includes('"headers"')) return response;
        const json = JSON.parse(text);
        if (!isPlain(json) || !Array.isArray(json.streams)) return response;
        return new Response(JSON.stringify({ ...json, streams: json.streams.map(withStandardHeaders) }), { status: response.status, headers: { 'Content-Type': 'application/json' } });
    } catch (_) {
        return response;
    }
};

module.exports = { withStandardHeaders, wrapFetch };
