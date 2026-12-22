// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Motor de torrent do PC (WebTorrent). Quando a TV pede um torrent via /boost, o PC baixa com a
// banda, a CPU e o disco dele e entrega o arquivo pronto (ou em cache progressivo) pela LAN.
// Depois continua semeando em segundo plano: na próxima vez o vídeo já está inteiro no disco.
//
// Estratégia de peças para começar rápido:
//   1. o torrent entra sem nada selecionado (deselect) — nada de baixar a temporada inteira;
//   2. só o arquivo pedido é selecionado, em ordem sequencial;
//   3. começo (headPercent) e fim (tailPercent) do arquivo viram peças críticas: o player lê o
//      cabeçalho e o índice (moov atom do MP4 / Cues do MKV) antes da 1ª imagem;
//   4. cada leitura do player (Range) cria um stream que o WebTorrent prioriza na hora (seek).

import fs from 'node:fs';
import path from 'node:path';
import WebTorrent from 'webtorrent';
import { isVideo } from './names.js';

const MB = 1024 * 1024;

const DEFAULT_TRACKERS = [
    'udp://tracker.opentrackr.org:1337/announce',
    'udp://open.demonii.com:1337/announce',
    'udp://open.stealth.si:80/announce',
    'udp://tracker.torrent.eu.org:451/announce',
    'udp://exodus.desync.com:6969/announce',
    'udp://tracker.openbittorrent.com:6969/announce',
];

/** Intervalo de peças que cobre [start, end) bytes do torrent. */
export const pieceRange = (pieceLength, start, end) => [Math.floor(start / pieceLength), Math.floor(Math.max(start, end - 1) / pieceLength)];

/** Peças do começo e do fim do arquivo que precisam chegar primeiro. */
export const edgePieces = ({ offset, length }, pieceLength, { headPercent = 3, tailPercent = 1 } = {}) => {
    const head = Math.min(length, Math.min(64 * MB, Math.max(8 * MB, length * headPercent / 100)));
    const tail = Math.min(length, Math.min(16 * MB, Math.max(2 * MB, length * tailPercent / 100)));
    return [
        pieceRange(pieceLength, offset, offset + head),
        pieceRange(pieceLength, offset + length - tail, offset + length),
    ];
};

export class Engine {
    constructor(config) {
        this.config = config;
        this.stateFile = path.join(config.dataDir, 'torrents.json');
        this.pending = new Map();
        this.state = new Map(); // infoHash -> { name, trackers, fileIdx, ids, addedAt, lastUsed }
        this.active = new Map(); // infoHash -> leituras em andamento
        fs.mkdirSync(config.torrent.downloadDir, { recursive: true });
        const t = config.torrent;
        this.client = new WebTorrent({
            maxConns: t.maxConnections, // PC aguenta: 120 conexões por torrent
            torrentPort: t.port, // porta fixa: dá para liberar no roteador e receber mais peers
            dht: true, // acha peers sem tracker
            lsd: true, // Local Service Discovery (BEP 14): troca peças com outros clientes da LAN
            utp: true, // uTP: atravessa melhor NAT e congestiona menos a rede de casa
            downloadLimit: t.downloadLimitMBps > 0 ? t.downloadLimitMBps * MB : -1,
            uploadLimit: t.uploadLimitMBps > 0 ? t.uploadLimitMBps * MB : -1,
        });
        this.client.on('error', (error) => console.warn(`[engine] ${error.message}`));
        this.load();
    }

    load() {
        try {
            for (const item of JSON.parse(fs.readFileSync(this.stateFile, 'utf8'))) this.state.set(item.infoHash, item);
        } catch (_) {
            // 1ª execução
        }
    }

    save() {
        // tamanho já baixado de cada torrent (vale também para os pausados, fora do cliente)
        for (const torrent of this.client.torrents) {
            const saved = this.state.get(torrent.infoHash);
            if (saved && torrent.ready) saved.bytes = torrent.downloaded;
        }
        const list = [...this.state.entries()].map(([infoHash, item]) => ({ infoHash, ...item }));
        fs.writeFileSync(this.stateFile, JSON.stringify(list, null, 2));
    }

