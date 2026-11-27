// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { KEYS, applyKey, filterSuggestions } from './keyboardText';
import styles from './TvKeyboard.less';

const useLocalSearch = require('stremio/components/NavBar/HorizontalNavBar/SearchBar/useLocalSearch');

type Props = {
    className?: string,
    query: string | null,
    // chamado depois de uma pausa na digitação (e na hora, ao escolher sugestão)
    onSearch: (text: string) => void,
};

const SEARCH_DELAY = 600;
const SPECIAL_KEYS = [
    { key: 'space', label: 'Espaço' },
    { key: 'backspace', label: 'Apagar' },
    { key: 'clear', label: 'Limpar' },
];
const LABELS = {
    eyebrow: 'Buscar',
    placeholder: 'Filme, série ou ator',
    keyboard: 'Teclado',
    suggestions: 'Sugestões',
};

// Teclado A–Z/0–9 em grade 6×6 para buscar só com o controle (docs/DESIGN-TV.md).
const TvKeyboard = ({ className, query, onSearch }: Props) => {
    const [text, setText] = useState(query ?? '');
    const localSearch = useLocalSearch();
    const firstKeyRef = useRef<HTMLElement>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const schedule = useCallback((next: string) => {
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
            timerRef.current = null;
            onSearch(next.trim());
        }, SEARCH_DELAY);
    }, [onSearch]);

    const press = useCallback((key: string) => {
        setText((current) => {
            const next = applyKey(current, key);
            if (next !== current) schedule(next);
            return next;
        });
    }, [schedule]);

    const pick = useCallback((suggestion: string) => {
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        setText(suggestion);
        onSearch(suggestion);
    }, [onSearch]);

    // o histórico de buscas vira sugestão de autocompletar
    const { search: updateLocalSearch } = localSearch;
    useEffect(() => {
        updateLocalSearch(text);
    }, [text, updateLocalSearch]);
    const suggestions = useMemo(() => {
        const history = Array.isArray(localSearch.items) ? localSearch.items.map((item: LocalSearchItem) => item.query) : [];
        return filterSuggestions(history, text);
    }, [localSearch.items, text]);

    useEffect(() => {
        firstKeyRef.current?.focus();
        return () => {
            if (timerRef.current !== null) clearTimeout(timerRef.current);
        };
    }, []);

    return (
        <div className={classNames(className, styles['tv-keyboard'])}>
            <div className={styles['eyebrow']}>{LABELS.eyebrow}</div>
            <div className={styles['typed']} aria-live={'polite'}>
                {text.length > 0 ? text : <span className={styles['placeholder']}>{LABELS.placeholder}</span>}
            </div>
            <div className={styles['keys']} role={'group'} aria-label={LABELS.keyboard}>
                {
                    KEYS.map((key: string, index: number) => (
                        <Button key={key} ref={index === 0 ? firstKeyRef : undefined} className={styles['key']} onClick={() => press(key)}>
                            {key}
                        </Button>
                    ))
                }
            </div>
            <div className={styles['special-keys']}>
                {
                    SPECIAL_KEYS.map(({ key, label }) => (
                        <Button key={key} className={classNames(styles['key'], styles['special'])} onClick={() => press(key)}>
                            {label}
                        </Button>
                    ))
                }
            </div>
            {
                suggestions.length > 0 ?
                    <div className={styles['suggestions']} role={'group'} aria-label={LABELS.suggestions}>
                        {
                            suggestions.map((suggestion: string) => (
                                <Button key={suggestion} className={styles['suggestion']} onClick={() => pick(suggestion)}>
                                    {suggestion}
                                </Button>
                            ))
                        }
                    </div>
                    :
                    null
            }
        </div>
    );
};

export default TvKeyboard;
