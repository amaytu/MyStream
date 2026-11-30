// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Porta de entrada do app da TV: sem conta Google conectada, mostra a tela de login (QR code);
// conectado, vai direto para o Início. Também volta para o login se a pessoa sair da conta nos
// Ajustes ou se o acesso for revogado no Google.
//
// Não bloqueia quando: fora do app da TV (navegador de desenvolvimento) ou APK gerado sem o ID de
// cliente do Google (docs/CONTA-GOOGLE.md).

import React, { useCallback, useEffect, useRef, useState } from 'react';
import LoginScreen from 'stremio/routes/Login';
import type { LoginStatus } from 'stremio/routes/Login/LoginScreen';
import { afterSignIn } from 'stremio/services/GoogleSync';
import { decide } from './loginGateRules';

type Bridge = {
    googleStatus?: () => string,
    googleLogin?: () => void,
};

const getBridge = (): Bridge | null => {
    const value = (window as unknown as { MyStreamTV?: Bridge }).MyStreamTV;
    return value && typeof value.googleStatus === 'function' ? value : null;
};

const readStatus = (bridge: Bridge | null): LoginStatus | null => {
    if (bridge === null || typeof bridge.googleStatus !== 'function') return null;
    try {
        return JSON.parse(bridge.googleStatus()) as LoginStatus;
    } catch (_) {
        return null;
    }
};

type Props = { children: React.ReactNode };

const LoginGate = ({ children }: Props) => {
    const bridge = getBridge();
    const [status, setStatus] = useState<LoginStatus | null>(() => readStatus(bridge));
    const [welcome, setWelcome] = useState<string | null>(null);
    // começou com login: mesmo depois de entrar, segura a tela até o histórico chegar
    const [showingLogin, setShowingLogin] = useState(() => decide(readStatus(bridge)).login);
    const lastRequestRef = useRef(0);

    const refresh = useCallback(() => setStatus(readStatus(bridge)), [bridge]);

    // estado: 1 s com a tela de login (código, "entrou!"), 15 s no app (saiu da conta?)
    useEffect(() => {
        if (bridge === null) return;
        const timer = setInterval(refresh, showingLogin ? 1000 : 15000);
        const onEvent = (event: Event) => {
            if ((event as CustomEvent<{ event?: string }>).detail?.event) refresh();
        };
        window.addEventListener('mystream-google', onEvent);
        return () => {
            clearInterval(timer);
            window.removeEventListener('mystream-google', onEvent);
        };
    }, [bridge, showingLogin, refresh]);

    const requestCode = useCallback(() => {
        lastRequestRef.current = Date.now();
        bridge?.googleLogin?.();
        setTimeout(refresh, 300);
    }, [bridge, refresh]);

    useEffect(() => {
        const decision = decide(status, Date.now(), lastRequestRef.current);
        if (decision.login && !showingLogin) setShowingLogin(true);
        // código novo sozinho: na 1ª vez, quando expira e quando a rede falhou (a cada 10 s)
        if (decision.requestCode) requestCode();
        if (showingLogin && status?.state === 'signedIn' && welcome === null) {
            const name = (status.name || status.email || '').split(' ')[0];
            setWelcome(name ? `Olá, ${name}!` : 'Pronto!');
            // "Olá, fulano!" fica na tela pelo menos 1,5 s, mesmo se o histórico chegar antes
            const minimum = new Promise((resolve) => setTimeout(resolve, 1500));
            Promise.all([afterSignIn(), minimum])
                .then(([pulled]: [number, unknown]) => {
                    // veio histórico da nuvem: recarrega para o core ler a biblioteca nova
                    if (pulled > 0) window.location.reload();
                    else setShowingLogin(false);
                })
                .catch(() => setShowingLogin(false))
                .finally(() => setWelcome(null));
        }
    }, [status, showingLogin, welcome, requestCode]);

    if (!showingLogin) return <>{children}</>;
    return <LoginScreen status={status} welcome={welcome} onRetry={requestCode} />;
};

export default LoginGate;
