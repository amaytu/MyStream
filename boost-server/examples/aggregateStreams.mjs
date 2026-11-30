// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Referência da lógica de agregação + fallback, em JS puro (sem o stremio-core).
// No app da TV o mesmo comportamento está dividido em duas peças:
//   - android/.../LocalBoost.java: proxy em 127.0.0.1:11471 (timeout curto e resposta vazia
//     quando o PC está desligado);
//   - src/services/AutoSource: pontuação que põe as fontes do PC no topo.
// Use este arquivo para outro cliente (webOS, Tizen, um app próprio) ou para testar.

const LOCAL_TIMEOUT_MS = 1200; // PC: falha rápida (desligado / fora da rede)
const PUBLIC_TIMEOUT_MS = 8000; // add-ons públicos: a internet pode ser lenta

const baseOf = (manifestUrl) => manifestUrl.replace(/\/manifest\.json$/, '');

/** GET com prazo: aborta a conexão quando o tempo acaba e devolve [] (nunca lança). */
export const fetchStreams = async (manifestUrl, type, id, timeoutMs, fetchImpl = fetch) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetchImpl(`${baseOf(manifestUrl)}/stream/${type}/${encodeURIComponent(id)}.json`, { signal: controller.signal });
        if (!response.ok) return [];
        const body = await response.json();
        return Array.isArray(body.streams) ? body.streams : [];
    } catch (_) {
        return []; // offline, timeout, JSON inválido: silencioso
    } finally {
        clearTimeout(timer);
    }
};

/**
 * Consulta o PC e os add-ons públicos EM PARALELO. O PC tem prazo curto; os públicos não
 * esperam por ele. Resultado: fontes do PC primeiro, depois as públicas (sem duplicatas).
 *
 * @param {{ local: string|null, public: string[] }} addons URLs de manifest
 * @param {(partial: object) => void} [onPartial] chamado a cada add-on que responde (UI não trava)
 */
export const aggregateStreams = async ({ type, id, addons, onPartial = () => {}, fetchImpl = fetch }) => {
    const started = Date.now();
    const tag = (source) => (streams) => {
        onPartial({ source, streams, ms: Date.now() - started });
        return streams.map((stream) => ({ ...stream, source }));
    };
    const localTask = addons.local ?
        fetchStreams(addons.local, type, id, LOCAL_TIMEOUT_MS, fetchImpl).then(tag('local')) :
        Promise.resolve([]);
    const publicTasks = addons.public.map((url) => fetchStreams(url, type, id, PUBLIC_TIMEOUT_MS, fetchImpl).then(tag(url)));

    const [local, ...others] = await Promise.all([localTask, ...publicTasks]);
    const seen = new Set();
    const unique = (stream) => {
        const key = stream.infoHash ? `${stream.infoHash.toLowerCase()}:${stream.fileIdx ?? 0}` : stream.url;
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
    };
    return {
        pcOnline: local.length > 0,
        streams: [...local.filter(unique), ...others.flat().filter(unique)],
    };
};
