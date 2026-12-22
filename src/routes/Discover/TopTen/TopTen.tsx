// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Fileira "Top 10" no topo de Filmes, Séries, Animes e de cada Tema: os 10 títulos do catálogo
// com mais gente semeando agora (src/services/TopTen). Números grandes ao lado da capa.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Button from 'stremio/components/Button';
import { useProfile } from 'stremio/common';
import getMetaDetailsHref from 'stremio/common/getMetaDetailsHref';
import { computeTopTen, cachedTopTen } from 'stremio/services/TopTen';
import useWatchable from 'stremio/services/Watchable';
import { supportsTopTen } from 'stremio/services/TopTen/score';
import { topTenTitle } from './title';
import styles from './TopTen.less';

type Item = {
    id: string,
    type: string,
    name: string,
    poster: string | null,
    deepLinks: Parameters<typeof getMetaDetailsHref>[0],
};

type Props = {
    items: Item[],
    transportUrl: string,
    type: string,
    catalogId: string,
    genre: string | null,
};

const TEXT = {
    badge: 'TOP 10',
};

const TopTen = ({ items, transportUrl, type, catalogId, genre }: Props) => {
    const profile = useProfile();
    const key = `${decodeURIComponent(transportUrl)}|${type}|${catalogId}|${genre ?? ''}`;
    const [ids, setIds] = useState<string[] | null>(() => cachedTopTen(key));
    const supported = supportsTopTen(transportUrl, type, catalogId);
    const metaBase = decodeURIComponent(transportUrl).replace(/\/manifest\.json$/, '');
    // os candidatos só mudam quando o catálogo muda (paginação não refaz a conta)
    const candidates = useMemo(() => items.slice(0, 30), [key, items.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

    // Só mostra o que já estava calculado ao abrir a tela. Sem cache, calcula em segundo plano e
    // guarda para a PRÓXIMA visita: a fileira nunca aparece no meio da navegação.
    useEffect(() => {
        setIds(cachedTopTen(key));
        if (!supported || candidates.length === 0 || cachedTopTen(key) !== null) return;
        computeTopTen({ key, items: candidates, addons: profile.addons, metaBase });
    }, [key, supported, candidates, metaBase]); // eslint-disable-line react-hooks/exhaustive-deps

    const ranked = useMemo(() => (ids ?? [])
        .map((id) => items.find((item) => item.id === id))
        .filter((item): item is Item => item !== undefined), [ids, items]);

    // Só o que dá para assistir em português. Falta conferir algum? A fileira fica para a próxima
    // visita ao catálogo, pelo mesmo motivo: não pode surgir no meio da navegação.
    const { items: top, pending } = useWatchable(ranked);
    const skippedRef = useRef<string | null>(null);
    if (pending) skippedRef.current = key;

    // só aparece pronta: enquanto calcula (1ª visita) ou sem seeds suficientes, não ocupa espaço
    if (!supported || ids === null || top.length === 0 || skippedRef.current === key) return null;

    const title = topTenTitle({ type, catalogId, genre });

    return (
        <section className={styles['top-ten']} aria-label={title}>
            <h2 className={styles['heading']}>
                <span className={styles['badge']}>{TEXT.badge}</span>
                {title}
            </h2>
            <div className={styles['row']}>
                {top.map((item, index) => (
                    <Button key={item.id} className={styles['card']} href={getMetaDetailsHref(item.deepLinks) ?? undefined} title={item.name}>
                        <span className={styles['rank']}>{index + 1}</span>
                        {
                            item.poster ?
                                <img className={styles['poster']} src={item.poster} alt={item.name} loading={'lazy'} decoding={'async'} />
                                :
                                <div className={styles['poster']}>{item.name}</div>
                        }
                    </Button>
                ))}
            </div>
        </section>
    );
};

export default TopTen;
