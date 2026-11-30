// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Regras da porta de login (puro: testado em tests/googleSync.spec.js).

const NETWORK_RETRY_MS = 10000;
const MIN_REQUEST_GAP_MS = 3000;

/**
 * @param {object|null} status estado da conta (MyStreamTV.googleStatus())
 * @returns {{ login: boolean, requestCode: boolean }}
 *   login: mostrar a tela de login
 *   requestCode: pedir um código novo agora (1ª vez, expirou, rede falhou)
 */
const decide = (status, now = Date.now(), lastRequestAt = 0) => {
    // fora da TV ou APK sem ID de cliente: o app abre direto
    if (status === null || status.state === 'unconfigured') return { login: false, requestCode: false };
    if (status.state === 'signedIn') return { login: false, requestCode: false };
    const recent = now - lastRequestAt < MIN_REQUEST_GAP_MS;
    let requestCode = false;
    if (status.state === 'signedOut') requestCode = !recent;
    else if (status.state === 'pending') requestCode = typeof status.expiresAt === 'number' && status.expiresAt <= now && !recent;
    else if (status.state === 'error') {
        if (status.errorCode === 'expired') requestCode = !recent;
        else if (status.errorCode === 'network') requestCode = now - lastRequestAt >= NETWORK_RETRY_MS;
        // denied: espera o botão "Gerar outro código"
    }
    return { login: true, requestCode };
};

module.exports = { decide };
