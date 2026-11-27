// Copyright (C) 2026 MyStream contributors — GPL-2.0

// ▲/▼ em grades e listas: vai para a linha visual logo acima/abaixo (mesmo fora da tela) e,
// nela, para o item mais alinhado na horizontal. Função pura sobre retângulos, para testar.

/**
 * @param {{ top: number, bottom: number, left: number, width: number, height: number }} from
 * @param {Array<{ top: number, bottom: number, left: number, width: number, height: number }>} candidates
 * @param {'up'|'down'} direction
 * @returns {number} índice do destino ou -1
 */
const pickVertical = (from, candidates, direction) => {
    const down = direction === 'down';
    const fromCenterY = from.top + from.height / 2;
    const fromCenterX = from.left + from.width / 2;
    // a "linha" do destino: itens cuja borda próxima está até meia altura da mais próxima
    const tolerance = Math.max(8, from.height / 2);

    let edge = down ? Infinity : -Infinity;
    const eligible = [];
    candidates.forEach((rect, index) => {
        if (!(rect.width > 0 && rect.height > 0)) return;
        const centerY = rect.top + rect.height / 2;
        if (down ? centerY <= fromCenterY + 1 || rect.top < from.bottom - tolerance : centerY >= fromCenterY - 1 || rect.bottom > from.top + tolerance) return;
        eligible.push(index);
        edge = down ? Math.min(edge, rect.top) : Math.max(edge, rect.bottom);
    });
    if (eligible.length === 0) return -1;

    let best = -1;
    let bestDistance = Infinity;
    for (const index of eligible) {
        const rect = candidates[index];
        const inRow = down ? rect.top <= edge + tolerance : rect.bottom >= edge - tolerance;
        if (!inRow) continue;
        const distance = Math.abs(rect.left + rect.width / 2 - fromCenterX);
        if (distance < bestDistance) {
            best = index;
            bestDistance = distance;
        }
    }
    return best;
};

/**
 * ◀/▶: item mais próximo na mesma faixa horizontal (que se sobrepõe na vertical ao atual).
 * @param {'left'|'right'} direction
 */
const pickHorizontal = (from, candidates, direction) => {
    const right = direction === 'right';
    const fromCenterX = from.left + from.width / 2;
    const fromCenterY = from.top + from.height / 2;
    let best = -1;
    let bestDistance = Infinity;
    let bestOffset = Infinity;
    candidates.forEach((rect, index) => {
        if (!(rect.width > 0 && rect.height > 0)) return;
        const overlaps = rect.top < from.top + from.height && rect.top + rect.height > from.top;
        if (!overlaps) return;
        const centerX = rect.left + rect.width / 2;
        if (right ? centerX <= fromCenterX + 1 : centerX >= fromCenterX - 1) return;
        const distance = Math.abs(centerX - fromCenterX);
        const offset = Math.abs(rect.top + rect.height / 2 - fromCenterY);
        if (distance < bestDistance - 1 || (Math.abs(distance - bestDistance) <= 1 && offset < bestOffset)) {
            best = index;
            bestDistance = distance;
            bestOffset = offset;
        }
    });
    return best;
};

/**
 * ◀/▶ saindo de uma coluna (ex.: da lista de episódios, à direita, para os botões lá embaixo à
 * esquerda), quando nada está na mesma altura: o item mais próximo naquele lado, pesando mais a
 * distância vertical. Não usar em grades (lá ▶ no fim da linha não deve descer de linha).
 * @param {'left'|'right'} direction
 */
const pickHorizontalLoose = (from, candidates, direction) => {
    const right = direction === 'right';
    let best = -1;
    let bestScore = Infinity;
    candidates.forEach((rect, index) => {
        if (!(rect.width > 0 && rect.height > 0)) return;
        const beyond = right ? rect.left >= from.left + from.width - 1 : rect.left + rect.width <= from.left + 1;
        if (!beyond) return;
        const dx = right ? rect.left - (from.left + from.width) : from.left - (rect.left + rect.width);
        const dy = rect.top > from.top + from.height ? rect.top - (from.top + from.height) : from.top > rect.top + rect.height ? from.top - (rect.top + rect.height) : 0;
        const score = Math.max(0, dx) + 2 * dy;
        if (score < bestScore) {
            best = index;
            bestScore = score;
        }
    });
    return best;
};

module.exports = { pickVertical, pickHorizontal, pickHorizontalLoose };
