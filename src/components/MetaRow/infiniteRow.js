// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Funções puras da fileira infinita (testáveis sem DOM).

/** A fileira começando no cartão `start`; depois do último vem o primeiro. */
const rotate = (items, start) => {
    const count = items.length;
    if (count === 0) return items;
    const offset = ((start % count) + count) % count;
    return offset === 0 ? items : items.slice(offset).concat(items.slice(0, offset));
};

/** Quanto a fileira desliza por cartão: distância entre o 1º e o 2º (largura + espaço). */
const slideStep = (rects) => {
    if (rects.length >= 2) return Math.max(0, rects[1].left - rects[0].left);
    return rects.length === 1 ? rects[0].width : 0;
};

module.exports = { rotate, slideStep };
