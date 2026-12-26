// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Porta de entrada do app da TV:
//   1. sem conta Google conectada → tela de login (QR code), com "Agora não" para usar sem conta;
//   2. "Quem está assistindo?" a cada abertura do app (e em Ajustes > Trocar perfil);
//   3. Início.
// Volta ao login se a pessoa sair da conta nos Ajustes ou se o acesso for revogado no Google.
//
// Fora do app da TV (navegador de desenvolvimento) abre direto. APK sem o ID de cliente do
// Google (docs/CONTA-GOOGLE.md) pula o login, mas mantém os perfis.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import LoginScreen from 'stremio/routes/Login';
import type { LoginStatus } from 'stremio/routes/Login/LoginScreen';
import ProfilePicker from 'stremio/routes/Profiles';
import { afterSignIn } from 'stremio/services/GoogleSync';
import {
    listProfiles, ensureProfiles, createProfile, updateProfile, deleteProfile, requestSwitch, chosenThisLaunch, markChosen,
} from 'stremio/services/Profiles';
import { decide, loginSkipped, setLoginSkipped } from './loginGateRules';

type Bridge = {
    googleStatus?: () => string,
    googleLogin?: () => void,
    googleCancel?: () => void,
};

type Stage = 'login' | 'profiles' | 'app';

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

const firstName = (status: LoginStatus | null) => ((status?.name || status?.email || '').split(/[\s@]/)[0] || '');

const initialStage = (bridge: Bridge | null, status: LoginStatus | null): Stage => {
    if (bridge === null) return 'app';
    if (decide(status, Date.now(), 0, loginSkipped()).login) return 'login';
    return chosenThisLaunch() ? 'app' : 'profiles';
};

type Props = { children: React.ReactNode };

const LoginGate = ({ children }: Props) => {
    const bridge = getBridge();
    const [status, setStatus] = useState<LoginStatus | null>(() => readStatus(bridge));
    const [stage, setStage] = useState<Stage>(() => initialStage(bridge, readStatus(bridge)));
    const [welcome, setWelcome] = useState<string | null>(null);
    const [profiles, setProfiles] = useState(() => listProfiles());
    const [opening, setOpening] = useState<string | null>(null);
    const lastRequestRef = useRef(0);

    const refresh = useCallback(() => setStatus(readStatus(bridge)), [bridge]);

    // estado da conta: 1 s na tela de login (código, "entrou!"), 15 s no resto (saiu da conta?)
    useEffect(() => {
        if (bridge === null) return;
        const timer = setInterval(refresh, stage === 'login' ? 1000 : 15000);
        const onEvent = (event: Event) => {
            if ((event as CustomEvent<{ event?: string }>).detail?.event) refresh();
        };
        window.addEventListener('mystream-google', onEvent);
        return () => {
            clearInterval(timer);
            window.removeEventListener('mystream-google', onEvent);
        };
    }, [bridge, stage, refresh]);

    // Ajustes > Trocar perfil
    useEffect(() => {
        const onSwitch = () => {
            markChosen(false);
            setStage('profiles');
        };
        window.addEventListener('mystream-profiles', onSwitch);
        return () => window.removeEventListener('mystream-profiles', onSwitch);
    }, []);

    // Ajustes > Entrar com Google, para quem tinha escolhido "Agora não"
    useEffect(() => {
        const onLogin = () => {
            setLoginSkipped(false);
            lastRequestRef.current = 0;
            refresh();
            setStage('login');
        };
        window.addEventListener('mystream-login', onLogin);
        return () => window.removeEventListener('mystream-login', onLogin);
    }, [refresh]);

    const skipLogin = useCallback(() => {
        setLoginSkipped(true);
        bridge?.googleCancel?.();
        refresh();
        setStage(chosenThisLaunch() ? 'app' : 'profiles');
    }, [bridge, refresh]);

    // ao mostrar os perfis, garante o "Principal" (com o primeiro nome da conta Google)
    useEffect(() => {
        if (stage === 'profiles') setProfiles(ensureProfiles(firstName(readStatus(bridge))));
    }, [stage, bridge]);

    const requestCode = useCallback(() => {
        lastRequestRef.current = Date.now();
        bridge?.googleLogin?.();
        setTimeout(refresh, 300);
    }, [bridge, refresh]);

    useEffect(() => {
        if (bridge === null) return;
        const decision = decide(status, Date.now(), lastRequestRef.current, loginSkipped());
        if (decision.login && stage !== 'login') {
            setStage('login');
            return;
        }
        // código novo sozinho: na 1ª vez, quando expira e quando a rede falhou (a cada 10 s)
        if (decision.requestCode) requestCode();
        if (stage === 'login' && status?.state === 'signedIn' && welcome === null) {
            const name = firstName(status);
            setWelcome(name ? `Olá, ${name}!` : 'Pronto!');
            // "Olá, fulano!" fica na tela pelo menos 1,5 s, mesmo se o histórico chegar antes
            const minimum = new Promise((resolve) => setTimeout(resolve, 1500));
            Promise.all([afterSignIn(), minimum])
                .then(([pulled]: [number, unknown]) => {
                    // veio histórico da nuvem: recarrega para o core ler a biblioteca nova
                    if (pulled > 0) window.location.reload();
                    else setStage('profiles');
                })
                .catch(() => setStage('profiles'))
                .finally(() => setWelcome(null));
        }
    }, [bridge, status, stage, welcome, requestCode]);

    const choose = useCallback((id: string) => {
        markChosen();
        if (requestSwitch(id)) {
            // a troca acontece na abertura, antes do core (src/services/Profiles)
            setOpening(id);
            setTimeout(() => window.location.reload(), 400);
        } else {
            setStage('app');
        }
    }, []);
    const create = useCallback((name: string, avatar: { url: string, title: string } | null, kids: boolean) => {
        const id = createProfile(name, undefined, { avatar, kids });
        setProfiles(listProfiles());
        if (id !== null) choose(id);
    }, [choose]);
    const update = useCallback((id: string, changes: { name?: string, avatar?: { url: string, title: string } | null, kids?: boolean }) => {
        updateProfile(id, changes);
        setProfiles(listProfiles());
    }, []);
    const remove = useCallback((id: string) => {
        deleteProfile(id);
        setProfiles(listProfiles());
    }, []);

    if (stage === 'login') return <LoginScreen status={status} welcome={welcome} onRetry={requestCode} onSkip={skipLogin} />;
    if (stage === 'profiles') return <ProfilePicker profiles={profiles} opening={opening} onChoose={choose} onCreate={create} onUpdate={update} onDelete={remove} />;
    return <>{children}</>;
};

export default LoginGate;
