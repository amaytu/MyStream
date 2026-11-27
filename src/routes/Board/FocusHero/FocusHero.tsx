// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import getMetaDetailsHref from 'stremio/common/getMetaDetailsHref';
import styles from './FocusHero.less';

export type HeroItem = {
    id: string,
    type: string,
    name: string,
    description?: string | null,
    background?: string | null,
    poster?: string | null,
    releaseInfo?: string | null,
    runtime?: string | null,
    deepLinks?: { metaDetailsVideos?: string | null, metaDetailsStreams?: string | null } | null,
};

type Props = {
    className?: string,
    item: HeroItem | null,
    // "EM DESTAQUE" quando é o item inicial; some quando o hero segue o foco
    featured: boolean,
};

const TYPE_LABELS: Record<string, string> = { movie: 'Filme', series: 'Série' };
const LABELS = { featured: 'Em destaque', watch: 'Assistir' };

// Hero da direção Cinema: mostra o título em foco (docs/DESIGN-TV.md).
// Sem carrossel automático; a troca é um fade de opacidade quando o foco para.
const FocusHero = ({ className, item, featured }: Props) => {
    if (item === null) {
        return <div className={classNames(className, styles['focus-hero'], styles['empty'])} />;
    }

    const href = getMetaDetailsHref(item.deepLinks);
    const facts = [item.releaseInfo, TYPE_LABELS[item.type] ?? null, item.runtime]
        .filter((fact): fact is string => typeof fact === 'string' && fact.length > 0);
    const art = item.background || item.poster;

    return (
        <div className={classNames(className, styles['focus-hero'])}>
            {/* key: cada item entra com fade; só opacity anima */}
            <div key={item.id} className={styles['frame']}>
                {
                    typeof art === 'string' && art.length > 0 ?
                        <img className={styles['backdrop']} src={art} alt={''} decoding={'async'} />
                        :
                        null
                }
                <div className={styles['scrim']} />
                <div className={styles['info']}>
                    {featured ? <div className={styles['eyebrow']}>{LABELS.featured}</div> : null}
                    <h1 className={styles['title']}>{item.name}</h1>
                    {facts.length > 0 ? <div className={styles['facts']}>{facts.join(' · ')}</div> : null}
                    {
                        typeof item.description === 'string' && item.description.length > 0 ?
                            <p className={styles['description']}>{item.description}</p>
                            :
                            null
                    }
                    {
                        href !== null ?
                            <div className={styles['actions']}>
                                <Button className={classNames(styles['button'], styles['primary'])} href={href} title={LABELS.watch}>
                                    <Icon className={styles['icon']} name={'play'} />
                                    <span>{LABELS.watch}</span>
                                </Button>
                            </div>
                            :
                            null
                    }
                </div>
            </div>
        </div>
    );
};

export default FocusHero;
