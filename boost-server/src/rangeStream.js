// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Entrega um arquivo (do disco ou de um torrent) com suporte a HTTP Range (206 Partial Content).
// É isso que deixa o player da TV avançar/voltar na hora: ele pede só o pedaço que precisa
// (ex.: "bytes=734003200-") em vez de baixar o arquivo do começo.

import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const MIME = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.webm': 'video/webm',
    '.avi': 'video/x-msvideo',
    '.ts': 'video/mp2t',
    '.m2ts': 'video/mp2t',
    '.wmv': 'video/x-ms-wmv',
    '.srt': 'application/x-subrip',
    '.vtt': 'text/vtt',
};

export const mimeFor = (name) => MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';

/**
 * Interpreta o cabeçalho Range. Só o 1º intervalo é atendido (players de vídeo pedem um por vez).
 * @returns {{start:number,end:number}|null|'invalid'} null = arquivo inteiro
 */
export const parseRange = (header, size) => {
    if (typeof header !== 'string' || header.length === 0) return null;
    const match = /^bytes=(\d*)-(\d*)/.exec(header.trim());
    if (!match || (match[1] === '' && match[2] === '')) return 'invalid';
    let start;
    let end;
    if (match[1] === '') {
        // sufixo: "bytes=-500" = os últimos 500 bytes (players leem o índice no fim do MP4/MKV)
        const suffix = Number(match[2]);
        if (suffix === 0) return 'invalid';
        start = Math.max(0, size - suffix);
        end = size - 1;
    } else {
        start = Number(match[1]);
        end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
    }
    if (start >= size || start > end) return 'invalid';
    return { start, end };
};

/**
 * @param {{ size:number, name:string, open:(start:number,end:number)=>import('node:stream').Readable }} source
 */
export const serveRange = async (req, res, { size, name, open }) => {
    const range = parseRange(req.headers.range, size);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', mimeFor(name));
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`);
    // conteúdo pode mudar (torrent sendo baixado): não deixar proxies guardarem
    res.setHeader('Cache-Control', 'no-store');

    if (range === 'invalid') {
        res.status(416).setHeader('Content-Range', `bytes */${size}`);
        return res.end();
    }
    const { start, end } = range || { start: 0, end: size - 1 };
    if (range) {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
    } else {
        res.status(200);
    }
    res.setHeader('Content-Length', String(end - start + 1));
    if (req.method === 'HEAD' || size === 0) return res.end();

    const stream = open(start, end);
    // a TV fecha a conexão a cada seek: isso não é erro
    req.on('close', () => stream.destroy());
    try {
        await pipeline(stream, res);
    } catch (error) {
        if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE' && error.code !== 'ECONNRESET') {
            console.warn(`[range] ${name}: ${error.message}`);
        }
    }
};
