// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useEffect, useRef } from 'react';

const isLost = (root: HTMLElement) => {
    const active = document.activeElement as HTMLElement | null;
    return active === null || active === document.body || active.getClientRects().length === 0 || !root.contains(active);
};

/**
 * Memória de foco de uma tela. O roteador mantém as telas anteriores montadas (escondidas):
 * ao Voltar, o foco tinha ficado num elemento escondido e nada respondia ao controle.
 * Quando a tela volta a ser a atual (ou abre) sem foco visível, foca o último item que estava
 * focado nela; se não houver, `fallback()` (ex.: a aba atual da barra).
 */
const useFocusMemory = (rootRef: React.RefObject<HTMLElement | null>, active: boolean, fallback: () => HTMLElement | null) => {
    const lastRef = useRef<HTMLElement | null>(null);
    const fallbackRef = useRef(fallback);
    fallbackRef.current = fallback;

    useEffect(() => {
        const root = rootRef.current;
        if (root === null) return;
        const onFocusIn = (event: FocusEvent) => {
            lastRef.current = event.target as HTMLElement;
        };
        root.addEventListener('focusin', onFocusIn);
        return () => root.removeEventListener('focusin', onFocusIn);
    }, [rootRef]);

    useEffect(() => {
        if (!active) return;
        // depois de a tela aparecer (e dos focos automáticos dela, ex.: "Assistir" no Início)
        let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
                const root = rootRef.current;
                if (root === null || root.getClientRects().length === 0 || !isLost(root)) return;
                const last = lastRef.current;
                const usable = last !== null && last.isConnected && root.contains(last) && last.getClientRects().length > 0;
                const target = usable ? last : fallbackRef.current();
                if (target === null) return;
                target.focus({ preventScroll: true });
                if (usable) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            });
        });
        return () => cancelAnimationFrame(frame);
    }, [active, rootRef]);
};

export default useFocusMemory;
