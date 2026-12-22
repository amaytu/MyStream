// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Ajustes > contas de legenda. A senha e a chave são digitadas numa janela do Android
// (SubtitleAccounts.java) e nunca passam por esta página.

import React, { useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { clearBadges } from 'stremio/services/AudioBadges/audioBadges';
import { SITES, siteLine } from './subtitleAccountsText';
import styles from './MyStreamSettings.less';

type SiteStatus = { state: 'off' | 'checking' | 'on' | 'error', account?: string, error: string, limited: boolean };
type Status = Record<string, SiteStatus | undefined>;

type Bridge = {
    subtitleAccounts?: () => string,
    subtitleAccountLogin?: (site: string) => void,
    subtitleAccountRemove?: (site: string) => void,
};

const getBridge = (): Bridge | null => {
    const value = (window as unknown as { MyStreamTV?: Bridge }).MyStreamTV;
    return value && typeof value.subtitleAccounts === 'function' ? value : null;
};

const readStatus = (target: Bridge | null): Status => {
    try {
        return JSON.parse(target?.subtitleAccounts?.() ?? '{}') as Status;
    } catch (_) {
        return {};
    }
};

const TONE = { on: 'on', checking: 'wait', error: 'off', off: 'none' };

const SubtitleAccounts = () => {
    const target = getBridge();
    const [status, setStatus] = useState<Status>(() => readStatus(target));
    useEffect(() => {
        if (target === null) return;
        const timer = setInterval(() => setStatus(readStatus(target)), 1000);
        return () => clearInterval(timer);
    }, [target]);

    // entrou ou saiu de uma conta: títulos escondidos por falta de legenda são conferidos de novo
    const connected = SITES.filter(({ id }) => status[id]?.state === 'on').map(({ id }) => id).join();
    const connectedRef = useRef(connected);
    useEffect(() => {
        if (connectedRef.current === connected) return;
        connectedRef.current = connected;
        clearBadges();
    }, [connected]);

    if (target === null) return null;
    return (
        <React.Fragment>
            {SITES.map((site) => {
                const current = status[site.id];
                const state = current?.state ?? 'off';
                return (
                    <section key={site.id} className={styles['row']}>
                        <div className={styles['text']}>
                            <h2 className={styles['row-title']}>
                                <span className={classNames(styles['signal'], styles[TONE[state]])} aria-hidden={'true'} />
                                {`Legendas: ${site.title}`}
                            </h2>
                            <p className={styles['hint']} role={'status'}>{siteLine(site, current)}</p>
                        </div>
                        <div className={styles['choices']}>
                            <Button
                                className={styles['choice']}
                                onClick={() => (state === 'on' ? target.subtitleAccountRemove?.(site.id) : target.subtitleAccountLogin?.(site.id))}
                            >
                                {state === 'on' ? site.remove : site.connect}
                            </Button>
                        </div>
                    </section>
                );
            })}
        </React.Fragment>
    );
};

export default SubtitleAccounts;
