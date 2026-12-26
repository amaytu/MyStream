// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Títulos, sinopses e episódios em português. O catálogo do app (Cinemeta) só tem inglês; o
// TMDB tem pt-BR e chega pelo addon público "TMDB" do ElfHosted (sem chave de API).
//   - nomes dos cartões: guardados no aparelho (até 1500), pedidos só quando o cartão aparece;
//   - tela do título: nome, sinopse, logo e episódios, buscados ao abrir (guardados na memória).
// O que não vier em português (serviço fora, título desconhecido, episódio sem nome traduzido)
// fica no original. Falhou várias vezes seguidas:
// pausa 10 min para não travar a TV com pedidos que não vão dar certo.

const BASE = 'https://tmdb.elfhosted.com/%7B%22language%22%3A%22pt-BR%22%7D';
const STORAGE_KEY = 'mystream.ptbr.names';
const MAX_NAMES = 1500;
const MAX_METAS = 30;
const TIMEOUT_MS = 8000;
const CONCURRENCY = 4;
const FAILURES_TO_PAUSE = 3;
const PAUSE_MS = 10 * 60 * 1000;

/** Só filmes e séries do IMDb (o TMDB não conhece os ids do Kitsu dos animes). */
const supports = (type, id) => (type === 'movie' || type === 'series') && typeof id === 'string' && /^tt\d+$/.test(id);

// nome em outro alfabeto (ex.: título original coreano) não ajuda: fica o do catálogo
const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{S}\p{Zs}\p{M}]+$/u;
const usableText = (text) => typeof text === 'string' && text.trim().length > 0 && LATIN.test(text.trim());
// sem o nome do episódio em português, o TMDB inventa "Episódio 5": aí fica o nome original
const GENERIC_EPISODE = /^(epis[oó]dio|episode|ep\.?)\s*\d+$/i;
const usableTitle = (text) => usableText(text) && !GENERIC_EPISODE.test(text.trim());

// logo no tamanho de tela (a "original" do TMDB chega a centenas de KB)
const smallLogo = (url) => (typeof url === 'string' && url.startsWith('https://') ? url.replace('/t/p/original/', '/t/p/w500/') : null);

/**
 * O que interessa da resposta do addon.
 * @returns {{ name: string|null, description: string|null, logo: string|null, genres: string[], videos: Object<string, { title: string|null, overview: string|null }> }|null}
 */
const parseMeta = (json) => {
    const meta = json && json.meta;
    if (!meta || typeof meta !== 'object' || typeof meta.name !== 'string') return null;
    const videos = {};
    (Array.isArray(meta.videos) ? meta.videos : []).forEach((video) => {
        if (!video || typeof video.id !== 'string') return;
        const title = usableTitle(video.name) ? video.name.trim() : usableTitle(video.title) ? video.title.trim() : null;
        const overview = usableText(video.overview) ? video.overview.trim() : usableText(video.description) ? video.description.trim() : null;
        if (title !== null || overview !== null) videos[video.id] = { title, overview };
    });
    return {
        name: usableText(meta.name) ? meta.name.trim() : null,
        description: usableText(meta.description) ? meta.description.trim() : null,
        logo: smallLogo(meta.logo),
        // gêneros do TMDB: o perfil infantil decide por eles (services/Kids)
        genres: Array.isArray(meta.genres) ? meta.genres : [],
        videos,
    };
};

/**
 * Item do catálogo com os textos em português por cima (mesmos ids e campos). Sem tradução,
 * devolve o próprio item (mesma referência: nada redesenha à toa).
 */
const applyPt = (item, pt) => {
    if (!item || !pt) return item;
    const videos = Array.isArray(item.videos) && Object.keys(pt.videos).length > 0 ?
        item.videos.map((video) => {
            const extra = pt.videos[video.id];
            if (!extra) return video;
            return { ...video, title: extra.title ?? video.title, overview: extra.overview ?? video.overview };
        })
        :
        item.videos;
    return {
        ...item,
        name: pt.name ?? item.name,
        description: pt.description ?? item.description,
        logo: pt.logo ?? item.logo,
        videos,
    };
};

