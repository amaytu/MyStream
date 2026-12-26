// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const classnames = require('classnames');
const useTranslate = require('stremio/common/useTranslate');
const { useStreamingServer, useNotifications, withCoreSuspender, useProfile } = require('stremio/common');
const { ContinueWatchingItem, EventModal, MainNavBars, MetaItem, MetaRow } = require('stremio/components');
const useBoard = require('./useBoard');
const useContinueWatchingPreview = require('./useContinueWatchingPreview');
const useNewEpisodeNotifications = require('./useNewEpisodeNotifications');
const { default: Banner } = require('./Banner');
const { default: useRowNavigation } = require('stremio/common/useRowNavigation');
const styles = require('./styles');
const { default: StreamingServerWarning } = require('./StreamingServerWarning');
const { default: RemoteNotification } = require('stremio/components/RemoteNotification');
const { useBecauseYouWatched, useHomeCatalogs, recommendedFor, ROW_SIZE, BANNER_SIZE } = require('./useHomeRows');
const { default: useWatchable } = require('stremio/services/Watchable');
const { isKidsProfile } = require('stremio/services/Kids');

// MyStream: Início em fileiras fixas, nesta ordem (pedido do usuário):
//   banner → Recomendado pra você → Continuar assistindo → Filmes, Séries e Animes recentes.
const HOME_TEXT = {
    recommended: 'Recomendado pra você',
    movies: 'Filmes recentes',
    series: 'Séries recentes',
    animes: 'Animes recentes',
    kidsMovies: 'Filmes para a família',
    kidsSeries: 'Desenhos e séries',
};

const SHOW_SERVER_WARNING = false;

const Board = () => {
    const t = useTranslate();
    const streamingServer = useStreamingServer();
    const continueWatchingPreview = useContinueWatchingPreview();
    const [board] = useBoard();
    const coreNotifications = useNotifications();
    // MyStream: "Novo episódio" também nas séries vistas sem salvar (o core só avisa as salvas)
    const notifications = useNewEpisodeNotifications(continueWatchingPreview.items, coreNotifications);
    const profile = useProfile();
    // trocar de perfil remonta a tela: basta ler uma vez
    const [kids] = React.useState(() => isKidsProfile());
    const home = useHomeCatalogs(kids);
    const becauseYouWatched = useBecauseYouWatched(continueWatchingPreview.items);
    const suggestions = React.useMemo(() => (
        recommendedFor(becauseYouWatched.map((row) => row.items), home.popular, continueWatchingPreview.items)
    ), [becauseYouWatched, home.popular, continueWatchingPreview.items]);
    // MyStream: só o que dá para assistir em português ("Continuar assistindo" fica inteiro)
    const { items: featured } = useWatchable(home.featured, BANNER_SIZE);
    const recommended = useWatchable(suggestions, ROW_SIZE);
    const movies = useWatchable(home.movies, ROW_SIZE);
    const series = useWatchable(home.series, ROW_SIZE);
    const animes = useWatchable(home.animes, ROW_SIZE);
    const rows = React.useMemo(() => [
        { id: 'movies', title: kids ? HOME_TEXT.kidsMovies : HOME_TEXT.movies, items: movies.items },
        { id: 'series', title: kids ? HOME_TEXT.kidsSeries : HOME_TEXT.series, items: series.items },
        { id: 'animes', title: HOME_TEXT.animes, items: animes.items },
    ].filter((row) => row.items.length > 0), [kids, movies.items, series.items, animes.items]);
    const showStreamingServerWarning = React.useMemo(() => {
        // MyStream: o servidor vem embutido no app da TV; sem ele o AutoSource usa HTTP/debrid.
        // O aviso (com link para instalar o servidor do Stremio) não faz sentido aqui.
        return SHOW_SERVER_WARNING && streamingServer.settings !== null && streamingServer.settings.type === 'Err' && (
            isNaN(profile.settings.streamingServerWarningDismissed.getTime()) ||
            profile.settings.streamingServerWarningDismissed.getTime() < Date.now());
    }, [profile.settings, streamingServer.settings]);
    const scrollContainerRef = React.useRef(null);
    useRowNavigation(scrollContainerRef);
    // com o foco no banner, mostra o topo inteiro
    const onBannerFocus = React.useCallback(() => {
        if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
    }, []);
    return (
        <div className={styles['board-container']}>
            <EventModal />
            <RemoteNotification catalogs={board.catalogs} watching={continueWatchingPreview.items} />
            <MainNavBars className={styles['board-content-container']} route={'board'}>
                <div ref={scrollContainerRef} className={styles['board-content']}>
                    <Banner className={styles['board-banner']} slides={featured} onFocus={onBannerFocus} />
                    {
                        recommended.items.length > 0 ?
                            <MetaRow
                                className={classnames(styles['board-row'], styles['board-row-poster'], 'animation-fade-in')}
                                title={HOME_TEXT.recommended}
                                catalog={recommended}
                                itemComponent={MetaItem}
                                notifications={notifications}
                            />
                            :
                            null
                    }
                    {
                        continueWatchingPreview.items.length > 0 ?
                            <MetaRow
                                className={classnames(styles['board-row'], styles['continue-watching-row'], 'animation-fade-in')}
                                title={t.string('BOARD_CONTINUE_WATCHING')}
                                catalog={continueWatchingPreview}
                                itemComponent={ContinueWatchingItem}
                                notifications={notifications}
                            />
                            :
                            null
                    }
                    {rows.map((row) => (
                        <MetaRow
                            key={row.id}
                            className={classnames(styles['board-row'], styles['board-row-poster'], 'animation-fade-in')}
                            title={row.title}
                            catalog={row}
                            itemComponent={MetaItem}
                            notifications={notifications}
                        />
                    ))}
                </div>
            </MainNavBars>
            {
                showStreamingServerWarning ?
                    <StreamingServerWarning className={styles['board-warning-container']} />
                    :
                    null
            }
        </div>
    );
};

const BoardFallback = () => (
    <div className={styles['board-container']}>
        <MainNavBars className={styles['board-content-container']} route={'board'} />
    </div>
);

module.exports = withCoreSuspender(Board, BoardFallback);
