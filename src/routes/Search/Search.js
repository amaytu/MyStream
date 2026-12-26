// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const classnames = require('classnames');
const useTranslate = require('stremio/common/useTranslate');
const { default: useVisibleCatalogs } = require('stremio/common/useVisibleCatalogs');
const { withCoreSuspender } = require('stremio/common');
const { Image, MainNavBars, MetaRow } = require('stremio/components');
const useSearch = require('./useSearch');
const styles = require('./styles');
const { useSearchParams } = require('react-router-dom');
const { default: TvKeyboard } = require('./TvKeyboard');
const { default: SearchRow } = require('./SearchRow');
const { isKidsProfile } = require('stremio/services/Kids');
const { default: useRowNavigation } = require('stremio/common/useRowNavigation');

const SEARCH_HINT = 'Digite o nome de um filme, série ou ator.';
const NOTHING_TO_WATCH = 'Nada dublado nem legendado em português com esse nome.';
const NOTHING_FOR_KIDS = 'Nada para o perfil infantil com esse nome.';

const Search = () => {
    const [queryParams, setQueryParams] = useSearchParams();
    const t = useTranslate();
    const [kids] = React.useState(() => isKidsProfile());
    // MyStream: teclado da TV escreve direto na URL (replace: não enche o histórico do Voltar)
    const onKeyboardSearch = React.useCallback((text) => {
        setQueryParams(text.length > 0 ? { search: text } : {}, { replace: true });
    }, [setQueryParams]);
    const [search, loadSearchRows] = useSearch(queryParams);
    const query = React.useMemo(() => {
        return search.selected !== null ?
            search.selected.extra.reduceRight((query, [name, value]) => {
                if (name === 'search') {
                    return value;
                }

                return query;
            }, null)
            :
            null;
    }, [search.selected]);
    const { catalogRows, scrollContainerRef, onScroll } = useVisibleCatalogs({
        catalogs: search.catalogs,
        loadRange: loadSearchRows,
    });
    useRowNavigation(scrollContainerRef);
    // MyStream: só aparece o que dá para assistir em português; fileira sem nada some
    const [emptyRows, setEmptyRows] = React.useState(() => new Set());
    const onEmptyRow = React.useCallback((index, empty) => setEmptyRows((rows) => {
        if (rows.has(index) === empty) return rows;
        const next = new Set(rows);
        if (empty) next.add(index);
        else next.delete(index);
        return next;
    }), []);
    const nothingToWatch = catalogRows.length > 0 && catalogRows.every(({ catalog, index }) => catalog.content?.type === 'Ready' && emptyRows.has(index));
    return (
        <MainNavBars className={styles['search-container']} route={'search'} query={query}>
            <div className={styles['search-layout']}>
                <TvKeyboard className={styles['tv-keyboard']} query={query} onSearch={onKeyboardSearch} />
                <div ref={scrollContainerRef} className={styles['search-content']} onScroll={onScroll} data-nav-column={'results'}>
                    {
                        query === null ?
                            <div className={classnames(styles['search-hints-wrapper'], 'animation-fade-in')}>
                                <div className={styles['search-hints-title']}>{SEARCH_HINT}</div>
                            </div>
                            :
                            search.catalogs.length === 0 ?
                                <div className={styles['message-container']}>
                                    <Image
                                        className={styles['image']}
                                        src={require('/assets/images/empty.png')}
                                        alt={' '}
                                    />
                                    <div className={styles['message-label']}>{ t.string('STREMIO_TV_SEARCH_NO_ADDONS') }</div>
                                </div>
                                :
                                catalogRows.map(({ catalog, index }) => {
                                    switch (catalog.content?.type) {
                                        case 'Ready': {
                                            return (
                                                <SearchRow
                                                    key={index}
                                                    index={index}
                                                    className={classnames(styles['search-row'], styles[`search-row-${catalog.content.content[0].posterShape}`], 'animation-fade-in')}
                                                    placeholderClassName={classnames(styles['search-row'], styles['search-row-poster'])}
                                                    title={t.catalogTitle(catalog)}
                                                    catalog={catalog}
                                                    onEmpty={onEmptyRow}
                                                />
                                            );
                                        }
                                        case 'Err': {
                                            if (catalog.content.content !== 'EmptyContent') {
                                                return (
                                                    <MetaRow
                                                        key={index}
                                                        className={classnames(styles['search-row'], 'animation-fade-in')}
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
                                                    className={classnames(styles['search-row'], styles['search-row-poster'], 'animation-fade-in')}
                                                    catalog={catalog}
                                                    title={t.catalogTitle(catalog)}
                                                />
                                            );
                                        }
                                    }
                                })
                    }
                    {
                        query !== null && nothingToWatch ?
                            <div className={classnames(styles['search-hints-wrapper'], 'animation-fade-in')}>
                                <div className={styles['search-hints-title']}>{kids ? NOTHING_FOR_KIDS : NOTHING_TO_WATCH}</div>
                            </div>
                            :
                            null
                    }
                </div>
            </div>
        </MainNavBars>
    );
};

const SearchFallback = () => {
    const [queryParams] = useSearchParams();
    return <MainNavBars className={styles['search-container']} route={'search'} query={queryParams.get('search') ?? queryParams.get('query')} />;
};

module.exports = withCoreSuspender(Search, SearchFallback);
