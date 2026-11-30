// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Biblioteca local: varre as pastas configuradas e o qBittorrent (completos e em andamento),
// descobre o ID de cada vídeo (IMDb pelo Cinemeta; Kitsu nas pastas de anime), acha as legendas
// ao lado do vídeo e guarda o índice em data/library.json. Pastas vigiadas (fs.watch) e
// revarridas periodicamente.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bestMetaMatch, isVideo, parseName } from './names.js';

const CINEMETA = 'https://v3-cinemeta.strem.io';
const KITSU_ADDON = 'https://anime-kitsu.strem.fun';
const MAX_DEPTH = 6;
const SUBTITLE_EXT = new Set(['.srt', '.vtt']);
const SUBTITLE_FOLDERS = /^(subs?|subtitles?|legendas?)$/i;

const hashId = (value) => crypto.createHash('sha1').update(value).digest('hex').slice(0, 16);

/** Idioma de uma legenda pelo sufixo do nome ("Filme.pt-BR.srt", "Filme.eng.srt"). */
export const subtitleLang = (suffix, fallback = 'pob') => {
    const text = suffix.toLowerCase();
    if (/pt[-_. ]?br|ptbr|pob|brazil|brasil|portugu/.test(text)) return 'pob';
    if (/(^|[._\- ])(pt|por)($|[._\- ])/.test(text)) return 'por';
    if (/(^|[._\- ])(en|eng|english)($|[._\- ])/.test(text)) return 'eng';
    if (/(^|[._\- ])(es|spa|spanish|espanol)($|[._\- ])/.test(text)) return 'spa';
    return fallback;
};

/** Legendas do vídeo: mesmo nome na pasta, ou numa subpasta Subs/Legendas. */
export const findSubtitles = (videoPath, fallbackLang) => {
    const dir = path.dirname(videoPath);
    const stem = path.basename(videoPath, path.extname(videoPath)).toLowerCase();
    const found = [];
    const look = (folder, requireStem) => {
        let names = [];
        try {
            names = fs.readdirSync(folder);
        } catch (_) {
            return;
        }
        for (const name of names) {
            const ext = path.extname(name).toLowerCase();
            if (!SUBTITLE_EXT.has(ext)) continue;
            const lower = name.toLowerCase();
            if (requireStem && !lower.startsWith(stem)) continue;
            const suffix = requireStem ? lower.slice(stem.length, -ext.length) : lower.slice(0, -ext.length);
            found.push({ path: path.join(folder, name), lang: subtitleLang(suffix, fallbackLang) });
        }
    };
    look(dir, true);
    try {
        for (const sub of fs.readdirSync(dir, { withFileTypes: true })) {
            if (sub.isDirectory() && SUBTITLE_FOLDERS.test(sub.name)) look(path.join(dir, sub.name), false);
        }
    } catch (_) {
        // sem permissão
    }
    // PT-BR primeiro: é a que o player da TV procura
    return found.sort((a, b) => Number(b.lang === 'pob') - Number(a.lang === 'pob')).slice(0, 10);
};

export class Library {
    constructor(config, { qbittorrent = null } = {}) {
        this.config = config;
        this.qbittorrent = qbittorrent;
        this.indexFile = path.join(config.dataDir, 'library.json');
        this.files = new Map(); // id -> entry
        this.idCache = new Map(); // "fonte|tipo|título|ano" -> id|null
        this.kitsuSearch = undefined;
        this.scanning = null;
        this.watchers = [];
        this.load();
    }

    load() {
        try {
            const saved = JSON.parse(fs.readFileSync(this.indexFile, 'utf8'));
            for (const entry of saved.files || []) this.files.set(entry.id, entry);
            for (const [key, value] of saved.idCache || saved.imdbCache || []) this.idCache.set(key, value);
        } catch (_) {
            // 1ª execução
        }
    }

    save() {
        const data = { files: [...this.files.values()], idCache: [...this.idCache.entries()] };
        fs.writeFileSync(this.indexFile, JSON.stringify(data));
    }

