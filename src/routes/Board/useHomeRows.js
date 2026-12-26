// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Dados das fileiras do Início:
//   - "Porque você assistiu X" (recomendações pelos gêneros do que você viu por último), que
//     alimentam o "Recomendado pra você". Só entra o que já estava calculado: o que falta é
//     buscado em segundo plano e aparece na PRÓXIMA visita (nada surge no meio da navegação);
//   - banner, populares e lançamentos (services/HomeCatalogs).

const React = require('react');
const { recommendationsFor, cachedRecommendations } = require('stremio/services/Recommendations');
const { cachedHome, loadHome, recommendedFor, ROW_SIZE, BANNER_SIZE } = require('stremio/services/HomeCatalogs');
const { cachedKidsHome, loadKidsHome } = require('stremio/services/HomeCatalogs/kids');

const MAX_SEEDS = 2;

/** Até 2 fileiras "Porque você assistiu …", dos títulos vistos por último. */
const useBecauseYouWatched = (continueWatching) => {
    const seeds = React.useMemo(() => (continueWatching || [])
        .filter((item) => typeof item._id === 'string' && item._id.startsWith('tt') && (item.type === 'movie' || item.type === 'series'))
        .slice(0, MAX_SEEDS)
        .map((item) => ({ id: item._id, type: item.type, name: item.name })), [continueWatching]);
    const exclude = React.useMemo(() => (continueWatching || []).map((item) => item._id), [continueWatching]);
    const key = seeds.map((seed) => seed.id).join(',');
    const [rows, setRows] = React.useState(() => seeds.map((seed) => ({ seed, items: cachedRecommendations(seed.id) || [] })));
    React.useEffect(() => {
        // só o que já estava guardado aparece agora; o resto é calculado para a próxima visita
        setRows(seeds.map((seed) => ({ seed, items: cachedRecommendations(seed.id) || [] })));
        seeds.forEach((seed) => {
            if (cachedRecommendations(seed.id) === null) recommendationsFor(seed, { exclude });
        });
    }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
    return rows.filter((row) => row.items.length > 0);
};

/**
 * Banner, populares e lançamentos (services/HomeCatalogs). Com algo guardado, mostra o que está
 * guardado e atualiza por trás para a próxima visita (nada troca enquanto você navega); na
 * primeira abertura, mostra assim que chegar.
 */
const useHomeCatalogs = (kids) => {
    const [home, setHome] = React.useState(() => (kids ? cachedKidsHome() : cachedHome()));
    React.useEffect(() => {
        const empty = home.featured.length === 0 && home.movies.length === 0;
        if (home.fresh) return;
        let alive = true;
        (kids ? loadKidsHome() : loadHome()).then((fresh) => {
            if (alive && empty) setHome({ ...fresh, fresh: true });
        });
        return () => {
            alive = false;
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return home;
};

module.exports = { ROW_SIZE, BANNER_SIZE, useBecauseYouWatched, useHomeCatalogs, recommendedFor };
