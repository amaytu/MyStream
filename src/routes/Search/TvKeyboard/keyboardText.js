// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Edição do texto do teclado da TV. Funções puras para testar sem DOM.

// Dois teclados que cabem inteiros na tela (grade de 7 colunas): letras e números/símbolos.
const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');
const SYMBOLS = [...'1234567890', '-', '\'', ':', '&', '!', '?', '.', ',', '(', ')', '@', '#'];
const KEYS = LETTERS.concat('1234567890'.split(''));
const MAX_LENGTH = 60;

const applyKey = (text, key) => {
    if (key === 'clear') return '';
    if (key === 'backspace') return text.slice(0, -1);
    if (key === 'space') return text.length === 0 || text.endsWith(' ') || text.length >= MAX_LENGTH ? text : `${text} `;
    if (text.length >= MAX_LENGTH) return text;
    return text + key;
};

// Sugestões: buscas anteriores que começam com o que foi digitado (sem diferenciar acento).
const normalize = (text) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const filterSuggestions = (history, text, max = 4) => {
    const typed = normalize(text);
    if (typed.length === 0) return [];
    const seen = new Set();
    const result = [];
    for (const query of history) {
        const key = normalize(query);
        if (key === typed || seen.has(key) || !key.startsWith(typed)) continue;
        seen.add(key);
        result.push(query);
        if (result.length === max) break;
    }
    return result;
};

module.exports = { KEYS, LETTERS, SYMBOLS, applyKey, filterSuggestions, MAX_LENGTH };
