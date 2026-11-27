// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useEffect } from 'react';
import { pickHorizontal, pickVertical } from './gridNavigation';
import findCurrentTab from './currentTab';

const FOCUSABLE = '[tabindex]:not([tabindex="-1"]), a[href]:not([tabindex="-1"]), button:not([tabindex="-1"])';
// áreas fora do caminho ▲▼ (ex.: Filtros): só se chega nelas com ◀▶
const SKIP = '[data-vertical-skip]';
const DIRECTIONS: Record<string, 'up' | 'down' | 'left' | 'right'> = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
};

/**
 * Setas dentro do container (grades de capas, fileiras, lista de episódios, teclado da busca):
 * ▲▼ vão para a linha de cima/baixo (mesmo fora da tela), ◀▶ para o vizinho na mesma linha.
 * Substitui o polyfill de navegação espacial, que a cada tecla media o estilo de dezenas de
 * elementos (getComputedStyle/elementFromPoint: ~70–200 ms por tecla na TV).
 * ▲ sem nada acima vai para a aba atual da barra.
 */
const useGridNavigation = (containerRef: React.RefObject<HTMLElement | null>, { upToTabs = true } = {}) => {
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const onKeyDown = (event: KeyboardEvent) => {
            const direction = DIRECTIONS[event.key];
            if (direction === undefined) return;
            if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const current = document.activeElement as HTMLElement | null;
            if (!current || !container.contains(current)) return;
            // campos de texto e menus abertos cuidam das próprias setas
            if (current.matches('input, textarea, select, [contenteditable="true"]')) return;

            const vertical = direction === 'up' || direction === 'down';
            const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE))
                .filter((element) => element !== current && !element.contains(current) && !current.contains(element))
                .filter((element) => !vertical || element.closest(SKIP) === null);
            const rects = candidates.map((element) => element.getBoundingClientRect());
            const from = current.getBoundingClientRect();
            const best = vertical ?
                pickVertical(from, rects, direction)
                :
                pickHorizontal(from, rects, direction);

            if (best !== -1) {
                event.preventDefault(); // o polyfill ignora eventos já tratados
                candidates[best].focus({ preventScroll: true });
                if (vertical) {
                    // centraliza a linha: com 'nearest' o cartão (que cresce 8% no foco) ficava cortado na borda
                    candidates[best].scrollIntoView({ block: 'center', inline: 'nearest' });
                } else {
                    candidates[best].scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }
                return;
            }

            if (direction === 'up' && upToTabs) {
                const tab = findCurrentTab(container);
                if (tab !== null) {
                    event.preventDefault();
                    tab.focus({ preventScroll: true });
                    return;
                }
            }
            // Sem vizinho nessa direção: fica onde está. Deixar para o polyfill custava ~250 ms
            // (ele varre a tela inteira só para concluir que não há para onde ir).
            event.preventDefault();
        };

        // Nada focado (tela aberta direto, foco perdido ao trocar de tela): a 1ª seta foca o
        // primeiro item visível desta tela, em vez de não fazer nada.
        const onWindowKeyDown = (event: KeyboardEvent) => {
            if (DIRECTIONS[event.key] === undefined || event.defaultPrevented) return;
            const active = document.activeElement as HTMLElement | null;
            const lost = active === null || active === document.body || active.getClientRects().length === 0;
            if (!lost || container.getClientRects().length === 0) return;
            const first = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE))
                .find((element) => element.getClientRects().length > 0);
            if (first === undefined) return;
            event.preventDefault();
            first.focus({ preventScroll: true });
            first.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        };

        container.addEventListener('keydown', onKeyDown);
        window.addEventListener('keydown', onWindowKeyDown);
        return () => {
            container.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keydown', onWindowKeyDown);
        };
    }, [containerRef, upToTabs]);
};

export default useGridNavigation;
