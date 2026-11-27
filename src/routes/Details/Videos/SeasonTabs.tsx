// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { useEffect, useRef } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import styles from './SeasonTabs.less';

type Props = {
    className?: string,
    options: { value: string, label: string }[],
    value: string | null,
    onSelect: (value: string) => void,
};

// Temporadas como abas lado a lado (◀▶ anda, OK escolhe), no lugar do menu suspenso do Stremio.
const SeasonTabs = ({ className, options, value, onSelect }: Props) => {
    const listRef = useRef<HTMLDivElement>(null);

    // a aba escolhida sempre visível (muitas temporadas rolam para o lado)
    useEffect(() => {
        const selected = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
        selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [value]);

    return (
        <div ref={listRef} className={classNames(className, styles['season-tabs'])} role={'tablist'}>
            {options.map((option) => (
                <Button
                    key={option.value}
                    className={classNames(styles['tab'], { [styles['selected']]: option.value === value })}
                    role={'tab'}
                    aria-selected={option.value === value}
                    onClick={() => onSelect(option.value)}
                >
                    {option.label}
                </Button>
            ))}
        </div>
    );
};

export default SeasonTabs;
