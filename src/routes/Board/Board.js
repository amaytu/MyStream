// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const classnames = require('classnames');
const useTranslate = require('stremio/common/useTranslate');
const { default: useVisibleCatalogs } = require('stremio/common/useVisibleCatalogs');
const { useStreamingServer, useNotifications, withCoreSuspender, useProfile } = require('stremio/common');
const { ContinueWatchingItem, EventModal, LiveTvContinueWatchingItem, MainNavBars, MetaItem, MetaRow } = require('stremio/components');
const useBoard = require('./useBoard');
const useContinueWatchingPreview = require('./useContinueWatchingPreview');
const { default: useLiveTvContinueWatching } = require('./useLiveTvContinueWatching');
const { Placeholder: SpotlightPlaceholder } = require('./Spotlight');
const { FollowingHero } = require('./FocusHero');
const { default: useScrolledPast } = require('./Spotlight/useScrolledPast');
const { default: useRowNavigation } = require('stremio/common/useRowNavigation');
const styles = require('./styles');
const { default: StreamingServerWarning } = require('./StreamingServerWarning');
const { default: RemoteNotification } = require('stremio/components/RemoteNotification');
const { useNewEpisodes, useBecauseYouWatched } = require('./useHomeRows');

// MyStream: fileiras próprias do Início
const HOME_TEXT = {
    newEpisodes: 'Novos episódios',
    becauseYouWatched: (name) => `Porque você assistiu ${name}`,
};

const THRESHOLD = 5;
const SHOW_SERVER_WARNING = false;

