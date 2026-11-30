// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Fileira "Top 10" no topo de Filmes, Séries, Animes e de cada Tema: os 10 títulos do catálogo
// com mais gente semeando agora (src/services/TopTen). Números grandes ao lado da capa.

import React, { useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { useProfile } from 'stremio/common';
import getMetaDetailsHref from 'stremio/common/getMetaDetailsHref';
import { computeTopTen, cachedTopTen } from 'stremio/services/TopTen';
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
    loading: 'Calculando quem está mais em alta agora…',
};

const PLACEHOLDERS = Array.from({ length: 10 }, (_, index) => index);

const TopTen = ({ items, transportUrl, type, catalogId, genre }: Props) => {
    const profile = useProfile();
    const key = `${decodeURIComponent(transportUrl)}|${type}|${catalogId}|${genre ?? ''}`;
    const [ids, setIds] = useState<string[] | null>(() => cachedTopTen(key));
    const supported = supportsTopTen(transportUrl, type, catalogId);
    const metaBase = decodeURIComponent(transportUrl).replace(/\/manifest\.json$/, '');
    // os candidatos só mudam quando o catálogo muda (paginação não refaz a conta)
    const candidates = useMemo(() => items.slice(0, 30), [key, items.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!supported || candidates.length === 0) return;
        let cancelled = false;
        setIds(cachedTopTen(key));
        computeTopTen({ key, items: candidates, addons: profile.addons, metaBase })
            .then((result: string[]) => {
                if (!cancelled) setIds(result);
            });
        return () => {
            cancelled = true;
        };
    }, [key, supported, candidates, metaBase]); // eslint-disable-line react-hooks/exhaustive-deps

    const top = useMemo(() => (ids ?? [])
        .map((id) => items.find((item) => item.id === id))
        .filter((item): item is Item => item !== undefined), [ids, items]);

    if (!supported) return null;
    // calculado e sem seeds suficientes (ou sem add-ons de torrent): a fileira não aparece
    if (ids !== null && top.length === 0) return null;

    const title = topTenTitle({ type, catalogId, genre });

    return (
        <section className={styles['top-ten']} aria-label={title}>
            <h2 className={styles['heading']}>
                <span className={styles['badge']}>{TEXT.badge}</span>
                {title}
                {ids === null ? <span className={styles['loading']}>{TEXT.loading}</span> : null}
            </h2>
            {
                ids === null ?
                    <div className={styles['row']} aria-busy={'true'}>
                        {PLACEHOLDERS.map((index) => (
                            <div key={index} className={classNames(styles['card'], styles['placeholder'])}>
                                <span className={styles['rank']}>{index + 1}</span>
                                <div className={styles['poster']} />
                            </div>
                        ))}
                    </div>
                    :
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
            }
        </section>
    );
};

export default TopTen;
