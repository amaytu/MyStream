// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Regras de "Assistir mais tarde" e de "terminou de assistir" (docs/FUNCOES-TV.md §1–2).
// "Assistir mais tarde" é a biblioteca do core filtrada: um item salvo sai da lista assim
// que começa a ser assistido (passa a aparecer em Continuar assistindo).

const MIN = 60 * 1000;

// Créditos: o filme conta como visto antes do fim exato.
const FINISH = {
    movie: { ratio: 0.92, remainingMs: 7 * MIN },
    episode: { ratio: 0.95, remainingMs: 2 * MIN },
};

const hasStarted = (state) => Boolean(state) && (
    state.timeOffset > 0 ||
    state.timeWatched > 0 ||
    state.timesWatched > 0 ||
    state.flaggedWatched > 0
);

const isWatchLater = (item) => Boolean(item) && !item.removed && !hasStarted(item.state);

/**
 * Já passou do ponto em que só restam créditos?
 * @param {{ type: string, state: { timeOffset: number, duration: number } }} item
 */
const isFinished = (item) => {
    const state = item && item.state;
    if (!state || !(state.duration > 0) || !(state.timeOffset > 0)) return false;
    const rule = item.type === 'movie' ? FINISH.movie : FINISH.episode;
    const remaining = state.duration - state.timeOffset;
    return state.timeOffset / state.duration >= rule.ratio || remaining <= rule.remainingMs;
};

// Continuar assistindo: filme que chegou nos créditos sai da fileira. Série segue a regra do
// core, que troca o item para o próximo episódio; ela só some quando não há próximo.
const keepInContinueWatching = (item) => !(item && item.type === 'movie' && isFinished(item));

module.exports = { isWatchLater, isFinished, hasStarted, keepInContinueWatching, FINISH };
