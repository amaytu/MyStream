// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Ajustes > Conta Google: entrar pelo celular com QR code (sem digitar senha na TV), ver a conta
// conectada, sincronizar agora e sair. O login e o Drive ficam no lado nativo (GoogleAccount.java).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { syncNow } from 'stremio/services/GoogleSync';
import { TEXT, remaining, qrPath, accountLine } from './googleAccountText';
import styles from './MyStreamSettings.less';

type GoogleStatus = {
    state: 'signedOut' | 'pending' | 'signedIn' | 'error' | 'unconfigured',
    email: string,
    name: string,
    picture: string,
    lastSyncAt: number,
    userCode?: string,
    verificationUrl?: string,
    expiresAt?: number,
    qr?: string[],
    error?: string,
};

type GoogleBridge = {
    googleStatus?: () => string,
    googleLogin?: () => void,
    googleCancel?: () => void,
    googleLogout?: () => void,
};

const getBridge = (): GoogleBridge | null => {
    const value = (window as unknown as { MyStreamTV?: GoogleBridge }).MyStreamTV;
    return value && typeof value.googleStatus === 'function' ? value : null;
};

const readStatus = (target: GoogleBridge | null): GoogleStatus | null => {
    if (target === null || typeof target.googleStatus !== 'function') return null;
    try {
        return JSON.parse(target.googleStatus()) as GoogleStatus;
    } catch (_) {
        return null;
    }
};

const QrCode = ({ rows }: { rows: string[] }) => {
    const size = rows.length;
    const path = useMemo(() => qrPath(rows), [rows]);
    if (size === 0) return null;
    return (
        <svg className={styles['qr']} viewBox={`0 0 ${size} ${size}`} shapeRendering={'crispEdges'} role={'img'} aria-label={'QR code para entrar com Google'}>
            <rect width={size} height={size} fill={'#FFFFFF'} />
            <path d={path} fill={'#000000'} />
        </svg>
    );
};

const GoogleAccount = () => {
    const target = getBridge();
    const [status, setStatus] = useState<GoogleStatus | null>(() => readStatus(target));
    const [message, setMessage] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [now, setNow] = useState(Date.now());
    const panelRef = useRef<HTMLDivElement>(null);
    const mainButtonRef = useRef<HTMLElement>(null);
    const pending = status?.state === 'pending';

    // pendente: 1 s (contador e "entrou!" na hora); senão, 5 s
    useEffect(() => {
        if (target === null) return;
        const timer = setInterval(() => {
            setStatus(readStatus(target));
            setNow(Date.now());
        }, pending ? 1000 : 5000);
        return () => clearInterval(timer);
    }, [target, pending]);

    // o QR aparece: foco no "Cancelar" (Voltar do controle continua funcionando)
    useEffect(() => {
        if (pending) panelRef.current?.querySelector<HTMLElement>('[tabindex]')?.focus();
    }, [pending, status?.userCode]);

    const refresh = useCallback(() => setStatus(readStatus(target)), [target]);
    const onSignIn = useCallback(() => {
        setMessage(null);
        // a tela de login cuida do resto (código, juntar o histórico, recarregar)
        window.dispatchEvent(new Event('mystream-login'));
    }, []);
    const onCancel = useCallback(() => {
        target?.googleCancel?.();
        refresh();
        mainButtonRef.current?.focus();
    }, [target, refresh]);
    const onSignOut = useCallback(() => {
        target?.googleLogout?.();
        setMessage(null);
        refresh();
    }, [target, refresh]);
    const onSync = useCallback(() => {
        setBusy(true);
        setMessage(TEXT.syncing);
        syncNow()
            .then(({ pulled }: { pulled: number }) => setMessage(TEXT.synced(pulled)))
            .catch(() => setMessage(TEXT.syncFailed))
            .finally(() => {
                setBusy(false);
                refresh();
            });
    }, [refresh]);

    const signedIn = status?.state === 'signedIn';
    const canSignIn = status !== null && (status.state === 'signedOut' || status.state === 'error');

    return (
        <section className={classNames(styles['row'], styles['pc-boost'])}>
            <div className={styles['pc-boost-head']}>
                <div className={classNames(styles['text'], styles['account'])}>
                    {
                        signedIn && status.picture ?
                            <img className={styles['avatar']} src={status.picture} alt={''} referrerPolicy={'no-referrer'} />
                            :
                            null
                    }
                    <div className={styles['account-text']}>
                        <h2 className={styles['row-title']}>
                            <span className={classNames(styles['signal'], styles[signedIn ? 'on' : pending ? 'wait' : 'none'])} aria-hidden={'true'} />
                            {signedIn ? TEXT.signedIn(status.name, status.email) : TEXT.title}
                        </h2>
                        <p className={styles['hint']} role={'status'}>{message ?? accountLine(status, now)}</p>
                    </div>
                </div>
                <div className={styles['choices']}>
                    {
                        canSignIn &&
                        <Button ref={mainButtonRef} className={classNames(styles['choice'], styles['on'])} onClick={onSignIn}>
                            {status.state === 'error' ? TEXT.retry : TEXT.signIn}
                        </Button>
                    }
                    {
                        signedIn &&
                        <Button ref={mainButtonRef} className={styles['choice']} disabled={busy} onClick={onSync}>{TEXT.syncNow}</Button>
                    }
                    {
                        signedIn &&
                        <Button className={styles['choice']} onClick={onSignOut}>{TEXT.signOut}</Button>
                    }
                </div>
            </div>
            {
                pending && status !== null &&
                <div ref={panelRef} className={classNames(styles['pc-panel'], styles['login'])}>
                    <QrCode rows={status.qr ?? []} />
                    <ol className={styles['steps']}>
                        <li>
                            <strong>{TEXT.stepScan}</strong>
                            <span className={styles['hint']}>{TEXT.stepOr(status.verificationUrl ?? 'https://www.google.com/device')}</span>
                        </li>
                        <li>
                            <strong>{TEXT.stepCode}</strong>
                            <span className={styles['user-code']}>{status.userCode ?? '…'}</span>
                        </li>
                        <li>
                            <strong>{TEXT.stepAllow}</strong>
                            {status.expiresAt ? <span className={styles['hint']}>{TEXT.expiresIn(remaining(status.expiresAt, now))}</span> : null}
                        </li>
                        <li className={styles['steps-actions']}>
                            <Button className={styles['choice']} onClick={onCancel}>{TEXT.cancel}</Button>
                        </li>
                    </ol>
                </div>
            }
        </section>
    );
};

export default GoogleAccount;
