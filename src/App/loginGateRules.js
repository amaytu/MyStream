// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Regras da porta de login (puro: testado em tests/googleSync.spec.js).

const NETWORK_RETRY_MS = 10000;
const MIN_REQUEST_GAP_MS = 3000;

/**
 * @param {object|null} status estado da conta (MyStreamTV.googleStatus())
 * @param {boolean} skipped a pessoa escolheu "Agora não" (entra depois, pelos Ajustes)
 * @returns {{ login: boolean, requestCode: boolean }}
 *   login: mostrar a tela de login
 *   requestCode: pedir um código novo agora (1ª vez, expirou, rede falhou)
 */
const decide = (status, now = Date.now(), lastRequestAt = 0, skipped = false) => {
    // fora da TV ou APK sem ID de cliente: o app abre direto
    if (status === null || status.state === 'unconfigured') return { login: false, requestCode: false };
    if (status.state === 'signedIn') return { login: false, requestCode: false };
    if (skipped) return { login: false, requestCode: false };
    const recent = now - lastRequestAt < MIN_REQUEST_GAP_MS;
    let requestCode = false;
    if (status.state === 'signedOut') requestCode = !recent;
    else if (status.state === 'pending') requestCode = typeof status.expiresAt === 'number' && status.expiresAt <= now && !recent;
    else if (status.state === 'error') {
        if (status.errorCode === 'expired') requestCode = !recent;
        else if (status.errorCode === 'network') requestCode = now - lastRequestAt >= NETWORK_RETRY_MS;
        // denied: espera o botão "Gerar outro código"; config: o APK está com o ID de cliente
        // errado, pedir de novo não resolve
    }
    return { login: true, requestCode };
};

const SKIP_KEY = 'mystream.login.skipped';

const loginSkipped = (storage = globalThis.localStorage) => {
    try {
        return storage.getItem(SKIP_KEY) === '1';
    } catch (_) {
        return false;
    }
};

const setLoginSkipped = (value, storage = globalThis.localStorage) => {
    try {
        if (value) storage.setItem(SKIP_KEY, '1');
        else storage.removeItem(SKIP_KEY);
    } catch (_) {
        // sem storage: pergunta de novo na próxima abertura
    }
};

module.exports = { decide, loginSkipped, setLoginSkipped };
