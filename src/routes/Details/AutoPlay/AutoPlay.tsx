// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { useCallback, useEffect, useRef } from 'react';
import { useGoBack } from 'stremio-router';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { useProfile } from 'stremio/common';
import { getEpisodeLabel } from '../format';
import Panel from '../Panel';
import useEpisodeNavigation from '../useEpisodeNavigation';
import useStreamPlay from '../Streams/useStreamPlay';
import AudioToggle from './AudioToggle';
import useAutoSource from './useAutoSource';
import type { Audio, RankedStream } from './useAutoSource';
import strings from './strings';
import styles from './AutoPlay.less';

type Props = {
    streams: MetaDetails['streams'],
    video: Video | null,
    canMarkWatched: boolean,
    audio: Audio,
    onAudioSelect: (audio: Audio) => void,
};

const describe = (item: RankedStream, audio: Audio) => {
    const quality = item.resolution === null ? null : item.resolution >= 2160 ? '4K' : `${item.resolution}p`;
    return [quality, strings[audio]].filter((part) => part !== null).join(' · ');
};

const AutoPlay = ({ streams, video, canMarkWatched, audio, onAudioSelect }: Props) => {
    const profile = useProfile();
    const goBack = useGoBack();
    const { openVideos } = useEpisodeNavigation();
    const { status, best, fallbacks, needsServer } = useAutoSource(streams, audio);
    const { href, target, download, play } = useStreamPlay(best?.stream ?? null, profile.settings.playerType, {
        videoId: video?.id,
        videoReleased: video?.released,
        canMarkWatched,
    });
    const playRef = useRef<HTMLElement>(null);
    const other: Audio = audio === 'dub' ? 'sub' : 'dub';
    const canPlay = best !== null && typeof href === 'string';

    // Foco inicial previsível: quando a primeira fonte aparece, o OK do controle já toca.
    const focusedRef = useRef(false);
    useEffect(() => {
        if (canPlay && !focusedRef.current && (document.activeElement === null || document.activeElement === document.body)) {
            focusedRef.current = true;
            playRef.current?.focus();
        }
    }, [canPlay]);

    const onEpisodes = useCallback(() => {
        if (video !== null && typeof video.deepLinks.metaDetailsVideos === 'string') {
            openVideos(video);
        } else {
            goBack();
        }
    }, [video, openVideos, goBack]);

    const episode = video !== null ? getEpisodeLabel(video) : null;
    const heading = episode !== null ?
        [episode, video?.title].filter((part) => typeof part === 'string' && part.length > 0).join(' · ')
        :
        null;

    const header = heading !== null ?
        <div className={styles['title-row']}>
            <Button className={styles['back-button']} aria-label={strings.episodes} onClick={onEpisodes}>
                <Icon className={styles['back-icon']} name={'chevron-back'} />
            </Button>
            <div className={styles['title']} title={heading}>{heading}</div>
        </div>
        :
        null;

    let message: React.ReactNode = null;
    if (status === 'no-addons') {
        message = <p className={styles['message']}>{strings.noAddons}</p>;
    } else if (status === 'empty') {
        message = (
            <div className={styles['message']}>
                <p>{strings.empty[audio]}</p>
                {needsServer ? <p className={styles['hint']}>{strings.needsServer}</p> : null}
                <Button className={styles['secondary-button']} onClick={() => onAudioSelect(other)}>
                    {strings.tryOther[other]}
                </Button>
            </div>
        );
    }

    return (
        <Panel className={styles['auto-play']} ariaLabel={strings.watch} header={header}>
            <div className={styles['body']}>
                <AudioToggle value={audio} onSelect={onAudioSelect} />
                {
                    message ?? (
                        <React.Fragment>
                            <Button
                                ref={playRef}
                                className={styles['play-button']}
                                title={strings.watch}
                                href={canPlay ? href ?? undefined : undefined}
                                target={target}
                                download={download}
                                disabled={!canPlay}
                                onClick={canPlay ? play : undefined}
                            >
                                <Icon className={styles['play-icon']} name={'play'} />
                                <span className={styles['play-label']}>{strings.watch}</span>
                            </Button>
                            <p className={styles['status']} role={'status'}>
                                {
                                    best !== null ?
                                        describe(best, audio)
                                        :
                                        strings.searching
                                }
                            </p>
                            {
                                status === 'ready' && fallbacks.length > 0 ?
                                    <p className={styles['hint']}>{strings.alternatives(Math.min(fallbacks.length, 5))}</p>
                                    :
                                    status === 'searching' && best !== null ?
                                        <p className={styles['hint']}>{strings.searching}</p>
                                        :
                                        null
                            }
                        </React.Fragment>
                    )
                }
            </div>
        </Panel>
    );
};

export default AutoPlay;
