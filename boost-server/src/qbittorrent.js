// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Integração com o qBittorrent (Web API v2, qBittorrent 4.1+ e 5.x).
//
//  - Torrents COMPLETOS: entram na biblioteca como pastas extras (arquivo pronto no disco).
//  - Torrents EM ANDAMENTO: também aparecem na TV. Quando a TV toca um deles, pedimos ao
//    qBittorrent download sequencial + primeira/última peça primeiro + prioridade máxima no
//    arquivo, e só entregamos cada pedaço depois que a peça correspondente estiver baixada e
//    verificada (pieceStates = 2). Nada de entregar lixo de um arquivo pela metade.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { isVideo } from './names.js';

const PIECE_POLL_MS = 700;
const PIECE_WAIT_MS = 90_000;
const CHUNK = 1024 * 1024;

/** Posição do arquivo dentro do torrent = soma dos arquivos anteriores (ordem do torrent). */
export const withOffsets = (files) => {
    const sorted = [...files].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    let offset = 0;
    return sorted.map((file, position) => {
        const item = { ...file, index: file.index ?? position, offset };
        offset += file.size;
        return item;
    });
};

/** Peça do torrent que contém o byte `pos` do arquivo. */
export const pieceAt = (entry, pos) => Math.floor((entry.fileOffset + pos) / entry.pieceSize);

export class QBittorrent {
    constructor(config) {
        this.config = config.qbittorrent || { enabled: false };
        this.base = (this.config.url || '').replace(/\/$/, '');
        this.cookie = null;
        this.pieces = new Map(); // hash -> { at, states }
        this.prioritized = new Set();
    }

    get enabled() {
        return Boolean(this.config.enabled && this.base);
    }