    start() {
        this.scan();
        const minutes = Math.max(1, this.config.library.rescanMinutes || 10);
        this.timer = setInterval(() => this.scan(), minutes * 60 * 1000);
        this.timer.unref();
        // qBittorrent em andamento: o progresso muda rápido, revarre a cada 2 min
        if (this.qbittorrent?.enabled) {
            this.qbTimer = setInterval(() => this.scan(), 2 * 60 * 1000);
            this.qbTimer.unref();
        }
        for (const folder of this.config.library.folders) {
            if (!fs.existsSync(folder.path)) continue;
            try {
                // recursive funciona no Windows/macOS e no Linux com Node 20+
                const watcher = fs.watch(folder.path, { recursive: true }, (_event, name) => {
                    if (name && (isVideo(name) || SUBTITLE_EXT.has(path.extname(name).toLowerCase()))) this.scanSoon();
                });
                watcher.on('error', () => null);
                this.watchers.push(watcher);
            } catch (_) {
                // sem watch: fica só a varredura periódica
            }
        }
    }

    stop() {
        clearInterval(this.timer);
        clearInterval(this.qbTimer);
        this.watchers.forEach((watcher) => watcher.close());
    }

    scanSoon() {
        clearTimeout(this.soon);
        this.soon = setTimeout(() => this.scan(), 5000); // arquivo ainda sendo copiado: espera
    }

    scan() {
        if (this.scanning) return this.scanning;
        this.scanning = this.doScan().catch((error) => console.warn(`[library] ${error.message}`)).finally(() => {
            this.scanning = null;
        });
        return this.scanning;
    }

    entryFor(filePath, stat, folder, extra = {}) {
        const info = parseName(filePath);
        const language = folder.audio && folder.audio !== 'auto' ? folder.audio : info.language;
        return {
            id: hashId(extra.source === 'qbit' ? `qbit:${extra.hash}:${extra.fileIndex}` : filePath),
            path: filePath,
            name: path.basename(filePath),
            size: stat.size,
            mtimeMs: stat.mtimeMs,
            anime: Boolean(folder.anime),
            ...info,
            language,
            subtitles: extra.source === 'qbit' ? [] : findSubtitles(filePath, this.config.library.defaultSubtitleLang || 'pob'),
            source: 'disk',
            ...extra,
        };
    }

    async doScan() {
        const roots = [...this.config.library.folders];
        let incomplete = [];
        if (this.qbittorrent?.enabled) {
            try {
                roots.push(...(await this.qbittorrent.completedRoots()));
                incomplete = await this.qbittorrent.incompleteFiles();
            } catch (error) {
                console.warn(`[library] qBittorrent: ${error.message}`);
            }
        }
        // arquivos pela metade do qBittorrent NUNCA entram como arquivo pronto (seriam lixo)
        const partial = new Set(incomplete.flatMap((item) => [item.path, `${item.path}.!qB`]).map((item) => path.resolve(item)));

        const found = new Map();
        for (const root of roots) {
            for (const filePath of walk(root.path, 0)) {
                if (partial.has(path.resolve(filePath))) continue;
                let stat;
                try {
                    stat = fs.statSync(filePath);
                } catch (_) {
                    continue;
                }
                const id = hashId(filePath);
                const known = this.files.get(id);
                if (known && known.source === 'disk' && known.size === stat.size && known.mtimeMs === stat.mtimeMs) {
                    // legendas podem ter chegado depois do vídeo
                    found.set(id, { ...known, subtitles: findSubtitles(filePath, this.config.library.defaultSubtitleLang || 'pob') });
                    continue;
                }
                found.set(id, this.entryFor(filePath, stat, root));
            }
        }
        for (const item of incomplete) {
            // o nome do torrent costuma ser melhor que o do arquivo para identificar o título
            const named = path.join(item.torrentName, path.basename(item.path));
            const entry = this.entryFor(named, { size: item.size, mtimeMs: 0 }, { audio: 'auto' }, {
                source: 'qbit',
                hash: item.hash,
                fileIndex: item.fileIndex,
                pieceSize: item.pieceSize,
                fileOffset: item.fileOffset,
                progress: item.progress,
            });
            const known = this.files.get(entry.id);
            entry.path = item.path;
            entry.imdbId = entry.imdbId || known?.imdbId || null;
            entry.kitsuId = entry.kitsuId || known?.kitsuId || null;
            found.set(entry.id, entry);
        }

        // IDs que faltam (sequencial, para não martelar os catálogos)
        if (this.config.library.resolveImdb) {
            for (const entry of found.values()) {
                if (entry.anime && !entry.kitsuId) entry.kitsuId = await this.resolveKitsu(entry);
                if (!entry.imdbId && !entry.anime) entry.imdbId = await this.resolveImdb(entry);
            }
        }
        this.files = found;
        this.save();
        const matched = [...found.values()].filter((entry) => entry.imdbId || entry.kitsuId).length;
        console.log(`[library] ${found.size} vídeos (${matched} identificados, ${incomplete.length} baixando no qBittorrent)`);
    }

