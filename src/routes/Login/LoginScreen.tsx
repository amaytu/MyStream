// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Tela de login da abertura: QR code + código para entrar com o Google pelo celular, com uma
// parede de pôsteres passando no fundo e duas colunas nítidas passando ao lado.
//
// Desempenho (docs/DESIGN-TV.md): as colunas são trilhos que só animam `transform` (camada da
// GPU, sem relayout); o escurecimento é um gradiente estático; sem blur. Com
// prefers-reduced-motion, tudo fica parado. É a única tela com animação contínua — o usuário só
// fica nela enquanto entra.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { qrPath, remaining } from 'stremio/routes/MyStreamSettings/googleAccountText';
import { cachedPosters, loadPosters, columns } from './posters';
import styles from './LoginScreen.less';

type Poster = { id: string, name: string, poster: string };

export type LoginStatus = {
    state: 'signedOut' | 'pending' | 'signedIn' | 'error' | 'unconfigured',
    name?: string,
    email?: string,
    userCode?: string,
    verificationUrl?: string,
    expiresAt?: number,
    qr?: string[],
    error?: string,
    errorCode?: string,
};

type Props = {
    status: LoginStatus | null,
    // entrou: "Bem-vindo, fulano" enquanto o histórico chega
    welcome: string | null,
    onRetry: () => void,
    // usar sem conta (dá para entrar depois, nos Ajustes)
    onSkip: () => void,
};

const TEXT = {
    mark: 'MS',
    brand: 'MyStream',
    bringing: 'Trazendo seu histórico…',
    headline: 'Seus filmes e séries.',
    headlineAccent: 'Em qualquer TV.',
    lead: 'Entre com sua conta Google para guardar o que você assiste e continuar de onde parou, em qualquer TV.',
    scan: 'Aponte a câmera do celular',
    or: (url: string) => `ou acesse ${url.replace(/^https?:\/\/(www\.)?/, '')}`,
    code: 'e digite o código',
    allow: 'Escolha sua conta e toque em Permitir.',
    waiting: 'Aguardando o celular',
    expires: (left: string) => `código válido por ${left}`,
    generating: 'Gerando seu código…',
    retry: 'Gerar outro código',
    skip: 'Agora não',
    privacy: 'Seu histórico fica no seu Google Drive, numa pasta que só o MyStream vê.',
};

const WALL_COLUMNS = 10;
const WALL_ROWS = 7;
const SIDE_ROWS = 6;
// cores das capas enquanto não há pôsteres (sem internet e sem cache)
const TONES = ['#2A1F5C', '#3B1F4A', '#1F3A5C', '#4A2A1F', '#1F4A3B', '#4A1F33', '#2F2F45'];

const Tile = ({ poster, index, className }: { poster: Poster | undefined, index: number, className: string }) => (
    poster ?
        <img className={className} src={poster.poster} alt={''} loading={'lazy'} decoding={'async'} draggable={false} />
        :
        <div className={className} style={{ backgroundColor: TONES[index % TONES.length] }} />
);

/** Coluna que rola sem fim: a lista aparece duas vezes e o trilho anda metade da altura. */
const Column = ({ items, className, tileClassName, duration, reverse, offset }: {
    items: (Poster | undefined)[],
    className: string,
    tileClassName: string,
    duration: number,
    reverse: boolean,
    offset: number,
}) => (
    <div className={className}>
        <div
            className={classNames(styles['track'], { [styles['reverse']]: reverse })}
            style={{ animationDuration: `${duration}s`, animationDelay: `-${offset}s` }}
        >
            {[...items, ...items].map((poster, index) => (
                <Tile key={index} poster={poster} index={index + offset} className={tileClassName} />
            ))}
        </div>
    </div>
);

const QrCode = ({ rows }: { rows: string[] }) => {
    const path = useMemo(() => qrPath(rows), [rows]);
    if (rows.length === 0) return <div className={classNames(styles['qr'], styles['qr-empty'])} />;
    return (
        <svg className={styles['qr']} viewBox={`0 0 ${rows.length} ${rows.length}`} shapeRendering={'crispEdges'} role={'img'} aria-label={'QR code para entrar com Google'}>
            <rect width={rows.length} height={rows.length} fill={'#FFFFFF'} />
            <path d={path} fill={'#0C0D10'} />
        </svg>
    );
};

const usePosters = () => {
    const [posters, setPosters] = useState<Poster[]>(() => cachedPosters());
    useEffect(() => {
        let cancelled = false;
        loadPosters().then((items: Poster[]) => {
            if (!cancelled && items.length > 0) setPosters(items);
        });
        return () => {
            cancelled = true;
        };
    }, []);
    return posters;
};

