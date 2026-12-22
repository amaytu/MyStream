// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Fileira da Busca só com o que dá para assistir em português.

import React, { useEffect, useMemo } from 'react';
import CONSTANTS from 'stremio/common/CONSTANTS';
import { MetaItem, MetaRow } from 'stremio/components';
import MetaRowPlaceholder from 'stremio/components/MetaRow/MetaRowPlaceholder';
import useWatchable from 'stremio/services/Watchable';

type Item = { id: string, type: string, posterShape: string };
type Catalog = { content: { type: 'Ready', content: Item[] }, deepLinks?: object };

type Props = {
    index: number,
    className: string,
    placeholderClassName: string,
    title: string,
    catalog: Catalog,
    // a busca avisa "nada encontrado" quando todas as fileiras terminam vazias
    onEmpty: (index: number, empty: boolean) => void,
};

const SearchRow = ({ index, className, placeholderClassName, title, catalog, onEmpty }: Props) => {
    const { items, pending } = useWatchable(catalog.content.content, CONSTANTS.CATALOG_PREVIEW_SIZE);
    const filtered = useMemo(() => ({ ...catalog, content: { ...catalog.content, content: items } }), [catalog, items]);
    const empty = items.length === 0 && !pending;
    useEffect(() => {
        onEmpty(index, empty);
        return () => onEmpty(index, false);
    }, [index, empty, onEmpty]);
    if (empty) return null;
    if (items.length === 0) return <MetaRowPlaceholder className={placeholderClassName} title={title} deepLinks={catalog.deepLinks} />;
    return <MetaRow className={className} catalog={{ ...filtered, items }} itemComponent={MetaItem} />;
};

export default SearchRow;
