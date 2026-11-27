// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { LETTERS, SYMBOLS, applyKey, filterSuggestions } from './keyboardText';
import styles from './TvKeyboard.less';

const useLocalSearch = require('stremio/components/NavBar/HorizontalNavBar/SearchBar/useLocalSearch');

type Props = {
    className?: string,
    query: string | null,
    // chamado depois de uma pausa na digitação (e na hora, ao escolher sugestão)
    onSearch: (text: string) => void,
};

type Mode = 'letters' | 'symbols';

const SEARCH_DELAY = 600;
const MAX_SUGGESTIONS = 3;
const LABELS = {
    placeholder: 'Filme, série ou ator',
    keyboard: 'Teclado',
    suggestions: 'Sugestões',
    space: 'Espaço',
    backspace: 'Apagar',
    clear: 'Limpar',
    toSymbols: '123',
    toLetters: 'ABC',
};

// Teclado da TV que cabe inteiro na tela: grade de 7 colunas com as letras e, num botão,
// a troca para números e símbolos (mesma área, sem rolar).
const TvKeyboard = ({ className, query, onSearch }: Props) => {
    const [text, setText] = useState(query ?? '');
    const [mode, setMode] = useState<Mode>('letters');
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
        return filterSuggestions(history, text, MAX_SUGGESTIONS);
    }, [localSearch.items, text]);

    useEffect(() => {
        firstKeyRef.current?.focus({ preventScroll: true });
        return () => {
            if (timerRef.current !== null) clearTimeout(timerRef.current);
        };
    }, []);

    const keys = mode === 'letters' ? LETTERS : SYMBOLS;

    return (
        // coluna própria: ▲▼ ficam no teclado; ▶ vai para os resultados
        <div className={classNames(className, styles['tv-keyboard'])} data-nav-column={'keyboard'}>
            <div className={styles['typed']} aria-live={'polite'}>
                {text.length > 0 ? text : <span className={styles['placeholder']}>{LABELS.placeholder}</span>}
            </div>
            <div className={styles['keys']} role={'group'} aria-label={LABELS.keyboard}>
                {
                    keys.map((key: string, index: number) => (
                        <Button key={key} ref={index === 0 ? firstKeyRef : undefined} className={styles['key']} onClick={() => press(key)}>
                            {key}
                        </Button>
                    ))
                }
                {/* última linha: troca de teclado, espaço, apagar, limpar */}
                <Button className={classNames(styles['key'], styles['special'], styles['mode-key'])} onClick={() => setMode(mode === 'letters' ? 'symbols' : 'letters')}>
                    {mode === 'letters' ? LABELS.toSymbols : LABELS.toLetters}
                </Button>
                <Button className={classNames(styles['key'], styles['special'], styles['space-key'])} onClick={() => press('space')}>
                    {LABELS.space}
                </Button>
                <Button className={classNames(styles['key'], styles['special'], styles['wide-key'])} onClick={() => press('backspace')}>
                    {LABELS.backspace}
                </Button>
                <Button className={classNames(styles['key'], styles['special'])} onClick={() => press('clear')}>
                    {LABELS.clear}
                </Button>
            </div>
            <div className={styles['suggestions']} role={'group'} aria-label={LABELS.suggestions}>
                {
                    suggestions.map((suggestion: string) => (
                        <Button key={suggestion} className={styles['suggestion']} onClick={() => pick(suggestion)}>
                            {suggestion}
                        </Button>
                    ))
                }
            </div>
        </div>
    );
};

export default TvKeyboard;
