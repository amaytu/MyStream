// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { useEffect, useMemo, useRef } from 'react';
import Button from 'stremio/components/Button';
import MainNavBars from 'stremio/components/MainNavBars';
import { themes } from 'stremio/common/catalogLinks';
import styles from './Themes.less';

const TITLE = 'Temas';

// Temas: uma lista simples (Lançamentos, Ação, Comédia, Terror…). Cada item abre o catálogo filtrado.
const Themes = () => {
    const items = useMemo(() => themes(), []);
    const firstRef = useRef<HTMLElement>(null);

    useEffect(() => {
        firstRef.current?.focus({ preventScroll: true });
    }, []);

    return (
        <MainNavBars className={styles['themes-container']} route={'themes'}>
            <div className={styles['themes-content']}>
                <h1 className={styles['title']}>{TITLE}</h1>
                <div className={styles['grid']}>
                    {
                        items.map(({ id, label, href }: { id: string, label: string, href: string }, index: number) => (
                            <Button key={id} ref={index === 0 ? firstRef : undefined} className={styles['theme']} href={`#${href}`}>
                                {label}
                            </Button>
                        ))
                    }
                </div>
            </div>
        </MainNavBars>
    );
};

export default Themes;
