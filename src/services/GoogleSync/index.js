// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Sincronização da biblioteca com a conta Google (Drive, pasta oculta do app).
//
//   - Na ABERTURA do app (antes do core iniciar): baixa a cópia da nuvem e grava aqui o que
//     estiver mais novo. Espera no máximo 2,5 s; sem rede, abre normal e tenta na próxima.
//   - Ao fechar o player, a cada 3 min com mudanças e quando o app vai para segundo plano: junta
//     com a nuvem e envia (nunca sobrescreve às cegas o que outra TV mandou).
//   - Logo depois de entrar na conta (tela de login, src/App/LoginGate): junta, envia e recarrega
//     o app se veio histórico da nuvem.
//
// O login e o Drive ficam no lado nativo (GoogleAccount.java): os tokens nunca chegam à página.

const { buildSnapshot, readRemote, mergeSnapshots, applyToStorage, fingerprint } = require('./snapshot');

const BOOT_TIMEOUT_MS = 2500;
const REQUEST_TIMEOUT_MS = 30000;
const PERIODIC_MS = 3 * 60 * 1000;
const AFTER_PLAYER_MS = 4000;

const bridge = () => {
    const value = typeof window !== 'undefined' ? window.MyStreamTV : undefined;
    return value && typeof value.googleStatus === 'function' ? value : null;
};

const status = () => {
    const target = bridge();
    if (target === null) return null;
    try {
        return JSON.parse(target.googleStatus());
    } catch (_) {
        return null;
    }
};

const signedIn = () => {
    const current = status();
    return current !== null && current.state === 'signedIn';
};

let counter = 0;

/** Chama a ponte e espera a resposta pelo evento "mystream-google" ({ id, ok, data|error }). */
const request = (method, args, timeoutMs = REQUEST_TIMEOUT_MS) => new Promise((resolve, reject) => {
    const target = bridge();
    if (target === null || typeof target[method] !== 'function') {
        reject(new Error('sem ponte'));
        return;
    }
    const id = `g${Date.now()}-${++counter}`;
    const timer = setTimeout(() => {
        window.removeEventListener('mystream-google', onEvent);
        reject(new Error('tempo esgotado'));
    }, timeoutMs);
    function onEvent(event) {
        const detail = event.detail || {};
        if (detail.id !== id) return;
        clearTimeout(timer);
        window.removeEventListener('mystream-google', onEvent);
        if (detail.ok) resolve(detail.data);
        else reject(new Error(detail.error || 'falhou'));
    }
    window.addEventListener('mystream-google', onEvent);
    target[method](id, ...args);
});

let lastPushed = null;
let syncing = null;

/**
 * Junta esta TV com a nuvem.
 * @param {{ applyLocal?: boolean, timeoutMs?: number }} options applyLocal só antes do core
 *   iniciar (ou seguido de recarregar a página): o core reescreve a biblioteca inteira ao salvar.
 * @returns {Promise<{ pulled: number, pushed: boolean }>}
 */
const sync = ({ applyLocal = false, timeoutMs = REQUEST_TIMEOUT_MS } = {}) => {
    if (syncing) return syncing;
    syncing = (async () => {
        const storage = window.localStorage;
        // nuvem com erro ou ilegível: para aqui, sem enviar nada por cima
        const remote = readRemote(await request('googlePull', [], timeoutMs));
        const local = buildSnapshot(storage);
        const { snapshot, toLocal, localChanged, toRemote } = mergeSnapshots(local, remote);
        // perfis guardados e a lista de perfis podem ser gravados sempre; o perfil em uso só
        // antes do core iniciar (ou seguido de recarregar)
        const pulled = localChanged ? applyToStorage(storage, snapshot, toLocal, { includeActive: applyLocal }) : 0;
        let pushed = false;
        if (toRemote) {
            await request('googlePush', [JSON.stringify(snapshot)]);
            pushed = true;
        }
        lastPushed = fingerprint(applyLocal ? snapshot : local);
        return { pulled, pushed };
    })().finally(() => {
        syncing = null;
    });
    return syncing;
};

// Instalação nova: o core ainda não criou o armazenamento ("schema_version") e, ao criar, apaga a
// biblioteca. Nesse caso o histórico entra depois da 1ª inicialização do core (e recarrega uma vez).
const coreStorageReady = () => {
    try {
        return window.localStorage.getItem('schema_version') !== null;
    } catch (_) {
        return false;
    }
};

let firstRun = false;

/** Na abertura, antes do core: traz o histórico da nuvem (tempo limitado). */
const beforeCoreInit = () => {
    if (!signedIn()) return Promise.resolve(null);
    if (!coreStorageReady()) {
        firstRun = true;
        return Promise.resolve(null);
    }
    const deadline = new Promise((resolve) => setTimeout(() => resolve(null), BOOT_TIMEOUT_MS));
    const work = sync({ applyLocal: true, timeoutMs: BOOT_TIMEOUT_MS })
        .catch((error) => {
            console.warn('[GoogleSync] abertura:', error.message);
            return null;
        });
    return Promise.race([work, deadline]);
};

/** Envia se algo mudou desde o último envio. */
const pushIfChanged = () => {
    if (!signedIn()) return;
    if (fingerprint(buildSnapshot(window.localStorage)) === lastPushed) return;
    sync().catch((error) => console.warn('[GoogleSync] envio:', error.message));
};

let started = false;

/** Liga os gatilhos de envio (uma vez, depois que o app abriu). */
const start = () => {
    if (started || bridge() === null) return;
    started = true;
    // o core salva o progresso logo depois que o player fecha
    window.addEventListener('mystream-native-player', () => setTimeout(pushIfChanged, AFTER_PLAYER_MS));
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') pushIfChanged();
    });
    setInterval(pushIfChanged, PERIODIC_MS);
    if (firstRun) {
        // espera o core terminar a 1ª inicialização e então traz o histórico
        const waitCore = setInterval(() => {
            if (!window.core || !coreStorageReady()) return;
            clearInterval(waitCore);
            sync({ applyLocal: true })
                .then(({ pulled }) => {
                    if (pulled > 0) window.location.reload();
                })
                .catch((error) => console.warn('[GoogleSync] 1ª abertura:', error.message));
        }, 500);
    }
};

/**
 * Logo depois de entrar na conta (tela de login): traz o histórico da nuvem para esta TV.
 * @returns {Promise<number>} quantos itens vieram (se > 0, quem chamou recarrega o app)
 */
const afterSignIn = () => sync({ applyLocal: true }).then(({ pulled }) => pulled);

/** "Sincronizar agora" (Ajustes): junta, envia e recarrega se veio algo novo da nuvem. */
const syncNow = () => sync({ applyLocal: true }).then((result) => {
    if (result.pulled > 0) setTimeout(() => window.location.reload(), 1200);
    return result;
});

module.exports = { beforeCoreInit, start, syncNow, afterSignIn, status, bridge };
