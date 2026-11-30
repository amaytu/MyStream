// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Ordena os streams de todos os addons e mede a velocidade real dos melhores candidatos.
// Retorna a lista em ordem: o primeiro toca, os demais são fallback automático.

const parseStream = require('./parseStream');
const scoreStream = require('./scoreStream');

// fonte que não responde em 1,5 s já é lenta demais para começar rápido
const DEFAULT_PROBE = { candidates: 3, timeoutMs: 1500 };

// Mede o tempo até o primeiro byte pedindo só 1 byte do arquivo.
const probeHttp = async (url, timeoutMs, fetchImpl) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const started = Date.now();
    try {
        const response = await fetchImpl(url, { headers: { Range: 'bytes=0-0' }, signal: controller.signal });
        if (!response.ok && response.status !== 206) return null;
        return Date.now() - started;
    } catch (_) {
        return null;
    } finally {
        clearTimeout(timer);
    }
};

const latencyPoints = (ms) => {
    if (ms === null) return -200; // não respondeu: vai para o fim da fila
    if (ms < 500) return 30;
    if (ms < 1500) return 15;
    if (ms < 3000) return 0;
    return -30;
};

/**
 * @param {Array<{ addon: object, streams: object[] }>} groups streams agrupados por addon
 * @param {{ audio: 'dub'|'sub', device: object, probe?: object|false, fetchImpl?: Function }} options
 */
const selectStreams = async (groups, { audio, device, probe = DEFAULT_PROBE, fetchImpl = globalThis.fetch }) => {
    const seen = new Set();
    const ranked = [];
    for (const { addon, streams } of groups) {
        for (const stream of streams || []) {
            const key = stream.infoHash ? `${stream.infoHash}:${stream.fileIdx ?? ''}` : stream.url;
            if (!key || seen.has(key)) continue; // vários addons devolvem o mesmo torrent
            seen.add(key);
            const parsed = parseStream(stream, addon);
            const score = scoreStream(parsed, { audio, device });
            if (score !== -Infinity) ranked.push({ ...parsed, score });
        }
    }
    ranked.sort((a, b) => b.score - a.score);

    if (probe && typeof fetchImpl === 'function') {
        // fontes do PC não são medidas: estão na LAN, e o 1º byte de um torrent via PC espera os
        // metadados (a medição de 1,5 s jogaria a fonte mais rápida para o fim da fila)
        const candidates = ranked.slice(0, probe.candidates).filter((item) => item.kind === 'http' && !item.local);
        const timings = await Promise.all(candidates.map((item) => probeHttp(item.stream.url, probe.timeoutMs, fetchImpl)));
        // Se nenhum respondeu, o problema é a medição (CORS, rede bloqueada), não as fontes:
        // penalizar todos jogaria os melhores para trás dos que nem foram medidos.
        if (timings.every((ms) => ms === null)) return ranked;
        candidates.forEach((item, index) => {
            item.latencyMs = timings[index];
            item.score += latencyPoints(timings[index]);
        });
        ranked.sort((a, b) => b.score - a.score);
    }

    return ranked;
};

module.exports = selectStreams;
module.exports.latencyPoints = latencyPoints;
