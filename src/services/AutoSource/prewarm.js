// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Aquece o torrent antes do Play: o servidor local (Rivulet) já busca os metadados, conecta nos
// peers e baixa o começo do arquivo enquanto o usuário ainda está na tela do título. Quando o
// player abre, a parte lenta (achar peers + metadados) já passou. O servidor mantém o torrent
// vivo por 5 min sem uso, então só reaquece depois disso.

const WARM_FOR_MS = 4 * 60 * 1000;
const warmed = new Map();

const torrentFileUrl = (stream, serverUrl) => {
    const base = serverUrl.endsWith('/') ? serverUrl : `${serverUrl}/`;
    const fileIdx = Number.isInteger(stream.fileIdx) ? stream.fileIdx : 0;
    return `${base}${stream.infoHash.toLowerCase()}/${fileIdx}`;
};

// Fonte do PC Boost (/boost/{infoHash}/{fileIdx}): pedir o 1º e o último byte faz o PC já
// buscar peers, metadados, cabeçalho e índice do arquivo enquanto o usuário está na tela do título.
const PC_BOOST_URL = /\/boost\/[a-f0-9]{40}\/-?\d+/i;

const prewarmPcBoost = (stream, fetchImpl, now) => {
    const key = stream.url;
    if (warmed.has(key) && now - warmed.get(key) < WARM_FOR_MS) return false;
    warmed.set(key, now);
    Promise.all([
        fetchImpl(stream.url, { headers: { Range: 'bytes=0-0' } }),
        fetchImpl(stream.url, { headers: { Range: 'bytes=-1' } }),
    ]).catch(() => {
        warmed.delete(key); // PC saiu da rede: tenta de novo na próxima
    });
    return true;
};

/** @returns {boolean} true se começou a aquecer agora */
const prewarmTorrent = (stream, serverUrl, fetchImpl = globalThis.fetch, now = Date.now()) => {
    if (stream && typeof stream.url === 'string' && PC_BOOST_URL.test(stream.url) && typeof fetchImpl === 'function') {
        return prewarmPcBoost(stream, fetchImpl, now);
    }
    if (!stream || typeof stream.infoHash !== 'string' || stream.infoHash.length === 0) return false;
    if (typeof serverUrl !== 'string' || serverUrl.length === 0 || typeof fetchImpl !== 'function') return false;
    const key = `${stream.infoHash.toLowerCase()}:${stream.fileIdx ?? 0}`;
    if (warmed.has(key) && now - warmed.get(key) < WARM_FOR_MS) return false;
    warmed.set(key, now);
    const base = serverUrl.endsWith('/') ? serverUrl : `${serverUrl}/`;
    const sources = (Array.isArray(stream.sources) ? stream.sources : []).filter((source) => typeof source === 'string');
    fetchImpl(`${base}${stream.infoHash.toLowerCase()}/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ peerSearch: { sources } }),
    })
        // metadados prontos: pede o 1º e o último byte do arquivo, para o servidor já puxar o
        // cabeçalho e o índice do fim (MKV/MP4: o player lê os dois antes da 1ª imagem)
        .then((response) => (response && response.ok ?
            Promise.all([
                fetchImpl(torrentFileUrl(stream, serverUrl), { headers: { Range: 'bytes=0-0' } }),
                fetchImpl(torrentFileUrl(stream, serverUrl), { headers: { Range: 'bytes=-1' } }),
            ])
            :
            null))
        .catch(() => {
            warmed.delete(key); // falhou (servidor ainda subindo?): tenta de novo na próxima
        });
    return true;
};

const resetPrewarm = () => warmed.clear();

module.exports = { prewarmTorrent, resetPrewarm };