const Board = () => {
    const t = useTranslate();
    const streamingServer = useStreamingServer();
    const continueWatchingPreview = useContinueWatchingPreview();
    const liveTvContinueWatching = useLiveTvContinueWatching();
    const [board, loadBoardRows] = useBoard();
    const notifications = useNotifications();
    const profile = useProfile();
    const newEpisodes = useNewEpisodes(notifications);
    const becauseYouWatched = useBecauseYouWatched(continueWatchingPreview.items);
    const liveTvCatalog = React.useMemo(() => ({
        items: (Array.isArray(liveTvContinueWatching.items) ? liveTvContinueWatching.items : [])
            .map((item) => ({ ...item, posterShape: 'landscape' })),
    }), [liveTvContinueWatching.items]);
    const spotlightItems = board.spotlight?.type === 'Ready' ? board.spotlight.content : [];
    const spotlightVisible = spotlightItems.length > 0 || board.spotlight?.type === 'Loading';
    const boardCatalogsOffset =
        (spotlightVisible ? 1 : 0) +
        (continueWatchingPreview.items.length > 0 ? 1 : 0) +
        (newEpisodes.items.length > 0 ? 1 : 0) +
        becauseYouWatched.length +
        (liveTvCatalog.items.length > 0 ? 1 : 0);
    const showStreamingServerWarning = React.useMemo(() => {
        // MyStream: o servidor vem embutido no app da TV; sem ele o AutoSource usa HTTP/debrid.
        // O aviso (com link para instalar o servidor do Stremio) não faz sentido aqui.
        return SHOW_SERVER_WARNING && streamingServer.settings !== null && streamingServer.settings.type === 'Err' && (
            isNaN(profile.settings.streamingServerWarningDismissed.getTime()) ||
            profile.settings.streamingServerWarningDismissed.getTime() < Date.now());
    }, [profile.settings, streamingServer.settings]);
    const { catalogRows, scrollContainerRef, onScroll } = useVisibleCatalogs({
        catalogs: board.catalogs,
        loadRange: loadBoardRows,
        leadingRows: boardCatalogsOffset,
        preloadRows: THRESHOLD,
    });
    // MyStream: hero Cinema segue o cartão em foco (sem carrossel automático)
    const heroItems = React.useMemo(() => {
        const fromCatalogs = board.catalogs.flatMap((catalog) => catalog.content?.type === 'Ready' ? catalog.content.content : []);
        return [...spotlightItems, ...fromCatalogs];
    }, [spotlightItems, board.catalogs]);
    useRowNavigation(scrollContainerRef);
    const heroItem = heroItems[0] ?? null;
    // com o foco no hero, mostra ele inteiro (o navegador só rola o mínimo para o botão aparecer)
    const onHeroFocus = React.useCallback(() => {
        if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
    }, []);
    const spotlightSentinelRef = React.useRef(null);
    const scrolledPastHero = useScrolledPast(spotlightSentinelRef, scrollContainerRef, heroItem !== null);
    // MyStream: a barra fica sólida assim que a página sai do topo. Antes disso o hero
    // aparecia por trás da barra (o "Assistir" ficava atrás da logo).
    const [scrolledFromTop, setScrolledFromTop] = React.useState(false);
    React.useEffect(() => {
        const container = scrollContainerRef.current;
        if (!container) return;
        const update = () => setScrolledFromTop(container.scrollTop > 8);
        container.addEventListener('scroll', update, { passive: true });
        return () => container.removeEventListener('scroll', update);
    }, [scrollContainerRef]);
    const scrolledPastSpotlight = scrolledPastHero || scrolledFromTop;
    return (
        <div className={styles['board-container']}>
            <EventModal />
            <RemoteNotification catalogs={board.catalogs} watching={continueWatchingPreview.items} />
            <MainNavBars className={classnames(styles['board-content-container'], { [styles['with-spotlight']]: spotlightVisible || heroItem !== null, [styles['scrolled']]: scrolledPastSpotlight })} route={'board'}>
                <div ref={scrollContainerRef} className={styles['board-content']} onScroll={onScroll}>
                    {
                        heroItem !== null ?
                            <FollowingHero
                                className={styles['board-spotlight']}
                                containerRef={scrollContainerRef}
                                items={heroItems}
                                onFocus={onHeroFocus}
                            />
                            :
                            spotlightVisible ?
                                <SpotlightPlaceholder className={styles['board-spotlight']} />
                                :
                                null
                    }
                    {heroItem !== null ? <div ref={spotlightSentinelRef} className={styles['hero-sentinel']} /> : null}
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
                    {
                        newEpisodes.items.length > 0 ?
                            <MetaRow
                                className={classnames(styles['board-row'], styles['board-row-poster'], 'animation-fade-in')}
                                title={HOME_TEXT.newEpisodes}
                                catalog={newEpisodes}
                                itemComponent={MetaItem}
                            />
                            :
                            null
                    }
                    {becauseYouWatched.map(({ seed, items }) => (
                        <MetaRow
                            key={seed.id}
                            className={classnames(styles['board-row'], styles['board-row-poster'], 'animation-fade-in')}
                            title={HOME_TEXT.becauseYouWatched(seed.name)}
                            catalog={{ items }}
                            itemComponent={MetaItem}
                        />
                    ))}
                    {
                        liveTvCatalog.items.length > 0 ?
                            <MetaRow
                                className={classnames(styles['board-row'], styles['board-row-landscape'], 'animation-fade-in')}
                                title={t.string('BOARD_CONTINUE_WATCHING_LIVE')}
                                catalog={liveTvCatalog}
                                itemComponent={LiveTvContinueWatchingItem}
                                notifications={notifications}
                            />
                            :
                            null
                    }
                    {catalogRows.map(({ catalog, index }) => {
                        switch (catalog.content?.type) {
                            case 'Ready': {
                                return (
                                    <MetaRow
                                        key={index}
                                        className={classnames(styles['board-row'], styles[`board-row-${catalog.content.content[0].posterShape}`], 'animation-fade-in')}
                                        catalog={catalog}
                                        itemComponent={MetaItem}
                                        infinite={true}
                                    />
                                );
                            }
                            case 'Err': {
                                if (catalog.content.content !== 'EmptyContent') {
                                    return (
                                        <MetaRow
                                            key={index}
                                            className={classnames(styles['board-row'], 'animation-fade-in')}
                                            catalog={catalog}
                                            message={catalog.content.content}
                                        />
                                    );
                                }
                                return null;
                            }
                            default: {
                                return (
                                    <MetaRow.Placeholder
                                        key={index}
                                        className={classnames(styles['board-row'], styles['board-row-poster'], 'animation-fade-in')}
                                        catalog={catalog}
                                        title={t.catalogTitle(catalog)}
                                    />
                                );
                            }
                        }
                    })}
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