    async login() {
        const response = await fetch(`${this.base}/api/v2/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: this.base },
            body: new URLSearchParams({ username: this.config.username || '', password: this.config.password || '' }),
            signal: AbortSignal.timeout(5000),
        });
        const cookie = (response.headers.get('set-cookie') || '').split(';')[0];
        // "Bypass authentication for clients on localhost" ligado: sem cookie, mas funciona
        this.cookie = response.ok && cookie ? cookie : '';
        if (!response.ok) throw new Error(`login no qBittorrent falhou (HTTP ${response.status})`);
    }

    async request(apiPath, { form = null, retry = true } = {}) {
        if (this.cookie === null) await this.login();
        const response = await fetch(`${this.base}/api/v2/${apiPath}`, {
            method: form ? 'POST' : 'GET',
            headers: {
                Referer: this.base,
                ...(this.cookie ? { Cookie: this.cookie } : {}),
                ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
            },
            body: form ? new URLSearchParams(form) : undefined,
            signal: AbortSignal.timeout(5000),
        });
        if (response.status === 403 && retry) {
            this.cookie = null; // sessão expirou
            return this.request(apiPath, { form, retry: false });
        }
        if (!response.ok) throw new Error(`qBittorrent ${apiPath}: HTTP ${response.status}`);
        const text = await response.text();
        try {
            return JSON.parse(text);
        } catch (_) {
            return text;
        }
    }

    /** Pastas/arquivos dos torrents completos. */
    async completedRoots() {
        if (!this.enabled) return [];
        const list = await this.request('torrents/info?filter=completed');
        return list
            .filter((torrent) => typeof torrent.content_path === 'string')
            .map((torrent) => ({ path: torrent.content_path, audio: 'auto' }));
    }

    /** Vídeos dos torrents ainda baixando (com o mapa de peças para servir com segurança). */
    async incompleteFiles() {
        if (!this.enabled) return [];
        const list = await this.request('torrents/info');
        const out = [];
        for (const torrent of list.filter((item) => item.progress < 1 && !/error|missing/i.test(item.state))) {
            const [props, files] = await Promise.all([
                this.request(`torrents/properties?hash=${torrent.hash}`),
                this.request(`torrents/files?hash=${torrent.hash}`),
            ]);
            // pasta temporária ("manter incompletos em…") ou a pasta final
            const folder = torrent.download_path || props.download_path || props.save_path || torrent.save_path;
            for (const file of withOffsets(files)) {
                if (!isVideo(file.name) || file.priority === 0) continue;
                out.push({
                    hash: torrent.hash,
                    fileIndex: file.index,
                    path: path.join(folder, file.name),
                    torrentName: torrent.name,
                    size: file.size,
                    progress: file.progress,
                    pieceSize: props.piece_size,
                    fileOffset: file.offset,
                });
            }
        }
        return out;
    }

    /** Liga sequencial + 1ª/última peça + prioridade máxima no arquivo (uma vez por arquivo). */
    async prioritize(entry) {
        const key = `${entry.hash}:${entry.fileIndex}`;
        if (this.prioritized.has(key)) return;
        this.prioritized.add(key);
        try {
            const [info] = await this.request(`torrents/info?hashes=${entry.hash}`);
            if (info && !info.seq_dl) await this.request('torrents/toggleSequentialDownload', { form: { hashes: entry.hash } });
            if (info && !info.f_l_piece_prio) await this.request('torrents/toggleFirstLastPiecePrio', { form: { hashes: entry.hash } });
            await this.request('torrents/filePrio', { form: { hash: entry.hash, id: String(entry.fileIndex), priority: '7' } });
            // qBittorrent 5 usa "start"; o 4.x, "resume"
            await this.request('torrents/start', { form: { hashes: entry.hash } })
                .catch(() => this.request('torrents/resume', { form: { hashes: entry.hash } }));
        } catch (error) {
            this.prioritized.delete(key);
            console.warn(`[qbittorrent] prioridade: ${error.message}`);
        }
    }

    async pieceStates(hash) {
        const cached = this.pieces.get(hash);
        if (cached && Date.now() - cached.at < PIECE_POLL_MS) return cached.states;
        const states = await this.request(`torrents/pieceStates?hash=${hash}`);
        this.pieces.set(hash, { at: Date.now(), states });
        return states;
    }

    async waitPiece(hash, piece, signal) {
        const deadline = Date.now() + PIECE_WAIT_MS;
        while (Date.now() < deadline) {
            if (signal.aborted) throw new Error('cancelado');
            const states = await this.pieceStates(hash);
            if (states[piece] === 2) return;
            await new Promise((resolve) => setTimeout(resolve, PIECE_POLL_MS));
        }
        throw new Error(`peça ${piece} não chegou a tempo`);
    }

    /** Lê [start, end] do arquivo, esperando cada peça ficar pronta. */
    open(entry, start, end) {
        const qb = this;
        const controller = new AbortController();
        async function* chunks() {
            await qb.prioritize(entry);
            // com "acrescentar .!qB aos incompletos", o arquivo tem outro nome até terminar
            const candidates = [entry.path, `${entry.path}.!qB`];
            const file = candidates.find((candidate) => fs.existsSync(candidate)) || entry.path;
            const handle = await fsp.open(file, 'r');
            try {
                let pos = start;
                while (pos <= end) {
                    const piece = pieceAt(entry, pos);
                    await qb.waitPiece(entry.hash, piece, controller.signal);
                    const pieceEnd = (piece + 1) * entry.pieceSize - entry.fileOffset - 1;
                    const chunkEnd = Math.min(end, pieceEnd, pos + CHUNK - 1);
                    const buffer = Buffer.alloc(chunkEnd - pos + 1);
                    const { bytesRead } = await handle.read(buffer, 0, buffer.length, pos);
                    if (bytesRead === 0) throw new Error('arquivo menor que o esperado');
                    yield buffer.subarray(0, bytesRead);
                    pos += bytesRead;
                }
            } finally {
                await handle.close();
            }
        }
        const stream = Readable.from(chunks(), { objectMode: false });
        stream.once('close', () => controller.abort());
        return stream;
    }
}
