// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Ajustes > PC Boost: sinal de conexão com o servidor do computador (boost-server/) e o botão
// para vincular um PC — escolhendo da lista achada na rede ou digitando o endereço com o
// controle (redes que bloqueiam a descoberta automática). Na 1ª vez, pede o código do PC.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { TEXT, statusLine, modeLine } from './pcBoostStatus';
import styles from './MyStreamSettings.less';

type FoundPc = { name: string, url: string, online: boolean };

export type BoostStatus = {
    mode: 'auto' | 'linked' | 'manual',
    server: string | null,
    name: string | null,
    linkedName: string | null,
    online: boolean,
    checking: boolean,
    // o PC respondeu, mas falta o código dele / é de uma versão sem pareamento
    needsPairing?: boolean,
    outdated?: boolean,
    pairError?: 'wrong' | 'locked' | 'failed' | null,
    library: number,
    version: string,
    found: FoundPc[],
};

type BoostBridge = {
    boostStatus?: () => string,
    boostLink?: (json: string) => void,
    setBoostServer?: (url: string) => void,
    boostPair?: (code: string) => void,
    boostUnlink?: () => void,
    boostRescan?: () => void,
    boostWatch?: () => void,
};

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', ':'];
const CODE_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const CODE_LENGTH = 6;

export const bridge = (): BoostBridge | null => {
    const value = (window as unknown as { MyStreamTV?: BoostBridge }).MyStreamTV;
    return value && typeof value.boostStatus === 'function' ? value : null;
};

export const readStatus = (target: BoostBridge | null): BoostStatus | null => {
    if (target === null || typeof target.boostStatus !== 'function') return null;
    try {
        return JSON.parse(target.boostStatus()) as BoostStatus;
    } catch (_) {
        return null;
    }
};

const usePcStatus = () => {
    const target = bridge();
    const [status, setStatus] = useState<BoostStatus | null>(() => readStatus(target));
    useEffect(() => {
        if (target === null) return;
        target.boostWatch?.();
        // a ponte é síncrona e barata: 1,5 s basta para o sinal parecer "ao vivo"
        const poll = setInterval(() => setStatus(readStatus(target)), 1500);
        const watch = setInterval(() => target.boostWatch?.(), 60_000);
        return () => {
            clearInterval(poll);
            clearInterval(watch);
        };
    }, [target]);
    const refresh = useCallback(() => setStatus(readStatus(target)), [target]);
    return { target, status, refresh };
};

