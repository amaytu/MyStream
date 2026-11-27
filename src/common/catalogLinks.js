// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Links para os catálogos do Cinemeta (addon de metadados padrão do Stremio).

const CINEMETA = encodeURIComponent('https://v3-cinemeta.strem.io/manifest.json');
// Animes vêm do addon Anime Kitsu (precisa estar instalado: config/default-addons.json)
const KITSU = encodeURIComponent('https://anime-kitsu.strem.fun/manifest.json');
const ANIME_HREF = `/discover/${KITSU}/anime/kitsu-anime-popular`;

// Gêneros aceitos pelo catálogo "top" do Cinemeta (valor em inglês) com rótulo em PT-BR,
// na ordem em que aparecem em Temas.
const GENRES = [
    { value: 'Action', label: 'Ação' },
    { value: 'Comedy', label: 'Comédia' },
    { value: 'Horror', label: 'Terror' },
    { value: 'Thriller', label: 'Suspense' },
    { value: 'Romance', label: 'Romance' },
    { value: 'Drama', label: 'Drama' },
    { value: 'Adventure', label: 'Aventura' },
    { value: 'Animation', label: 'Animação' },
    { value: 'Sci-Fi', label: 'Ficção científica' },
    { value: 'Fantasy', label: 'Fantasia' },
    { value: 'Crime', label: 'Crime' },
    { value: 'Mystery', label: 'Mistério' },
    { value: 'Family', label: 'Família' },
    { value: 'Documentary', label: 'Documentário' },
    { value: 'History', label: 'História' },
    { value: 'War', label: 'Guerra' },
    { value: 'Western', label: 'Faroeste' },
];

/**
 * @param {'movie'|'series'} type
 * @param {string} [genre] valor em inglês (ver GENRES)
 */
const catalogHref = (type, genre) => {
    const path = `/discover/${CINEMETA}/${type}/top`;
    return typeof genre === 'string' && genre.length > 0 ? `${path}?${new URLSearchParams({ genre })}` : path;
};

// Lançamentos: catálogo "year" do Cinemeta, filtrado pelo ano atual.
const releasesHref = (type = 'movie', year = new Date().getFullYear()) => (
    `/discover/${CINEMETA}/${type}/year?${new URLSearchParams({ genre: String(year) })}`
);

// Lista de Temas: Lançamentos primeiro, depois os gêneros.
const themes = (year) => [
    { id: 'releases', label: 'Lançamentos', href: releasesHref('movie', year) },
    ...GENRES.map(({ value, label }) => ({ id: value, label, href: catalogHref('movie', value) })),
];

module.exports = { CINEMETA, KITSU, ANIME_HREF, GENRES, catalogHref, releasesHref, themes };
