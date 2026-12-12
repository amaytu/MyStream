// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Fileiras do MyStream no Início, depois de "Continuar assistindo":
//   - Novos episódios (das séries da sua biblioteca; vêm das notificações do core);
//   - Porque você assistiu X (recomendações pelos gêneros do que você viu por último).
// Como o Top 10, só aparecem prontas: o que falta é buscado em segundo plano e entra na PRÓXIMA
// visita ao Início (nenhuma fileira surge no meio da navegação, empurrando as outras).

const React = require('react');
const { buildNewEpisodes, loadMetas, cachedMetas } = require('stremio/services/NewEpisodes');
const { recommendationsFor, cachedRecommendations } = require('stremio/services/Recommendations');
const { cachedHome, loadHome, recommendedFor } = require('stremio/services/HomeCatalogs');

const useNewEpisodes = (notifications) => {
    const [metas, setMetas] = React.useState(() => cachedMetas());
    const ids = React.useMemo(() => Object.keys((notifications && notifications.items) || {}).sort().join(','), [notifications]);
    React.useEffect(() => {
        if (ids.length === 0) return;
        setMetas(cachedMetas());
        // séries sem nome/capa guardados: busca agora, aparecem na próxima visita
        loadMetas(ids.split(','));
    }, [ids]);
    return React.useMemo(() => ({ items: buildNewEpisodes(notifications, metas) }), [notifications, metas]);
};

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
const useHomeCatalogs = () => {
    const [home, setHome] = React.useState(() => cachedHome());
    React.useEffect(() => {
        const empty = home.featured.length === 0 && home.movies.length === 0;
        if (home.fresh) return;
        let alive = true;
        loadHome().then((fresh) => {
            if (alive && empty) setHome({ ...fresh, fresh: true });
        });
        return () => {
            alive = false;
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return home;
};

module.exports = { useNewEpisodes, useBecauseYouWatched, useHomeCatalogs, recommendedFor };