const PcBoost = () => {
    const { target, status, refresh } = usePcStatus();
    const [open, setOpen] = useState(false);
    const [typing, setTyping] = useState<'address' | 'code' | null>(null);
    const [address, setAddress] = useState('');
    const [code, setCode] = useState('');
    const [pairing, setPairing] = useState(false);
    const panelRef = useRef<HTMLDivElement>(null);
    const linkButtonRef = useRef<HTMLElement>(null);
    const line = statusLine(status);

    // ao abrir o painel / o teclado, o foco vai para o primeiro botão dele
    useEffect(() => {
        if (!open) return;
        // no teclado, começa no "1"; na lista, no primeiro PC
        const selector = typing ? `.${styles['keypad']} [tabindex]` : '[tabindex]';
        const first = panelRef.current?.querySelector<HTMLElement>(selector);
        first?.focus({ preventScroll: false });
    }, [open, typing]);

    // números do próprio controle remoto também digitam
    useEffect(() => {
        if (!typing) return;
        const onKey = (event: KeyboardEvent) => {
            // só dígitos: Backspace/Voltar continuam com a navegação normal do app
            if (!(typing === 'code' ? /^[0-9]$/ : /^[0-9.:]$/).test(event.key)) return;
            // captura antes dos atalhos globais (1–5 trocam de aba, digitar abre a Busca)
            event.preventDefault();
            event.stopPropagation();
            if (typing === 'code') setCode((value) => (value + event.key).slice(0, CODE_LENGTH));
            else setAddress((value) => (value + event.key).slice(0, 21));
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [typing]);

    const close = useCallback(() => {
        setOpen(false);
        setTyping(null);
        setCode('');
        setPairing(false);
        linkButtonRef.current?.focus();
    }, []);
    const onOpen = useCallback(() => {
        target?.boostRescan?.();
        setOpen(true);
        refresh();
    }, [target, refresh]);
    const onTypeCode = useCallback(() => {
        setCode('');
        setPairing(false);
        setTyping('code');
        setOpen(true);
    }, []);
    // com os 6 números, manda sozinho; o resultado chega pelo boostStatus
    useEffect(() => {
        if (typing !== 'code' || code.length !== CODE_LENGTH) return;
        target?.boostPair?.(code);
        refresh(); // a ponte já limpou o erro da tentativa anterior
        setPairing(true);
    }, [typing, code, target, refresh]);
    useEffect(() => {
        if (!pairing || status === null) return;
        if (status.online) {
            close();
        } else if (status.pairError) {
            setPairing(false);
            setCode('');
        }
    }, [pairing, status, close]);
    const onLink = useCallback((pc: FoundPc) => {
        target?.boostLink?.(JSON.stringify({ name: pc.name, url: pc.url }));
        refresh();
        close();
    }, [target, refresh, close]);
    const onConnect = useCallback(() => {
        if (address.trim().length === 0) return;
        target?.setBoostServer?.(address.trim());
        setAddress('');
        refresh();
        close();
    }, [target, address, refresh, close]);
    const onUnlink = useCallback(() => {
        target?.boostUnlink?.();
        refresh();
    }, [target, refresh]);

    return (
        <section className={classNames(styles['row'], styles['pc-boost'])}>
            <div className={styles['pc-boost-head']}>
                <div className={styles['text']}>
                    <h2 className={styles['row-title']}>
                        <span className={classNames(styles['signal'], styles[line.tone])} aria-hidden={'true'} />
                        {TEXT.title}
                    </h2>
                    <p className={styles['hint']} role={'status'}>{line.text}</p>
                    {status !== null && <p className={styles['hint']}>{modeLine(status)}</p>}
                </div>
                {
                    target !== null &&
                    <div className={styles['choices']}>
                        {
                            status !== null && status.needsPairing && !open &&
                            <Button className={classNames(styles['choice'], styles['on'])} onClick={onTypeCode}>{TEXT.pair}</Button>
                        }
                        <Button ref={linkButtonRef} className={styles['choice']} onClick={open ? close : onOpen}>
                            {open ? TEXT.close : status !== null && status.mode !== 'auto' ? TEXT.change : TEXT.link}
                        </Button>
                        {
                            status !== null && status.mode !== 'auto' &&
                            <Button className={styles['choice']} onClick={onUnlink}>{TEXT.unlink}</Button>
                        }
                    </div>
                }
            </div>
            {
                open && status !== null &&
                <div ref={panelRef} className={styles['pc-panel']}>
                    {
                        typing === 'code' ?
                            <div className={styles['address']}>
                                <div className={styles['address-info']}>
                                    <h3 className={styles['panel-title']}>{TEXT.pairTitle}</h3>
                                    <p className={styles['hint']}>{TEXT.pairHint}</p>
                                    <div className={styles['address-field']} aria-live={'polite'}>{code.padEnd(CODE_LENGTH, '–').split('').join(' ')}</div>
                                    <p className={styles['hint']} role={'status'}>
                                        {pairing ? TEXT.pairing : status.pairError ? TEXT.pairErrors[status.pairError] : '\u00A0'}
                                    </p>
                                    <div className={styles['choices']}>
                                        <Button className={styles['choice']} onClick={() => setCode((value) => value.slice(0, -1))}>{TEXT.erase}</Button>
                                    </div>
                                </div>
                                <div className={styles['keypad']}>
                                    {CODE_KEYS.map((key) => (
                                        <Button key={key} className={classNames(styles['key'], { [styles['key-zero']]: key === '0' })} onClick={() => setCode((value) => (value + key).slice(0, CODE_LENGTH))}>{key}</Button>
                                    ))}
                                </div>
                            </div>
                            :
                            typing === 'address' ?
                                <div className={styles['address']}>
                                    <div className={styles['address-info']}>
                                        <h3 className={styles['panel-title']}>{TEXT.addressTitle}</h3>
                                        <p className={styles['hint']}>{TEXT.addressHint}</p>
                                        <div className={styles['address-field']} aria-live={'polite'}>{address.length > 0 ? address : '—'}</div>
                                        <div className={styles['choices']}>
                                            <Button className={styles['choice']} onClick={() => setAddress((value) => value.slice(0, -1))}>{TEXT.erase}</Button>
                                            <Button className={classNames(styles['choice'], styles['on'])} disabled={address.length === 0} onClick={onConnect}>{TEXT.connect}</Button>
                                        </div>
                                    </div>
                                    <div className={styles['keypad']}>
                                        {KEYS.map((key) => (
                                            <Button key={key} className={styles['key']} onClick={() => setAddress((value) => (value + key).slice(0, 21))}>{key}</Button>
                                        ))}
                                    </div>
                                </div>
                                :
                                <div>
                                    <h3 className={styles['panel-title']}>{TEXT.listTitle}</h3>
                                    {
                                        status.found.length === 0 ?
                                            <p className={styles['hint']}>{TEXT.listEmpty}</p>
                                            :
                                            <div className={styles['pc-list']}>
                                                {status.found.map((pc) => {
                                                    const current = pc.name === status.name && status.mode !== 'manual';
                                                    return (
                                                        <Button key={pc.name} className={classNames(styles['pc-item'], { [styles['on']]: current })} onClick={() => onLink(pc)}>
                                                            <span className={classNames(styles['signal'], styles[pc.online ? 'on' : 'off'])} aria-hidden={'true'} />
                                                            <span className={styles['pc-name']}>{pc.name}</span>
                                                            <span className={styles['pc-meta']}>
                                                                {pc.url.replace(/^https?:\/\//, '')} · {current ? TEXT.current : pc.online ? TEXT.online : TEXT.noAnswer}
                                                            </span>
                                                        </Button>
                                                    );
                                                })}
                                            </div>
                                    }
                                    <div className={styles['choices']}>
                                        <Button className={styles['choice']} onClick={() => target?.boostRescan?.()}>{TEXT.rescan}</Button>
                                        <Button className={styles['choice']} onClick={() => setTyping('address')}>{TEXT.typeAddress}</Button>
                                    </div>
                                </div>
                    }
                </div>
            }
        </section>
    );
};

export default PcBoost;
