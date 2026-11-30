// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { GENRES } = require('../../../common/catalogLinks');

const KIND = { movie: 'filmes', series: 'séries', anime: 'animes' };
// "séries mais assistidas", "filmes/animes mais assistidos"
const WATCHED = { movie: 'assistidos', series: 'assistidas', anime: 'assistidos' };

/** "Filmes mais assistidos agora" · "Terror: mais assistidos agora" · "Lançamentos: …" */
const topTenTitle = ({ type, catalogId, genre }) => {
    if (catalogId === 'year') return 'Lançamentos mais assistidos agora';
    const theme = genre ? GENRES.find(({ value }) => value === genre) : null;
    const watched = WATCHED[type] || 'assistidos';
    if (theme) return `${theme.label}: ${type === 'series' ? 'as' : 'os'} ${KIND[type] || 'títulos'} mais ${watched} agora`;
    const kind = KIND[type] || 'títulos';
    return `${kind.charAt(0).toUpperCase()}${kind.slice(1)} mais ${watched} agora`;
};

module.exports = { topTenTitle };
