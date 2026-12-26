// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const { useCore } = require('stremio/core');
const LibItem = require('stremio/components/LibItem');
const { default: EpisodeStill } = require('./EpisodeStill');
const episodeStill = require('./stillFor');

const ContinueWatchingItem = ({ _id, notifications, ...props }) => {
    const core = useCore();

    const onDismissClick = React.useCallback((event) => {
        event.preventDefault();
        if (typeof _id === 'string') {
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'RewindLibraryItem',
                    args: _id
                }
            });
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'DismissNotificationItem',
                    args: _id
                }
            });
        }
    }, [_id, core.transport]);

    // MyStream: com foco, o cartão mostra a cena do episódio em que parou
    const { deepLinks, poster, posterShape } = props;
    const artwork = React.useMemo(() => {
        const still = episodeStill(deepLinks);
        return {
            src: poster,
            shape: posterShape,
            changeCursor: true,
            overlay: still !== null ? <EpisodeStill label={still.label} src={still.src} /> : null,
        };
    }, [deepLinks, poster, posterShape]);

    return (
        <LibItem
            {...props}
            poster={artwork}
            _id={_id}
            actionMenu={true}
            notifications={notifications}
            onDismissClick={onDismissClick}
        />
    );
};

ContinueWatchingItem.propTypes = {
    _id: PropTypes.string,
    notifications: PropTypes.object,
    poster: PropTypes.string,
    posterShape: PropTypes.string,
    deepLinks: PropTypes.shape({
        metaDetailsVideos: PropTypes.string,
        metaDetailsStreams: PropTypes.string,
        player: PropTypes.string
    }),
};

module.exports = ContinueWatchingItem;
