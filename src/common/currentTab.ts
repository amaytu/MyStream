// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Aba atual da barra superior DA MESMA TELA. O app mantém as telas anteriores montadas (escondidas),
// então há várias barras no documento; document.querySelector pegava a do Início, que está oculta,
// e o ▲ "não fazia nada".
const findCurrentTab = (from: Element): HTMLElement | null => {
    let scope: Element | null = from;
    while (scope !== null) {
        const nav = scope.querySelector('nav');
        if (nav !== null) return nav.querySelector<HTMLElement>('[aria-current="page"]');
        scope = scope.parentElement;
    }
    return null;
};

export default findCurrentTab;
