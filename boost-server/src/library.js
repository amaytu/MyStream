// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Biblioteca local: varre as pastas configuradas (e, se ligado, os torrents completos do
// qBittorrent), descobre o ID IMDb de cada vídeo e guarda o índice em data/library.json.
// As pastas são vigiadas (fs.watch) e revarridas periodicamente.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bestMetaMatch, isVideo, parseName } from './names.js';

const CINEMETA = 'https://v3-cinemeta.strem.io';
const MAX_DEPTH = 6;

const fileId = (filePath) => crypto.createHash('sha1').update(filePath).digest('hex').slice(0, 16);

export class Library {
    constructor(config, { extraRoots = async () => [] } = {}) {
        this.config = config;
        this.extraRoots = extraRoots;
        this.indexFile = path.join(config.dataDir, 'library.json');
        this.files = new Map(); // id -> entry
        this.imdbCache = new Map(); // "type|title|year" -> imdbId|null
        this.scanning = null;
        this.watchers = [];
        this.load();
    }

    load() {
        try {
            const saved = JSON.parse(fs.readFileSync(this.indexFile, 'utf8'));
            for (const entry of saved.files || []) this.files.set(entry.id, entry);
            for (const [key, value] of saved.imdbCache || []) this.imdbCache.set(key, value);
        } catch (_) {
            // 1ª execução
        }
    }

    save() {
        const data = { files: [...this.files.values()], imdbCache: [...this.imdbCache.entries()] };
        fs.writeFileSync(this.indexFile, JSON.stringify(data));
    }

    start() {
        this.scan();
        const minutes = Math.max(1, this.config.library.rescanMinutes || 10);
        this.timer = setInterval(() => this.scan(), minutes * 60 * 1000);
        this.timer.unref();
        for (const folder of this.config.library.folders) {
            if (!fs.existsSync(folder.path)) continue;
            try {
                // recursive funciona no Windows/macOS e no Linux com Node 20+
                const watcher = fs.watch(folder.path, { recursive: true }, (_event, name) => {
                    if (name && isVideo(name)) this.scanSoon();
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
        this.watchers.forEach((watcher) => watcher.close());
    }

    scanSoon() {
        clearTimeout(this.soon);
        this.soon = setTimeout(() => this.scan(), 5000); // arquivo ainda sendo copiado: espera
    }

    scan() {
        if (this.scanning) return this.scanning;
        this.scanning = this.doScan().finally(() => {
            this.scanning = null;
        });
        return this.scanning;
    }

    async doScan() {
        const roots = [...this.config.library.folders];
        try {
            roots.push(...(await this.extraRoots()));
        } catch (error) {
            console.warn(`[library] fontes extras: ${error.message}`);
        }
        const found = new Map();
        for (const root of roots) {
            for (const filePath of walk(root.path, 0)) {
                const id = fileId(filePath);
                let stat;
                try {
                    stat = fs.statSync(filePath);
                } catch (_) {
                    continue;
                }
                const known = this.files.get(id);
                if (known && known.size === stat.size && known.mtimeMs === stat.mtimeMs) {
                    found.set(id, known);
                    continue;
                }
                const info = parseName(filePath);
                const language = root.audio && root.audio !== 'auto' ? root.audio : info.language;
                found.set(id, { id, path: filePath, name: path.basename(filePath), size: stat.size, mtimeMs: stat.mtimeMs, ...info, language });
            }
        }
        // ID IMDb para quem ainda não tem (sequencial, para não martelar o Cinemeta)
        for (const entry of found.values()) {
            if (entry.imdbId || !this.config.library.resolveImdb) continue;
            entry.imdbId = await this.resolveImdb(entry);
        }
        this.files = found;
        this.save();
        const matched = [...found.values()].filter((entry) => entry.imdbId).length;
        console.log(`[library] ${found.size} vídeos (${matched} identificados)`);
    }

    async resolveImdb({ type, title, year }) {
        const key = `${type}|${title}|${year ?? ''}`;
        if (this.imdbCache.has(key)) return this.imdbCache.get(key);
        let imdbId = null;
        try {
            const url = `${CINEMETA}/catalog/${type}/top/search=${encodeURIComponent(title)}.json`;
            const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
            if (response.ok) imdbId = bestMetaMatch((await response.json()).metas, { title, year });
            this.imdbCache.set(key, imdbId); // guarda até o "não achei" (não repete a busca)
        } catch (_) {
            // sem internet agora: tenta na próxima varredura
        }
        return imdbId;
    }

    /** Vídeos que correspondem ao pedido do Stremio. */
    find({ type, imdbId, season, episode }) {
        return [...this.files.values()].filter((entry) => {
            if (entry.imdbId !== imdbId) return false;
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