    async cachedLookup(key, lookup) {
        if (this.idCache.has(key)) return this.idCache.get(key);
        try {
            const id = await lookup();
            this.idCache.set(key, id); // guarda até o "não achei" (não repete a busca)
            return id;
        } catch (_) {
            return null; // sem internet agora: tenta na próxima varredura
        }
    }

    resolveImdb({ type, title, year }) {
        return this.cachedLookup(`imdb|${type}|${title}|${year ?? ''}`, async () => {
            const url = `${CINEMETA}/catalog/${type}/top/search=${encodeURIComponent(title)}.json`;
            const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return bestMetaMatch((await response.json()).metas, { title, year });
        });
    }

    /** Anime: busca no catálogo do add-on Anime Kitsu (o mesmo que o app usa). */
    resolveKitsu({ title, year }) {
        return this.cachedLookup(`kitsu|${title}|${year ?? ''}`, async () => {
            if (this.kitsuSearch === undefined) {
                const manifest = await (await fetch(`${KITSU_ADDON}/manifest.json`, { signal: AbortSignal.timeout(8000) })).json();
                const catalog = (manifest.catalogs || []).find((item) => (item.extra || []).some((extra) => extra.name === 'search'));
                this.kitsuSearch = catalog ? `${KITSU_ADDON}/catalog/${catalog.type}/${catalog.id}` : null;
            }
            if (!this.kitsuSearch) return null;
            const response = await fetch(`${this.kitsuSearch}/search=${encodeURIComponent(title)}.json`, { signal: AbortSignal.timeout(8000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return bestMetaMatch((await response.json()).metas, { title, year });
        });
    }

    /** Vídeos que correspondem ao pedido do Stremio (IMDb ou Kitsu). */
    find({ type, imdbId, kitsuId, season, episode }) {
        return [...this.files.values()].filter((entry) => {
            if (kitsuId) {
                if (entry.kitsuId !== kitsuId) return false;
                return episode === null ? entry.episode === null : entry.episode === episode;
            }
            if (!imdbId || entry.imdbId !== imdbId) return false;
            if (type === 'series') return entry.season === season && entry.episode === episode;
            return entry.type === 'movie' || entry.episode === null;
        });
    }

    get(id) {
        return this.files.get(id) || null;
    }
}

function* walk(dir, depth) {
    if (depth > MAX_DEPTH) return;
    // raiz que já é um arquivo (torrent de arquivo único no qBittorrent)
    if (depth === 0 && isVideo(dir)) {
        try {
            if (fs.statSync(dir).isFile()) yield dir;
        } catch (_) {
            // sumiu
        }
        return;
    }
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
        return;
    }
    for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) yield* walk(full, depth + 1);
        else if (entry.isFile() && isVideo(entry.name)) yield full;
    }
}
