// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Pareamento TV ↔ PC. O PC entrega arquivos do disco e recebe as URLs dos add-ons (que podem ter
// tokens), então estar na mesma rede não basta:
//
//   1. a janela do PC mostra um código de 6 dígitos (novo a cada início);
//   2. a TV manda o código uma vez (POST /pair) e recebe a chave deste PC;
//   3. daí em diante todo pedido leva a chave (Authorization: Bearer, ou ?k= nas URLs de vídeo).
//
// GET /health?nonce=… devolve HMAC(chave, nonce): a TV confere que é o PC pareado ANTES de mandar
// a chave ou os add-ons. Outro aparelho anunciando o mesmo nome na rede não passa nessa prova.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAX_FAILS = 5;
const LOCK_MS = 60 * 1000;

const same = (a, b) => {
    const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();
    return crypto.timingSafeEqual(digest(a), digest(b));
};

export class Pairing {
    /** @param {string|null} dataDir onde fica pairing.json; null = só em memória (testes) */
    constructor(dataDir = null, { now = Date.now } = {}) {
        this.now = now;
        this.code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
        this.fails = 0;
        this.lockedUntil = 0;
        const file = dataDir ? path.join(dataDir, 'pairing.json') : null;
        try {
            const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (/^[a-f0-9]{16}$/.test(saved.id) && /^[a-f0-9]{64}$/.test(saved.token)) {
                this.id = saved.id;
                this.token = saved.token;
                return;
            }
        } catch (_) {
            // 1ª execução (ou arquivo estragado): chave nova, a TV pareia de novo
        }
        this.id = crypto.randomBytes(8).toString('hex');
        this.token = crypto.randomBytes(32).toString('hex');
        if (file) fs.writeFileSync(file, JSON.stringify({ id: this.id, token: this.token }), { mode: 0o600 });
    }

    /** @returns {{ status: number, token?: string }} 200 certo, 403 código errado, 429 muitas tentativas */
    pair(code) {
        if (this.now() < this.lockedUntil) return { status: 429 };
        if (typeof code === 'string' && same(code, this.code)) {
            this.fails = 0;
            return { status: 200, token: this.token };
        }
        this.fails += 1;
        if (this.fails >= MAX_FAILS) {
            this.fails = 0;
            this.lockedUntil = this.now() + LOCK_MS;
        }
        return { status: 403 };
    }

    proof(nonce) {
        return crypto.createHmac('sha256', this.token).update(nonce).digest('hex');
    }

    allows(req) {
        const header = /^Bearer (.+)$/.exec(req.headers.authorization || '');
        const given = header ? header[1] : req.query.k;
        return typeof given === 'string' && same(given, this.token);
    }
}
