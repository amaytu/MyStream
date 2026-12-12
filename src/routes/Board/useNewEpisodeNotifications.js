// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Avisos de episódio novo do core mais os das séries que estão só no Continuar assistindo
// (services/NewEpisodes/continueWatching). Refaz a conta quando o Continuar assistindo muda (ex.:
// depois de assistir), o que é barato: os episódios de cada série ficam guardados por 6 h.

const React = require('react');
const { loadContinueWatchingNotifications, mergeNotifications } = require('stremio/services/NewEpisodes/continueWatching');

const keyOf = (items) => (Array.isArray(items) ? items : [])
    .map((item) => [item._id, item.state ? item.state.videoId || item.state.video_id || '' : '', item.progress || 0].join('|'))
    .join(',');

const useNewEpisodeNotifications = (continueWatchingItems, notifications) => {
    const [extra, setExtra] = React.useState({});
    const itemsRef = React.useRef(continueWatchingItems);
    itemsRef.current = continueWatchingItems;
    const key = keyOf(continueWatchingItems);
    React.useEffect(() => {
        let cancelled = false;
        loadContinueWatchingNotifications(itemsRef.current)
            .then((found) => {
                if (!cancelled) setExtra((previous) => (JSON.stringify(previous) === JSON.stringify(found) ? previous : found));
            })
            .catch(() => {
                // sem rede: fica só o que o core avisa
            });
        return () => {
            cancelled = true;
        };
    }, [key]);
    return React.useMemo(() => mergeNotifications(notifications, extra), [notifications, extra]);
};

module.exports = useNewEpisodeNotifications;