// ---------------------------------------------------------------- nomes guardados no aparelho

const defaultStorage = () => {
    try {
        return globalThis.localStorage || null;
    } catch (_) {
        return null;
    }
};

let names = null; // Map "tipo:id" → nome em português ('' = sem tradução)
let saveTimer = null;

const loadNames = () => {
    if (names !== null) return names;
    names = new Map();
    try {
        const storage = defaultStorage();
        const parsed = storage ? JSON.parse(storage.getItem(STORAGE_KEY)) : null;
        if (parsed && typeof parsed === 'object') Object.keys(parsed).forEach((key) => names.set(key, String(parsed[key])));
    } catch (_) {
        // guardado corrompido: começa de novo
    }
    return names;
};

const scheduleSave = () => {
    if (saveTimer !== null) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        try {
            const storage = defaultStorage();
            if (!storage) return;
            const entries = Array.from(loadNames().entries()).slice(-MAX_NAMES);
            storage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
        } catch (_) {
            // sem espaço: segue só na memória
        }
    }, 2000);
};

const rememberName = (key, name) => {
    const map = loadNames();
    map.delete(key); // reinsere no fim: os mais recentes ficam quando o limite corta
    map.set(key, name ?? '');
    scheduleSave();
};

/** Nome em português já conhecido: string (pode ser '' = sem tradução) ou undefined (ainda não sei). */
const cachedName = (type, id) => (supports(type, id) ? loadNames().get(`${type}:${id}`) : undefined);

// ---------------------------------------------------------------- busca (fila, falhas, memória)

const metas = new Map(); // "tipo:id" → resultado de parseMeta (só nesta abertura do app)
const pending = new Map();
const queue = [];
let running = 0;
let failures = 0;
let pausedUntil = 0;

const pump = () => {
    while (running < CONCURRENCY && queue.length > 0) {
        const job = queue.shift();
        running += 1;
        job().finally(() => {
            running -= 1;
            pump();
        });
    }
};

const fetchJson = async (url, fetchImpl) => {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;
    try {
        const response = await fetchImpl(url, controller ? { signal: controller.signal } : undefined);
        if (!response.ok) return { failed: response.status >= 500 || response.status === 429, json: null };
        return { failed: false, json: await response.json() };
    } catch (_) {
        return { failed: true, json: null };
    } finally {
        if (timer) clearTimeout(timer);
    }
};

/**
 * Textos em português de um título (nome, sinopse, logo, episódios).
 * @returns {Promise<ReturnType<typeof parseMeta>>} null se não houver tradução
 */
const loadPt = (type, id, { fetchImpl = globalThis.fetch, now = Date.now } = {}) => {
    if (!supports(type, id) || typeof fetchImpl !== 'function') return Promise.resolve(null);
    const key = `${type}:${id}`;
    if (metas.has(key)) return Promise.resolve(metas.get(key));
    if (pending.has(key)) return pending.get(key);
    if (now() < pausedUntil) return Promise.resolve(null);
    const promise = new Promise((resolve) => {
        queue.push(async () => {
            const { failed, json } = await fetchJson(`${BASE}/meta/${type}/${encodeURIComponent(id)}.json`, fetchImpl);
            if (failed) {
                failures += 1;
                if (failures >= FAILURES_TO_PAUSE) {
                    pausedUntil = now() + PAUSE_MS;
                    failures = 0;
                }
                resolve(null);
                return;
            }
            failures = 0;
            const pt = parseMeta(json);
            metas.set(key, pt);
            if (metas.size > MAX_METAS) metas.delete(metas.keys().next().value);
            rememberName(key, pt && pt.name);
            resolve(pt);
        });
        pump();
    }).finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
};

/** Só para os testes: esquece tudo o que está na memória. */
const resetForTests = () => {
    names = null;
    metas.clear();
    pending.clear();
    queue.length = 0;
    running = 0;
    failures = 0;
    pausedUntil = 0;
    if (saveTimer !== null) clearTimeout(saveTimer);
    saveTimer = null;
};

module.exports = { BASE, fetchJson, supports, parseMeta, applyPt, cachedName, loadPt, resetForTests };
