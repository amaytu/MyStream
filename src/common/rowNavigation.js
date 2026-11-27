// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Escolha do cartão de destino ao apertar ▲/▼: o da fileira vizinha mais alinhado na horizontal.
// Função pura (recebe retângulos) para testar sem DOM.

/**
 * @param {{ left: number, width: number }} from retângulo do item focado
 * @param {Array<{ left: number, width: number, height: number }>} candidates retângulos da fileira de destino
 * @returns {number} índice do melhor candidato, ou -1
 */
const pickClosest = (from, candidates) => {
    const center = from.left + from.width / 2;
    let best = -1;
    let bestDistance = Infinity;
    let bestArea = -1;
    candidates.forEach((rect, index) => {
        if (!(rect.width > 0 && rect.height > 0)) return; // escondido
        const distance = Math.abs(rect.left + rect.width / 2 - center);
        const area = rect.width * rect.height;
        // empate na distância: prefere o maior (o cartão, não um botão pequeno dentro dele)
        if (distance < bestDistance - 1 || (Math.abs(distance - bestDistance) <= 1 && area > bestArea)) {
            best = index;
            bestDistance = distance;
            bestArea = area;
        }
    });
    return best;
};

module.exports = { pickClosest };
