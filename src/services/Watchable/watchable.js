// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Só aparece o que dá para assistir em português: dublado, ou legendado com a legenda existindo.
// Título sem nenhum dos dois (ou que ainda está só no cinema) não aparece nas telas.
//
// A lista cresce sempre pelo fim: um título só entra depois que todos antes dele foram
// conferidos, então nada muda de lugar embaixo do foco.

// quantos títulos à frente conferir ao mesmo tempo, por lista
const LOOKAHEAD = 6;

/**
 * @template {{ id: string, type: string }} T
 * @param {T[]} items na ordem da tela
 * @param {(item: T) => boolean|undefined} check true: mostra; false: esconde; undefined: falta conferir
 * @param {number} limit quantos a tela quer mostrar
 * @returns {{ items: T[], next: T[], pending: boolean }} next: os próximos a conferir
 */
const splitWatchable = (items, check, limit = Infinity) => {
    /** @type {T[]} */
    const shown = [];
    /** @type {T[]} */
    const next = [];
    for (const item of Array.isArray(items) ? items : []) {
        if (shown.length >= limit || next.length >= LOOKAHEAD) break;
        const known = check(item);
        if (known === undefined) next.push(item);
        else if (known && next.length === 0) shown.push(item);
    }
    return { items: shown, next, pending: shown.length < limit && next.length > 0 };
};

module.exports = { splitWatchable, LOOKAHEAD };
