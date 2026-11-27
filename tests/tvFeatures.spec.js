// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { holdSpeed, holdSeekOffset } = require('../src/routes/Player/holdSeek');
const { isWatchLater, isFinished, keepInContinueWatching } = require('../src/services/WatchLater');

const MIN = 60 * 1000;
const state = (overrides = {}) => ({ timeOffset: 0, timeWatched: 0, timesWatched: 0, flaggedWatched: 0, duration: 0, ...overrides });

describe('busca segurando ◀▶', () => {
    test('velocidade sobe de 1x a 5x pelo tempo segurando', () => {
        expect([0, 599, 600, 1200, 1800, 2400, 10000].map(holdSpeed)).toEqual([1, 1, 2, 3, 4, 5, 5]);
    });

    test('toque curto anda o passo fixo, nos dois sentidos', () => {
        expect(holdSeekOffset(1, 10000, 0, 0)).toBe(10000);
        expect(holdSeekOffset(-1, 10000, 0, 0)).toBe(-10000);
    });

    test('segurando, anda proporcional ao tempo e à marcha', () => {
        const at1x = holdSeekOffset(1, 10000, 300, 50);
        const at5x = holdSeekOffset(1, 10000, 3000, 50);
        expect(at5x).toBe(at1x * 5);
        expect(holdSeekOffset(-1, 10000, 3000, 50)).toBe(-at5x);
    });

    test('pausa longa entre repetições não vira salto gigante', () => {
        expect(holdSeekOffset(1, 10000, 3000, 5000)).toBe(holdSeekOffset(1, 10000, 3000, 250));
    });
});

describe('assistir mais tarde', () => {
    test('item salvo e não iniciado fica na lista', () => {
        expect(isWatchLater({ type: 'movie', removed: false, state: state() })).toBe(true);
    });

    test('sai da lista quando começa a ser assistido', () => {
        expect(isWatchLater({ type: 'movie', removed: false, state: state({ timeOffset: 1000, duration: 90 * MIN }) })).toBe(false);
        expect(isWatchLater({ type: 'series', removed: false, state: state({ timesWatched: 1 }) })).toBe(false);
    });

    test('removido não aparece', () => {
        expect(isWatchLater({ type: 'movie', removed: true, state: state() })).toBe(false);
    });
});

describe('terminou de assistir (créditos)', () => {
    const movie = (minutes, total = 120) => ({ type: 'movie', state: state({ duration: total * MIN, timeOffset: minutes * MIN }) });
    const episode = (minutes, total = 45) => ({ type: 'series', state: state({ duration: total * MIN, timeOffset: minutes * MIN }) });

    test('filme: termina com 92% ou faltando 7 min', () => {
        expect(isFinished(movie(110))).toBe(false); // 91,7% e faltam 10 min
        expect(isFinished(movie(111))).toBe(true); // 92,5%
        expect(isFinished(movie(80, 88))).toBe(false); // faltam 8 min, 90,9%
        expect(isFinished(movie(81, 88))).toBe(true); // faltam 7 min
    });

    test('episódio: termina com 95% ou faltando 2 min', () => {
        expect(isFinished(episode(42))).toBe(false); // 93%, faltam 3 min
        expect(isFinished(episode(43))).toBe(true); // faltam 2 min
    });

    test('sem duração conhecida nunca conta como terminado', () => {
        expect(isFinished({ type: 'movie', state: state({ timeOffset: 5 * MIN }) })).toBe(false);
    });

    test('continuar assistindo tira só filme terminado; série segue o core', () => {
        expect(keepInContinueWatching(movie(30))).toBe(true);
        expect(keepInContinueWatching(movie(115))).toBe(false);
        expect(keepInContinueWatching(episode(44))).toBe(true);
    });
});

describe('teclado da busca', () => {
    const { KEYS, applyKey, filterSuggestions, MAX_LENGTH } = require('../src/routes/Search/TvKeyboard/keyboardText');

    test('grade 6×6 com a–z e 0–9', () => {
        expect(KEYS).toHaveLength(36);
    });

    test('digita, apaga e limpa', () => {
        expect(['f', 'a', 'r'].reduce(applyKey, '')).toBe('far');
        expect(applyKey('far', 'backspace')).toBe('fa');
        expect(applyKey('far', 'clear')).toBe('');
    });

    test('espaço não duplica nem começa o texto', () => {
        expect(applyKey('', 'space')).toBe('');
        expect(applyKey('farol', 'space')).toBe('farol ');
        expect(applyKey('farol ', 'space')).toBe('farol ');
    });

    test('limita o tamanho', () => {
        expect(applyKey('a'.repeat(MAX_LENGTH), 'b')).toHaveLength(MAX_LENGTH);
    });

    test('sugestões pelo começo, sem acento e sem repetir', () => {
        const history = ['Faroeste', 'farol', 'Farol', 'Matrix', 'Faraó'];
        expect(filterSuggestions(history, 'far')).toEqual(['Faroeste', 'farol', 'Faraó']);
        expect(filterSuggestions(history, 'farao')).toEqual([]);
        expect(filterSuggestions(history, '')).toEqual([]);
    });
});

describe('navegação ▲▼ entre fileiras', () => {
    const { pickClosest } = require('../src/common/rowNavigation');
    const card = (left, width = 180, height = 270) => ({ left, width, height });

    test('escolhe o cartão mais alinhado na horizontal', () => {
        expect(pickClosest(card(400), [card(150), card(375), card(600)])).toBe(1);
    });

    test('ignora itens escondidos', () => {
        expect(pickClosest(card(400), [card(400, 0, 0), card(700)])).toBe(1);
    });

    test('empate: prefere o maior (cartão, não botão pequeno)', () => {
        expect(pickClosest(card(400), [{ left: 470, width: 40, height: 40 }, card(400)])).toBe(1);
    });

    test('fileira vazia', () => {
        expect(pickClosest(card(400), [])).toBe(-1);
    });
});
