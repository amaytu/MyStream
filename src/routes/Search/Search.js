// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const classnames = require('classnames');
const useTranslate = require('stremio/common/useTranslate');
const { default: useVisibleCatalogs } = require('stremio/common/useVisibleCatalogs');
const { withCoreSuspender } = require('stremio/common');
const { Image, MainNavBars, MetaItem, MetaRow } = require('stremio/components');
const useSearch = require('./useSearch');
const styles = require('./styles');
const { useSearchParams } = require('react-router-dom');
const { default: TvKeyboard } = require('./TvKeyboard');
const { default: useRowNavigation } = require('stremio/common/useRowNavigation');

const SEARCH_HINT = 'Digite o nome de um filme, série ou ator.';

const Search = () => {
    const [queryParams, setQueryParams] = useSearchParams();
    const t = useTranslate();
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
                                                <MetaRow
                                                    key={index}
                                                    className={classnames(styles['search-row'], styles[`search-row-${catalog.content.content[0].posterShape}`], 'animation-fade-in')}
                                                    catalog={catalog}
                                                    itemComponent={MetaItem}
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