const LoginScreen = ({ status, welcome, onRetry, onSkip }: Props) => {
    const posters = usePosters();
    const wall = useMemo(() => columns(posters, WALL_COLUMNS, WALL_ROWS), [posters]);
    const side = useMemo(() => columns(posters.slice().reverse(), 2, SIDE_ROWS), [posters]);
    const [now, setNow] = useState(Date.now());
    const retryRef = useRef<HTMLElement>(null);

    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);

    const pending = status?.state === 'pending' && typeof status.userCode === 'string';
    // recusado no celular: só tenta de novo quando o usuário pedir (os outros erros se resolvem sozinhos)
    const needsRetry = status?.state === 'error' && status.errorCode === 'denied';

    useEffect(() => {
        if (needsRetry) retryRef.current?.focus();
    }, [needsRetry]);

    const empty: undefined[] = Array.from({ length: WALL_ROWS });

    return (
        <div className={styles['login']}>
            <div className={styles['wall']} aria-hidden={'true'}>
                {Array.from({ length: WALL_COLUMNS }, (_, index) => (
                    <Column
                        key={index}
                        items={wall[index] ?? empty}
                        className={styles['wall-column']}
                        tileClassName={styles['wall-tile']}
                        duration={70 + (index % 3) * 18}
                        reverse={index % 2 === 1}
                        offset={index * 9}
                    />
                ))}
            </div>
            <div className={styles['shade']} aria-hidden={'true'} />

            <div className={styles['showcase']} aria-hidden={'true'}>
                {[0, 1].map((index) => (
                    <Column
                        key={index}
                        items={side[index] ?? empty}
                        className={styles['showcase-column']}
                        tileClassName={styles['showcase-tile']}
                        duration={index === 0 ? 48 : 60}
                        reverse={index === 1}
                        offset={index * 13}
                    />
                ))}
            </div>

            <main className={styles['panel']}>
                <div className={styles['brand']}>
                    <span className={styles['mark']}>{TEXT.mark}</span>
                    <span className={styles['brand-name']}>{TEXT.brand}</span>
                </div>
                <h1 className={styles['headline']}>
                    {TEXT.headline}
                    <span className={styles['accent']}>{TEXT.headlineAccent}</span>
                </h1>
                <p className={styles['lead']}>{TEXT.lead}</p>

                <section className={styles['card']} aria-live={'polite'}>
                    {
                        welcome !== null ?
                            <div className={styles['welcome']}>
                                <span className={classNames(styles['dot'], styles['ok'])} />
                                <div>
                                    <p className={styles['welcome-title']}>{welcome}</p>
                                    <p className={styles['muted']}>{TEXT.bringing}</p>
                                </div>
                            </div>
                            :
                            <>
                                <QrCode rows={pending ? status.qr ?? [] : []} />
                                <div className={styles['steps']}>
                                    <p className={styles['step']}>
                                        <span className={styles['num']}>1</span>
                                        <span>
                                            <strong>{TEXT.scan}</strong>
                                            <span className={styles['muted']}>{TEXT.or(status?.verificationUrl ?? 'https://www.google.com/device')}</span>
                                        </span>
                                    </p>
                                    <p className={styles['step']}>
                                        <span className={styles['num']}>2</span>
                                        <span>
                                            <strong>{TEXT.code}</strong>
                                            <span className={styles['code']}>{pending ? status.userCode : '····-····'}</span>
                                        </span>
                                    </p>
                                    <p className={styles['step']}>
                                        <span className={styles['num']}>3</span>
                                        <strong>{TEXT.allow}</strong>
                                    </p>
                                    <p className={styles['status']}>
                                        <span className={classNames(styles['dot'], { [styles['live']]: pending, [styles['bad']]: status?.state === 'error' })} />
                                        {
                                            status?.state === 'error' ?
                                                status.error :
                                                pending ?
                                                    `${TEXT.waiting} · ${TEXT.expires(remaining(status.expiresAt ?? now, now))}` :
                                                    TEXT.generating
                                        }
                                    </p>
                                    {
                                        needsRetry &&
                                        <Button ref={retryRef} className={styles['retry']} onClick={onRetry}>{TEXT.retry}</Button>
                                    }
                                </div>
                            </>
                    }
                </section>
                <div className={styles['footer']}>
                    {welcome === null && <Button className={styles['skip']} onClick={onSkip}>{TEXT.skip}</Button>}
                    <p className={styles['privacy']}>{TEXT.privacy}</p>
                </div>
            </main>
        </div>
    );
};

export default LoginScreen;
