// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useEffect } from 'react';
import { pickHorizontal, pickHorizontalLoose, pickVertical } from './gridNavigation';
import findCurrentTab from './currentTab';

const FOCUSABLE = '[tabindex]:not([tabindex="-1"]), a[href]:not([tabindex="-1"]), button:not([tabindex="-1"])';
// áreas fora do caminho ▲▼ (ex.: Filtros): só se chega nelas com ◀▶
const SKIP = '[data-vertical-skip]';
// colunas lado a lado: ▲▼ ficam dentro da coluna atual (◀▶ trocam de coluna)
const COLUMN = '[data-nav-column]';
// último item focado em cada coluna: voltar para ela com ◀▶ retoma de onde estava
const columnMemory = new WeakMap<Element, HTMLElement>();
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
 * ◀ sem nada à esquerda abre o menu lateral (item da tela atual).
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
            // áreas em coluna (ex.: teclado | resultados da Busca): ▲▼ não saltam para a outra
            const column = vertical ? current.closest(COLUMN) : null;
            const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE))
                .filter((element) => element !== current && !element.contains(current) && !current.contains(element))
                .filter((element) => !vertical || element.closest(SKIP) === null)
                .filter((element) => column === null || column.contains(element));
            const rects = candidates.map((element) => element.getBoundingClientRect());
            const from = current.getBoundingClientRect();
            let best = vertical ?
                pickVertical(from, rects, direction)
                :
                pickHorizontal(from, rects, direction);
            // ◀▶ sem vizinho na mesma altura, saindo de uma coluna: vai para a área ao lado
            const ownColumn = vertical ? null : current.closest(COLUMN);
            if (best === -1 && ownColumn !== null) {
                const outside = rects.map((rect, index) => (ownColumn.contains(candidates[index]) ? { ...rect.toJSON(), width: 0, height: 0 } : rect));
                best = pickHorizontalLoose(from, outside, direction as 'left' | 'right');
            }

            if (best !== -1) {
                event.preventDefault(); // o polyfill ignora eventos já tratados
                let target = candidates[best];
                // chegando num grupo de opções (abas de temporada, opções dos Ajustes): vai para
                // a escolhida, não para a que estiver mais perto
                const group = vertical ? target.closest('[role="tablist"], [role="radiogroup"]') : null;
                if (group !== null && !group.contains(current)) {
                    const chosen = group.querySelector<HTMLElement>('[aria-selected="true"], [aria-checked="true"]');
                    if (chosen !== null && chosen.getClientRects().length > 0) target = chosen;
                }
                // entrando de lado numa coluna (ex.: de volta à lista de episódios): onde estava
                const targetColumn = vertical ? null : target.closest(COLUMN);
                if (targetColumn !== null && targetColumn !== current.closest(COLUMN)) {
                    const remembered = columnMemory.get(targetColumn);
                    if (remembered !== undefined && remembered.isConnected && targetColumn.contains(remembered) && remembered.getClientRects().length > 0) target = remembered;
                }
                target.focus({ preventScroll: true });
                if (vertical) {
                    // centraliza a linha: com 'nearest' o cartão (que cresce 8% no foco) ficava cortado na borda
                    target.scrollIntoView({ block: 'center', inline: 'nearest' });
                } else {
                    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }
                return;
            }

            // ◀ sem nada à esquerda: abre o menu lateral (no item da tela atual)
            if (direction === 'left' && upToTabs) {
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

        const onFocusIn = (event: FocusEvent) => {
            const element = event.target as HTMLElement;
            const column = element.closest(COLUMN);
            if (column !== null) columnMemory.set(column, element);
        };

        container.addEventListener('keydown', onKeyDown);
        container.addEventListener('focusin', onFocusIn);
        // captura: roda antes do polyfill antigo, que mandava o foco para a barra de abas
        window.addEventListener('keydown', onWindowKeyDown, true);
        return () => {
            container.removeEventListener('keydown', onKeyDown);
            container.removeEventListener('focusin', onFocusIn);
            window.removeEventListener('keydown', onWindowKeyDown, true);
        };
    }, [containerRef, upToTabs]);
};

export default useGridNavigation;
