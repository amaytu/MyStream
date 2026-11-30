// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Aviso de versão nova do app da TV (GitHub Releases): "Atualizar agora" baixa e abre o instalador
// do Android; "Depois" esconde por 1 dia. Mostra o progresso do download no próprio aviso.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Button from 'stremio/components/Button';
import { bridge, readStatus, readDismissed, shouldPrompt, dismiss, describe } from 'stremio/services/AppUpdate';
import styles from './TvUpdatePrompt.less';

type UpdateStatus = {
    state: string,
    current: string,
    latest: string | null,
    notes: string,
    progress: number,
    error?: string,
};

const TEXT = {
    title: (version: string) => `Nova versão do MyStream: ${version}`,
    update: 'Atualizar agora',
    later: 'Depois',
    retry: 'Tentar de novo',
};

const TvUpdatePrompt = () => {
    const target = bridge();
    const [status, setStatus] = useState<UpdateStatus | null>(() => readStatus());
    const [hidden, setHidden] = useState(false);
    const primaryRef = useRef<HTMLElement>(null);
    const busy = status?.state === 'downloading' || status?.state === 'checking';
    const visible = !hidden && shouldPrompt(status, readDismissed(window.localStorage));

    useEffect(() => {
        if (target === null) return;
        const refresh = () => setStatus(readStatus());
        const timer = setInterval(refresh, busy ? 500 : 30000);
        window.addEventListener('mystream-update', refresh);
        return () => {
            clearInterval(timer);
            window.removeEventListener('mystream-update', refresh);
        };
    }, [target, busy]);

    useEffect(() => {
        if (visible) primaryRef.current?.focus();
    }, [visible]);

    const onUpdate = useCallback(() => {
        target?.updateInstall?.();
        setTimeout(() => setStatus(readStatus()), 300);
    }, [target]);
    const onLater = useCallback(() => {
        if (status?.latest) dismiss(status.latest);
        setHidden(true);
    }, [status]);

    if (!visible || status === null || status.latest === null) return null;

    return (
        <div className={styles['backdrop']}>
            <div className={styles['prompt']} role={'dialog'} aria-label={TEXT.title(status.latest)}>
                <h2 className={styles['title']}>{TEXT.title(status.latest)}</h2>
                {status.notes ? <p className={styles['notes']}>{status.notes}</p> : null}
                <p className={styles['state']}>{describe(status)}</p>
                {
                    status.state === 'downloading' ?
                        <div className={styles['bar']}><div className={styles['fill']} style={{ transform: `scaleX(${status.progress / 100})` }} /></div>
                        :
                        null
                }
                <div className={styles['actions']}>
                    <Button ref={primaryRef} className={styles['primary']} disabled={busy} onClick={onUpdate}>
                        {status.state === 'error' ? TEXT.retry : TEXT.update}
                    </Button>
                    <Button className={styles['secondary']} onClick={onLater}>{TEXT.later}</Button>
                </div>
            </div>
        </div>
    );
};

export default TvUpdatePrompt;