    /**
     * Volta a semear os usados mais recentemente (até torrent.maxActive). Os outros ficam no
     * disco, pausados: aparecem na TV e voltam ao cliente na hora em que forem pedidos.
     */
    resume() {
        const recent = [...this.state.entries()]
            .sort(([, a], [, b]) => (b.lastUsed || 0) - (a.lastUsed || 0))
            .slice(0, this.maxActive);
        for (const [infoHash] of recent) {
            this.ensure(infoHash, { touch: false }).catch((error) => console.warn(`[engine] retomar ${infoHash}: ${error.message}`));
        }
    }

    get maxActive() {
        return Math.max(1, this.config.torrent.maxActive || 8);
    }

    /** Mantém no máximo maxActive torrents no cliente (conexões, RAM e upload do PC). */
    async trimActive(keep) {
        const extra = this.client.torrents.length - this.maxActive;
        if (extra <= 0) return;
        const idle = this.client.torrents
            .filter((torrent) => torrent.infoHash !== keep && !this.active.get(torrent.infoHash))
            .sort((a, b) => (this.state.get(a.infoHash)?.lastUsed || 0) - (this.state.get(b.infoHash)?.lastUsed || 0))
            .slice(0, extra);
        for (const torrent of idle) {
            const saved = this.state.get(torrent.infoHash);
            if (saved && torrent.ready) saved.bytes = torrent.downloaded;
            // sai do cliente mas os arquivos ficam no disco (destroyStore: false)
            await this.client.remove(torrent.infoHash, { destroyStore: false });
            console.log(`[engine] pausado (limite de ${this.maxActive} ativos): ${torrent.name || torrent.infoHash}`);
        }
        this.save();
    }

    /**
     * Garante o torrent no cliente com os metadados prontos.
     * @returns {Promise<import('webtorrent').Torrent>}
     */
    async ensure(infoHash, { trackers = [], fileIdx = null, id = null, touch = true } = {}) {
        infoHash = infoHash.toLowerCase();
        if (!/^[a-f0-9]{40}$/.test(infoHash)) throw new Error('infoHash inválido');
        const saved = this.state.get(infoHash) || { trackers: [], ids: [], addedAt: Date.now() };
        saved.trackers = [...new Set([...saved.trackers, ...trackers])].slice(0, 30);
        if (id && !saved.ids.includes(id)) saved.ids.push(id);
        if (Number.isInteger(fileIdx) && fileIdx >= 0) saved.fileIdx = fileIdx;
        if (touch || !saved.lastUsed) saved.lastUsed = Date.now();
        this.state.set(infoHash, saved);

        const existing = await this.client.get(infoHash);
        if (existing && existing.ready) return existing;
        if (this.pending.has(infoHash)) return this.pending.get(infoHash);

        const timeoutMs = this.config.torrent.metadataTimeoutSec * 1000;
        const promise = new Promise((resolve, reject) => {
            const announce = [...new Set([...saved.trackers, ...DEFAULT_TRACKERS])];
            const torrent = existing || this.client.add(`magnet:?xt=urn:btih:${infoHash}`, {
                path: this.config.torrent.downloadDir,
                announce,
                deselect: true, // nada baixa até escolhermos o arquivo
                strategy: 'sequential',
            });
            const timer = setTimeout(() => reject(new Error('sem peers/metadados a tempo')), timeoutMs);
            const done = () => {
                clearTimeout(timer);
                saved.name = torrent.name;
                this.save();
                if (Number.isInteger(saved.fileIdx)) this.focusFile(torrent, this.pickFile(torrent, saved.fileIdx));
                this.trimActive(infoHash).then(() => this.cleanup()).catch(() => null);
                resolve(torrent);
            };
            if (torrent.ready) done();
            else torrent.once('ready', done);
            torrent.once('error', (error) => {
                clearTimeout(timer);
                reject(error);
            });
        }).catch(async (error) => {
            await this.discard(infoHash);
            throw error;
        }).finally(() => this.pending.delete(infoHash));
        this.pending.set(infoHash, promise);
        return promise;
    }

