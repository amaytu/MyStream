// Copyright (C) 2017-2026 Smart code 203358507

import React, { memo, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import useMediaQuery from 'stremio/common/useMediaQuery';
import screenSizes from 'stremio/common/screen-sizes.less';
import EpisodePicker from '../EpisodePicker';
import Message from '../Message';
import Panel from '../Panel';
import Placeholder from '../Placeholder';
import { DATE_FORMAT, getMinutesLeft, parseDate } from '../format';
import SeasonPicker from './SeasonPicker';
import VideoRow from './Video';
import useScrollMemory from './useScrollMemory';
import useSeasons from 'stremio/common/useSeasons';
import type { ScrollMemory } from './useScrollMemory';
import styles from './Videos.less';

export type { ScrollMemory };

type Props = {
    hidden: boolean,
    hideSpoilers: boolean,
    openEpisode: (href: string) => void,
    metaItem: MetaItemMetaDetails | null,
    error: boolean,
    libraryItem: LibraryItem | null,
    season: number | null,
    onSeasonSelect: (season: number) => void,
    onMarkVideoWatched: (video: Pick<Video, 'id' | 'released'>, watched: boolean) => void,
    onMarkSeasonWatched: (season: number, watched: boolean) => void,
    onEpisodeSearch: (season: number, episode: number) => void,
    scrollMemoryRef: React.MutableRefObject<ScrollMemory | null>,
};

const NO_VIDEOS: Video[] = [];

const Videos = ({
    hidden,
    hideSpoilers,
    openEpisode,
    metaItem,
    error,
    libraryItem,
    season,
    onSeasonSelect,
    onMarkVideoWatched,
    onMarkSeasonWatched,
    onEpisodeSearch,
    scrollMemoryRef,
}: Props) => {
    const { t, i18n } = useTranslation();
    const isMobile = useMediaQuery(`(max-width: ${screenSizes.xxsmall})`);
    const search = ''; // MyStream: sem busca de episódio
    const listRef = useRef<HTMLDivElement>(null);

    const { seasons, selectedSeason, videos, options } = useSeasons(metaItem?.videos ?? NO_VIDEOS, season, libraryItem);

    const datedVideos = useMemo(() => {
        const formatter = new Intl.DateTimeFormat(i18n.language, DATE_FORMAT);
        return videos.map((video) => {
            const released = parseDate(video.released);
            return { video, releasedLabel: released && formatter.format(released) };
        });
    }, [videos, i18n.language]);

    const filteredVideos = useMemo(() => {
        const query = search.toLowerCase();
        return query.length === 0 ?
            datedVideos
            :
            datedVideos.filter(({ video, releasedLabel }) => {
                return video.title?.toLowerCase().includes(query) ||
                    releasedLabel?.toLowerCase().includes(query);
            });
    }, [datedVideos, search]);

    const seasonWatched = useMemo(() => videos.every((video) => video.watched), [videos]);

    const ready = metaItem !== null && !error && videos.length > 0;

    // MyStream: a lista abre focada no episódio em andamento (ou no 1º não assistido), para o OK
    // do controle já fazer sentido. Só se nada estiver focado (não rouba o foco do usuário).
    const focusVideoId = useMemo(() => {
        const current = libraryItem?.state.video_id;
        if (typeof current === 'string' && videos.some((video) => video.id === current)) return current;
        return (videos.find((video) => !video.watched) ?? videos[0])?.id ?? null;
    }, [videos, libraryItem]);
    useEffect(() => {
        if (!ready || hidden || focusVideoId === null || listRef.current === null) return;
        const active = document.activeElement as HTMLElement | null;
        const lost = active === null || active === document.body || active.getClientRects().length === 0;
        if (!lost) return;
        const row = Array.from(listRef.current.querySelectorAll<HTMLElement>('[data-video-id]'))
            .find((element) => element.dataset.videoId === focusVideoId);
        row?.focus({ preventScroll: true });
        row?.scrollIntoView({ block: 'center', inline: 'nearest' });
    }, [ready, hidden, focusVideoId]);
    const onSelectVideo = useScrollMemory(listRef, scrollMemoryRef, `${metaItem?.id}:${selectedSeason}`, ready && !hidden);

    if (metaItem === null && !error) {
        return (
            <Panel ariaLabel={t('VIDEOS')} header={<Placeholder variant={'control'} />} hidden={hidden}>
                <Placeholder variant={'videos'} />
            </Panel>
        );
    }

    if (!ready) {
        return (
            <Panel ariaLabel={t('VIDEOS')} hidden={hidden}>
                <EpisodePicker seriesId={metaItem?.id ?? ''} onSubmit={onEpisodeSearch} />
                <Message label={t('ERR_NO_VIDEOS_FOR_META')} />
            </Panel>
        );
    }

    return (
        <Panel
            ariaLabel={t('VIDEOS')}
            header={
                seasons.length > 1 && !hidden ?
                    <SeasonPicker
                        options={options}
                        value={selectedSeason}
                        size={isMobile ? 'large' : 'medium'}
                        onSelect={onSeasonSelect}
                    />
                    :
                    options.length === 1 ?
                        <div className={styles['season']}>{options[0].label}</div>
                        :
                        null
            }
            resetKey={`${metaItem.id}:${selectedSeason}`}
            hidden={hidden}
            navColumn={'episodes'}
        >
            {/* MyStream: sem busca de episódio (abria o teclado do sistema) e sem o botão de
                notificações; na série só ficam a temporada e os episódios. */}
            <div ref={listRef} className={styles['list']}>
                {
                    filteredVideos.map(({ video, releasedLabel }) => (
                        <VideoRow
                            key={video.id}
                            video={video}
                            releasedLabel={releasedLabel}
                            hideSpoilers={hideSpoilers}
                            openEpisode={openEpisode}
                            selected={video.id === libraryItem?.state.video_id}
                            seasonWatched={seasonWatched}
                            minutesLeft={getMinutesLeft(libraryItem, video.id)}
                            onSelect={onSelectVideo}
                            onMarkVideoWatched={onMarkVideoWatched}
                            onMarkSeasonWatched={onMarkSeasonWatched}
                        />
                    ))
                }
            </div>
            {
                filteredVideos.length === 0 ?
                    <Message label={t('SEARCH_NO_RESULTS')} />
                    :
                    null
            }
        </Panel>
    );
};

export default memo(Videos, (previous, next) => previous.hidden && next.hidden);
