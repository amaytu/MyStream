// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useModelState } = require('stremio/common');
const { keepInContinueWatching } = require('stremio/services/WatchLater');

const useContinueWatchingPreview = () => {
    const preview = useModelState({ model: 'continue_watching_preview' });
    // MyStream: filme que chegou aos créditos já conta como assistido
    return React.useMemo(() => ({
        ...preview,
        items: Array.isArray(preview.items) ? preview.items.filter(keepInContinueWatching) : [],
    }), [preview]);
};

module.exports = useContinueWatchingPreview;
