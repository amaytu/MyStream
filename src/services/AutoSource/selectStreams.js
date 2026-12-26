// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Ordena os streams de todos os addons e mede a velocidade real dos melhores candidatos.
// Retorna a lista em ordem: o primeiro toca, os demais são fallback automático.

const parseStream = require('./parseStream');
const scoreStream = require('./scoreStream');
const { withoutCinema } = require('./inCinemas');
const { markAdCopies } = require('./adCopies');

// fonte que não responde em 1,5 s já é lenta demais para começar rápido
const DEFAULT_PROBE = { candidates: 3, timeoutMs: 1500 };

// Addons que não podem ser medidos: o link do FrostStream é da conta da pessoa (plays contados) e
// respondeu 410 ao player depois de medido. O primeiro acesso ao link tem que ser o do player.
const NEVER_PROBE = ['com.froststream'];

// Mede o tempo até o primeiro byte pedindo só 1 byte do arquivo.
const probeHttp = async (url, timeoutMs, fetchImpl) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let started = Date.now();
    try {
        const response = await fetchImpl(url, { headers: { Range: 'bytes=0-0' }, signal: controller.signal });
        if (!response.ok && response.status !== 206) return null;
        return Date.now() - started;
    } catch (_) {
        if (controller.signal.aborted) return null;
        // Pode ser só o CORS (o navegador esconde a resposta; o player nativo não liga para isso):
        // pergunta de novo sem ler a resposta. Servidor fora do ar falha aqui também.
        try {
            started = Date.now();
            await fetchImpl(url, { mode: 'no-cors', signal: controller.signal });
            return Date.now() - started;
        } catch (__) {
            return null;
        }
    } finally {
        clearTimeout(timer);
        controller.abort(); // servidor que ignora o Range mandaria o arquivo inteiro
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
    const all = [];
    for (const { addon, streams } of groups) {
        for (const stream of streams || []) {
            const key = stream.infoHash ? `${stream.infoHash}:${stream.fileIdx ?? ''}` : stream.url;
            if (!key || seen.has(key)) continue; // vários addons devolvem o mesmo torrent
            seen.add(key);
            all.push(parseStream(stream, addon));
        }
    }
    const ranked = withoutCinema(markAdCopies(all))
        .map((parsed) => ({ ...parsed, score: scoreStream(parsed, { audio, device }) }))
        .filter(({ score }) => score !== -Infinity);
    ranked.sort((a, b) => b.score - a.score);

    if (probe && typeof fetchImpl === 'function') {
        // fontes do PC não são medidas: estão na LAN, e o 1º byte de um torrent via PC espera os
        // metadados (a medição de 1,5 s jogaria a fonte mais rápida para o fim da fila)
        // nem as que pedem cabeçalhos: sem eles o site recusa, e a medição diria que está fora do ar
        const candidates = ranked.slice(0, probe.candidates).filter((item) => item.kind === 'http' && !item.local && !item.needsHeaders && !NEVER_PROBE.includes(item.addonId));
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
