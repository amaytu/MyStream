// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useEffect } from 'react';
import { pickClosest } from './rowNavigation';
import findCurrentTab from './currentTab';

// Fileiras do Início/Busca (MetaRow marca cada uma com data-board-row) e o topo da tela (hero).
const ROW = '[data-board-row]';
const TOP = '[data-row-nav-top]';
const FOCUSABLE = '[tabindex]:not([tabindex="-1"]), a[href]:not([tabindex="-1"]), button:not([tabindex="-1"])';

const focusables = (scope: Element): HTMLElement[] => Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE));

// A fileira inteira (título + capas) encosta logo abaixo da barra superior; o container do
// Início tem scroll-padding-top com a altura da barra, então nada fica cortado embaixo dela.
const moveTo = (target: HTMLElement) => {
    target.focus({ preventScroll: true });
    const row = target.closest(ROW);
    (row ?? target).scrollIntoView({ block: 'start', inline: 'nearest' });
};

/**
 * ▲/▼ pulam direto para o cartão da fileira de cima/baixo mais alinhado com o atual.
 * Sem isso, o polyfill de navegação espacial rola a página quando a fileira vizinha está fora
 * da tela, e o usuário precisa apertar várias vezes. ◀/▶ continuam com o comportamento padrão.
 */
const useRowNavigation = (containerRef: React.RefObject<HTMLElement | null>) => {
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const current = document.activeElement as HTMLElement | null;
            if (!current || !container.contains(current)) return;

            const rows = Array.from(container.querySelectorAll(ROW));
            const top = container.querySelector(TOP);
            const currentRow = current.closest(ROW);
            const inTop = top !== null && top.contains(current);
            if (currentRow === null && !inTop) return;

            const down = event.key === 'ArrowDown';
            const index = currentRow !== null ? rows.indexOf(currentRow) : -1;
            let targetScope: Element | null = null;
            if (inTop) {
                targetScope = down ? rows[0] ?? null : null;
            } else if (down) {
                targetScope = rows[index + 1] ?? null;
            } else {
                targetScope = index > 0 ? rows[index - 1] : top;
            }
            if (targetScope === null) {
                // ▲ sem nada acima: vai direto para a aba atual da barra superior. O polyfill
                // às vezes gastava um toque rolando a página antes de chegar lá.
                const tab = !down ? findCurrentTab(container) : null;
                if (tab !== null) {
                    event.preventDefault();
                    tab.focus({ preventScroll: true });
                    container.scrollTop = 0;
                }
                return;
            }

            const candidates = focusables(targetScope);
            const best = pickClosest(current.getBoundingClientRect(), candidates.map((element) => element.getBoundingClientRect()));
            if (best === -1) return;

            event.preventDefault(); // o polyfill ignora eventos já tratados
            moveTo(candidates[best]);
        };

        container.addEventListener('keydown', onKeyDown);
        return () => container.removeEventListener('keydown', onKeyDown);
    }, [containerRef]);
};

export default useRowNavigation;
