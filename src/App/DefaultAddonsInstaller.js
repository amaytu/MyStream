// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Instala em silêncio os addons padrão definidos em config/default-addons.json.
// O usuário nunca vê nem gerencia addons: eles só alimentam o AutoSource.

const React = require('react');
const { useCore } = require('stremio/core');
const { useProfile } = require('stremio/common');
const { toReplace, withBuiltIn } = require('./defaultAddonRules');

const STORAGE_KEY = 'mystream.defaultAddons.attempted';
const FETCH_TIMEOUT_MS = 8000;

// App da TV: add-on do PC Boost. O endereço é fixo (proxy na própria TV, LocalBoost.java), que acha o
// PC na rede sozinho e responde vazio na hora quando ele está desligado.
const PC_BOOST = { name: 'MyStream PC', transportUrl: 'http://127.0.0.1:11471/manifest.json' };

const readDefaults = () => {
    let list = [];
    try {
        const parsed = JSON.parse(process.env.MYSTREAM_DEFAULT_ADDONS || '[]');
        list = Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        list = [];
    }
    const tvApp = typeof window !== 'undefined' && window.MyStreamTV !== undefined;
    return withBuiltIn(tvApp ? [PC_BOOST, ...list] : list);
};

const readAttempted = () => {
    try {
        return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'));
    } catch (_) {
        return new Set();
    }
};

const saveAttempted = (set) => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(set)));
    } catch (_) {
        // storage indisponível (modo privado / TV sem storage): tenta de novo no próximo boot
    }
};

const fetchManifest = async (transportUrl) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        const response = await fetch(transportUrl, { signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json();
    } finally {
        clearTimeout(timer);
    }
};

const DefaultAddonsInstaller = () => {
    const core = useCore();
    const profile = useProfile();
    const userId = profile.auth?.user?._id ?? 'anonymous';
    // lido via ref: a lista muda a cada install e não deve reiniciar o efeito
    const addonsRef = React.useRef(profile.addons);
    addonsRef.current = profile.addons;

    React.useEffect(() => {
        const defaults = readDefaults();
        if (defaults.length === 0) return;

        let cancelled = false;
        const attempted = readAttempted();
        const installedUrls = new Set(addonsRef.current.map((addon) => addon.transportUrl));
        const defaultUrls = new Set(defaults.map((addon) => addon.transportUrl));
        // "attempted" é por usuário: se o usuário (ou o app) remover um addon, não reinstala sozinho
        const pending = defaults.filter(({ transportUrl }) => !installedUrls.has(transportUrl) && !attempted.has(`${userId}|${transportUrl}`));

        const installedNow = new Set();
        (async () => {
            for (const { name, transportUrl } of pending) {
                if (cancelled) return;
                try {
                    const manifest = await fetchManifest(transportUrl);
                    const outdated = toReplace(manifest.id, addonsRef.current, defaultUrls, (url) => attempted.has(`${userId}|${url}`));
                    if (outdated === null || installedNow.has(manifest.id)) continue;
                    if (manifest.behaviorHints?.configurationRequired) {
                        console.warn(`[MyStream] ${name}: precisa de URL já configurada em config/default-addons.json`);
                        continue;
                    }
                    outdated.forEach((addon) => core.transport.dispatch({ action: 'Ctx', args: { action: 'UninstallAddon', args: addon } }));
                    core.transport.dispatch({
                        action: 'Ctx',
                        args: {
                            action: 'InstallAddon',
                            args: { transportUrl, manifest, flags: { official: false, protected: false } }
                        }
                    });
                    installedNow.add(manifest.id);
                    attempted.add(`${userId}|${transportUrl}`);
                    saveAttempted(attempted);
                } catch (error) {
                    // offline ou addon fora do ar: tenta de novo no próximo boot
                    console.warn(`[MyStream] Falha ao instalar ${name}:`, error.message);
                }
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [userId, core.transport]);

    return null;
};

module.exports = DefaultAddonsInstaller;
