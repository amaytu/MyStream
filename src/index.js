// Copyright (C) 2017-2023 Smart code 203358507

if (typeof process.env.SENTRY_DSN === 'string') {
    const Sentry = require('@sentry/browser');
    Sentry.init({ dsn: process.env.SENTRY_DSN });
}

const Bowser = require('bowser');
const browser = Bowser.parse(window.navigator?.userAgent || '');
if (browser?.platform?.type === 'desktop') {
    document.querySelector('meta[name="viewport"]')?.setAttribute('content', '');
}

const React = require('react');
const ReactDOM = require('react-dom/client');
const { HashRouter } = require('react-router-dom');
const i18n = require('i18next');
const { initReactI18next } = require('react-i18next');
const App = require('./App');
const { default: WebUpdateScreen } = require('./App/WebUpdateScreen');
const { CoreProvider } = require('./core');
const { FileDropProvider, PlatformProvider } = require('./common');
const { WindowFocusedProvider } = require('./common/useRouteFocused');
const { name: os } = require('./common/Platform/device');
const GoogleSync = require('./services/GoogleSync');
const Profiles = require('./services/Profiles');

// MyStream: só PT-BR (e inglês para chaves que faltarem). Carregar os 52 idiomas do Stremio
// eram ~4,5 MB de texto para a TV interpretar a cada abertura.
const translations = {
    'pt-BR': { translation: require('stremio-translations/pt-BR.json') },
    'en-US': { translation: require('stremio-translations/en-US.json') },
};

i18n
    .use(initReactI18next)
    .init({
        resources: translations,
        lng: 'pt-BR',
        fallbackLng: 'en-US',
        interpolation: {
            escapeValue: false
        }
    });

const appInfo = {
    appVersion: process.env.VERSION,
    shellVersion: null,
    platform: globalThis.chrome?.webview ? 'desktop' : 'web',
    os,
    notificationTemplates: ['prompt', 'spotlight-intro']
};

// MyStream: antes de o core iniciar (ele só lê a biblioteca na abertura):
//   1. troca de perfil marcada em "Quem está assistindo?" (src/services/Profiles);
//   2. com conta Google, o histórico da nuvem (espera no máximo 2,5 s; sem conta, abre na hora).
try {
    Profiles.applyPendingSwitch();
} catch (error) {
    console.warn('[Profiles] troca de perfil:', error.message); // o app abre mesmo assim
}
GoogleSync.beforeCoreInit().finally(() => {
    const root = ReactDOM.createRoot(document.getElementById('app'));
    root.render(
        <React.StrictMode>
            <PlatformProvider>
                <CoreProvider appInfo={appInfo}>
                    <FileDropProvider>
                        <HashRouter>
                            <WindowFocusedProvider>
                                <WebUpdateScreen />
                                <App />
                            </WindowFocusedProvider>
                        </HashRouter>
                    </FileDropProvider>
                </CoreProvider>
            </PlatformProvider>
        </React.StrictMode>
    );
    GoogleSync.start();
});
