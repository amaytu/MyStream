// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useEffect, useMemo, useRef, useState } from 'react';
import getMetaDetailsHref from 'stremio/common/getMetaDetailsHref';
import type { HeroItem } from './FocusHero';

// Tempo parado no item antes de trocar o hero. Com a tecla segurada o foco anda rápido
// e o hero só atualiza quando o usuário para (docs/DESIGN-TV.md, regra 5).
const SETTLE_MS = 250;

const normalizeHref = (href: string) => href.replace(/^#/, '');

/**
 * Acompanha qual cartão das fileiras está em foco e devolve o item correspondente.
 * Os cartões são links para os detalhes; o href identifica o item.
 */
const useFocusedItem = (containerRef: React.RefObject<HTMLElement | null>, items: HeroItem[]): HeroItem | null => {
    const byHref = useMemo(() => {
        const map = new Map<string, HeroItem>();
        for (const item of items) {
            for (const href of [getMetaDetailsHref(item.deepLinks), getMetaDetailsHref(item.deepLinks, true)]) {
                if (typeof href === 'string' && !map.has(normalizeHref(href))) map.set(normalizeHref(href), item);
            }
        }
        return map;
    }, [items]);
    const byHrefRef = useRef(byHref);
    byHrefRef.current = byHref;
    const [focused, setFocused] = useState<HeroItem | null>(null);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        let timer: ReturnType<typeof setTimeout> | null = null;

        const onFocusIn = (event: FocusEvent) => {
            const link = (event.target as HTMLElement | null)?.closest?.('a[href]');
            const href = link?.getAttribute('href');
            const item = typeof href === 'string' ? byHrefRef.current.get(normalizeHref(href)) : undefined;
            if (!item) return; // botão do próprio hero ou algo fora das fileiras: mantém o atual
            if (timer !== null) clearTimeout(timer);
            timer = setTimeout(() => {
                timer = null;
                setFocused(item);
            }, SETTLE_MS);
        };

        container.addEventListener('focusin', onFocusIn);
        return () => {
            container.removeEventListener('focusin', onFocusIn);
            if (timer !== null) clearTimeout(timer);
        };
    }, [containerRef]);

    return focused;
};

export default useFocusedItem;
