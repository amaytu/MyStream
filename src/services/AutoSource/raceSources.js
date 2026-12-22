// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Corrida de fontes: abre as melhores fontes torrent AO MESMO TEMPO no servidor local e fica com
// a primeira que conecta nos peers e baixa os metadados (o que mais demora para começar um
// torrent). Só concorrem fontes da mesma resolução da melhor: velocidade não troca 1080p por 720p.
// As que perdem saem do servidor (ele reabre se o player precisar da reserva), menos a que já está
// tocando: o usuário pode apertar Play antes de a corrida acabar.

const MAX_RUNNERS = 3;
const DEFAULT_TIMEOUT_MS = 6000;
const races = new Map();
// torrent entregue ao player: a corrida nunca fecha este
let playing = null;

/** O player vai abrir esta fonte. */
const keepOpen = (stream) => {
    playing = stream && typeof stream.infoHash === 'string' ? stream.infoHash.toLowerCase() : null;
};

const streamKey = (stream) => `${String(stream.infoHash).toLowerCase()}:${stream.fileIdx ?? 0}`;

/** Quem entra na corrida: torrents distintos, mesma resolução da 1ª da lista. */
const runnersFor = (ranked) => {
    const first = Array.isArray(ranked) ? ranked[0] : null;
    if (!first || first.kind !== 'torrent' || typeof first.stream.infoHash !== 'string') return [];
    const seen = new Set();
    return ranked
        .filter((item) => item.kind === 'torrent' && typeof item.stream.infoHash === 'string' && item.resolution === first.resolution)
        .filter((item) => {
            const hash = item.stream.infoHash.toLowerCase();
            if (seen.has(hash)) return false;
            seen.add(hash);
            return true;
        })
        .slice(0, MAX_RUNNERS);
};

// POST /{infoHash}/create: o servidor só responde quando achou peers e baixou os metadados
const openTorrent = async (stream, serverUrl, fetchImpl) => {
    const base = serverUrl.endsWith('/') ? serverUrl : `${serverUrl}/`;
    const sources = (Array.isArray(stream.sources) ? stream.sources : []).filter((source) => typeof source === 'string');
    try {
        const response = await fetchImpl(`${base}${stream.infoHash.toLowerCase()}/create`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ peerSearch: { sources } }),
        });
        return Boolean(response && response.ok);
    } catch (_) {
        return false;
    }
};

/**
 * @param {Array<{stream, kind, resolution}>} ranked lista ordenada (AutoSource)
 * @returns {Promise<{stream: object, index: number, ms: number}|null>} a vencedora, ou null
 *   (sem corrida possível, ninguém respondeu a tempo ou todas falharam)
 */
const raceTorrents = (ranked, serverUrl, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, now = () => Date.now() } = {}) => {
    const runners = runnersFor(ranked);
    if (runners.length < 2 || typeof serverUrl !== 'string' || typeof fetchImpl !== 'function') return Promise.resolve(null);
    const key = runners.map((item) => streamKey(item.stream)).join('|');
    if (races.has(key)) return races.get(key);
    const started = now();
    const opening = [];
    const race = new Promise((resolve) => {
        let settled = false;
        let failures = 0;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(value);
        };
        const timer = setTimeout(() => finish(null), timeoutMs);
        runners.forEach((item, index) => {
            opening[index] = openTorrent(item.stream, serverUrl, fetchImpl);
            opening[index].then((ok) => {
                if (ok) {
                    // diagnóstico (lido pelo DevTools do WebView): quem venceu e em quanto tempo
                    if (!settled) globalThis.__mystreamLastRace = { winner: index + 1, runners: runners.length, ms: now() - started };
                    finish({ stream: item.stream, index, ms: now() - started });
                }
                else if (++failures === runners.length) finish(null);
            });
        });
    });
    races.set(key, race);
    race.then((winner) => {
        if (winner !== null) closeLosers(runners, winner, opening, serverUrl, fetchImpl);
    });
    // corrida que não deu em nada pode ser tentada de novo depois
    race.then((winner) => {
        if (winner === null) races.delete(key);
    });
    return race;
};

// Quem perdeu a corrida sai do servidor: cada torrent aberto mantém dezenas de conexões e memória
// (numa TV de 1,4 GB isso deixava tudo lento). Se precisar dela como reserva, o servidor reabre.
const closeLosers = (runners, winner, opening, serverUrl, fetchImpl) => {
    const base = serverUrl.endsWith('/') ? serverUrl : `${serverUrl}/`;
    runners.forEach((item, index) => {
        if (index === winner.index) return;
        const hash = item.stream.infoHash.toLowerCase();
        const close = () => (hash === playing ? null : Promise.resolve(fetchImpl(`${base}${hash}/remove`)).catch(() => null));
        close();
        // a abertura dela ainda podia estar no meio e recolocar o torrent no servidor: fecha de novo
        let settled = false;
        opening[index].then(() => {
            settled = true;
        });
        Promise.resolve().then(() => {
            if (!settled) opening[index].then((ok) => (ok ? close() : null));
        });
    });
};

const resetRaces = () => {
    races.clear();
    playing = null;
};

module.exports = { raceTorrents, runnersFor, keepOpen, resetRaces };