    /**
     * Torrent que não achou metadados: sai do cliente (senão ficava procurando peers para sempre,
     * somando conexões e memória). Se nunca chegou a ter nome, sai também da lista.
     */
    async discard(infoHash) {
        try {
            if (await this.client.get(infoHash)) await this.client.remove(infoHash, { destroyStore: false });
        } catch (_) {
            // o WebTorrent já tirou (erro fatal do torrent)
        }
        if (!this.state.get(infoHash)?.name) this.state.delete(infoHash);
    }

    /** Arquivo pedido; sem índice válido, o maior vídeo do torrent. */
    pickFile(torrent, fileIdx) {
        if (Number.isInteger(fileIdx) && fileIdx >= 0 && torrent.files[fileIdx]) return torrent.files[fileIdx];
        return torrent.files.filter((file) => isVideo(file.name)).sort((a, b) => b.length - a.length)[0] || torrent.files[0];
    }

    /** Seleciona só este arquivo e coloca começo + fim na frente da fila. */
    focusFile(torrent, file) {
        if (!file || file._mystreamFocused) return;
        file._mystreamFocused = true;
        file.select();
        for (const [from, to] of edgePieces(file, torrent.pieceLength, this.config.torrent)) torrent.critical(from, to);
    }

    /** Abre uma leitura [start, end] do arquivo (o WebTorrent prioriza as peças dela). */
    open(torrent, file, start, end) {
        this.focusFile(torrent, file);
        const hash = torrent.infoHash;
        this.active.set(hash, (this.active.get(hash) || 0) + 1);
        const saved = this.state.get(hash);
        if (saved) saved.lastUsed = Date.now();
        const stream = file.createReadStream({ start, end });
        stream.once('close', () => this.active.set(hash, Math.max(0, (this.active.get(hash) || 1) - 1)));
        return stream;
    }

    /** Torrents que este PC já tem (completos ou em andamento) para um ID do Stremio. */
    forId(id) {
        return [...this.state.entries()]
            .filter(([, item]) => item.ids.includes(id))
            .map(([infoHash, item]) => ({ infoHash, ...item }));
    }

    async progressOf(infoHash) {
        const torrent = await this.client.get(infoHash);
        return torrent ? torrent.progress : 0;
    }

    /** Pasta/arquivo de um torrent no disco (só dentro de downloadDir). */
    storagePath(name) {
        if (!name) return null;
        const root = path.resolve(this.config.torrent.downloadDir);
        const target = path.resolve(root, name);
        return target.startsWith(root + path.sep) ? target : null;
    }

    /** Respeita maxCacheGB: apaga do disco os torrents usados há mais tempo (e que ninguém está vendo). */
    async cleanup() {
        const limit = this.config.torrent.maxCacheGB * 1024 * MB;
        if (!(limit > 0)) return;
        const inClient = new Map(this.client.torrents.map((torrent) => [torrent.infoHash, torrent]));
        const sizeOf = (hash) => (inClient.get(hash)?.ready ? inClient.get(hash).downloaded : this.state.get(hash)?.bytes || 0);
        let used = [...this.state.keys()].reduce((sum, hash) => sum + sizeOf(hash), 0);
        const oldest = [...this.state.entries()]
            .filter(([hash]) => !this.active.get(hash))
            .sort(([, a], [, b]) => (a.lastUsed || 0) - (b.lastUsed || 0));
        for (const [hash, saved] of oldest) {
            if (used <= limit) break;
            used -= sizeOf(hash);
            this.state.delete(hash);
            if (inClient.has(hash)) {
                await this.client.remove(hash, { destroyStore: true });
            } else {
                const target = this.storagePath(saved.name);
                if (target) fs.rmSync(target, { recursive: true, force: true });
            }
            console.log(`[engine] cache cheio: removido ${saved.name || hash}`);
        }
        this.save();
    }

    stats() {
        return {
            torrents: this.state.size,
            active: this.client.torrents.length,
            downloadMBps: +(this.client.downloadSpeed / MB).toFixed(2),
            uploadMBps: +(this.client.uploadSpeed / MB).toFixed(2),
            peers: this.client.torrents.reduce((sum, torrent) => sum + torrent.numPeers, 0),
        };
    }

    destroy() {
        return new Promise((resolve) => this.client.destroy(() => resolve()));
    }
}
