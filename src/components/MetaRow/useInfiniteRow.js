// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Fileira infinita do Início: 10 cartões em roda. O foco anda com ◀▶ até a borda da tela; daí
// em diante quem anda é a fileira (desliza um cartão) e, depois do 10º, volta o 1º. Para a
// esquerda é igual. Só reordena os cartões já montados e anima com transform (barato na TV).

const React = require('react');
const { rotate, slideStep } = require('./infiniteRow');

const TILE = '[data-board-tile]';
const SLIDE = { duration: 180, easing: 'cubic-bezier(0.2, 0, 0, 1)' };

// cartões visíveis (o CSS esconde os que não cabem na largura da tela)
const visibleSlots = (container) => Array.from(container.children)
    .filter((slot) => slot.offsetParent !== null && slot.querySelector(TILE) !== null);

const useInfiniteRow = (items, enabled) => {
    const containerRef = React.useRef(null);
    const pendingRef = React.useRef(null);
    const [start, setStart] = React.useState(0);
    const count = items.length;
    const ordered = React.useMemo(() => (enabled ? rotate(items, start) : items), [items, start, enabled]);

    React.useEffect(() => {
        const container = containerRef.current;
        if (!enabled || container === null) return;
        const onKeyDown = (event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const slots = visibleSlots(container);
            if (count <= slots.length) return; // tudo cabe na tela: não precisa girar
            const slot = slots.findIndex((element) => element.contains(document.activeElement));
            if (slot === -1) return;
            const direction = event.key === 'ArrowRight' ? 1 : -1;
            // ainda há cartão visível para o lado: o foco anda normalmente
            if ((direction === 1 && slot < slots.length - 1) || (direction === -1 && slot > 0)) return;
            event.preventDefault();
            event.stopPropagation();
            const rects = slots.slice(0, 2).map((element) => element.getBoundingClientRect());
            pendingRef.current = { slot, direction, step: slideStep(rects) };
            setStart((current) => (current + direction + count) % count);
        };
        container.addEventListener('keydown', onKeyDown);
        return () => container.removeEventListener('keydown', onKeyDown);
    }, [enabled, count]);

    // depois de girar: foco no mesmo lugar da tela e a fileira desliza um cartão
    React.useLayoutEffect(() => {
        const pending = pendingRef.current;
        const container = containerRef.current;
        if (pending === null || container === null) return;
        pendingRef.current = null;
        const target = visibleSlots(container)[pending.slot];
        const tile = target ? target.querySelector(TILE) : null;
        if (tile !== null) tile.focus({ preventScroll: true });
        if (typeof container.animate === 'function' && pending.step > 0) {
            container.animate([
                { transform: `translate3d(${pending.direction * pending.step}px, 0, 0)` },
                { transform: 'translate3d(0, 0, 0)' },
            ], SLIDE);
        }
    }, [start]);

    return { containerRef, ordered };
};

module.exports = useInfiniteRow;
