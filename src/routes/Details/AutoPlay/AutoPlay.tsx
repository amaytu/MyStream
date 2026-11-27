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
import useAutoSource from './useAutoSource';
import type { Audio, AutoSourceState } from './useAutoSource';
import Spinner from 'stremio/components/Spinner';
import strings from './strings';
import styles from './AutoPlay.less';

type Props = {
    streams: MetaDetails['streams'],
    video: Video | null,
    canMarkWatched: boolean,
    // áudio preferido: o botão dele vem primeiro e recebe o foco
    audio: Audio,
    onAudioSelect: (audio: Audio) => void,
};

type ChoiceProps = {
    audio: Audio,
    source: AutoSourceState,
    video: Video | null,
    canMarkWatched: boolean,
    autoFocus: boolean,
    onChoose: (audio: Audio) => void,
};

// Um botão "Assistir dublado" / "Assistir legendado". A fonte é escolhida pelo AutoSource
// (qualidade que a TV aproveita + velocidade medida na hora); o usuário nunca vê addons.
const PlayChoice = ({ audio, source, video, canMarkWatched, autoFocus, onChoose }: ChoiceProps) => {
    const profile = useProfile();
    const { best } = source;
    const { href, target, download, play } = useStreamPlay(best?.stream ?? null, profile.settings.playerType, {
        videoId: video?.id,
        videoReleased: video?.released,
        canMarkWatched,
    });
    const ref = useRef<HTMLElement>(null);
    const canPlay = best !== null && typeof href === 'string';

    // Foco inicial previsível: quando a fonte aparece, o OK do controle já toca.
    const focusedRef = useRef(false);
    useEffect(() => {
        if (autoFocus && canPlay && !focusedRef.current && (document.activeElement === null || document.activeElement === document.body)) {
            focusedRef.current = true;
            ref.current?.focus();
        }
    }, [autoFocus, canPlay]);

    const onClick = useCallback(() => {
        onChoose(audio);
        play();
    }, [audio, onChoose, play]);

    return (
        <Button
            ref={ref}
            className={styles['play-button']}
            title={strings.watchAudio[audio]}
            href={canPlay ? href ?? undefined : undefined}
            target={target}
            download={download}
            disabled={!canPlay}
            onClick={canPlay ? onClick : undefined}
        >
            {/* procurando a fonte: loading circular no lugar do ícone de play */}
            {canPlay ? <Icon className={styles['play-icon']} name={'play'} /> : <Spinner className={styles['play-spinner']} size={'small'} label={strings.searching} />}
            <span className={styles['play-label']}>{strings.watchAudio[audio]}</span>
        </Button>
    );
};

const AutoPlay = ({ streams, video, canMarkWatched, audio, onAudioSelect }: Props) => {
    const goBack = useGoBack();
    const { openVideos } = useEpisodeNavigation();
    const dub = useAutoSource(streams, 'dub');
    const sub = useAutoSource(streams, 'sub');
    const sources: Record<Audio, AutoSourceState> = { dub, sub };
    const complete = dub.complete;
    const available = dub.available;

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

    // Ordem: o áudio preferido primeiro. Some o botão de uma versão que não existe; enquanto
    // os addons ainda respondem, mostra os dois ("Procurando…") para nada pular de lugar.
    const order: Audio[] = audio === 'dub' ? ['dub', 'sub'] : ['sub', 'dub'];
    const visible = order.filter((option) => available[option] || !complete);
    const first = visible[0];

    let body: React.ReactNode;
    if (dub.status === 'no-addons') {
        body = <p className={styles['message']}>{strings.noAddons}</p>;
    } else if (visible.length === 0) {
        body = (
            <div className={styles['message']}>
                <p>{strings.nothing}</p>
                {dub.needsServer ? <p className={styles['hint']}>{strings.needsServer}</p> : null}
            </div>
        );
    } else {
        body = visible.map((option) => (
            <PlayChoice
                key={option}
                audio={option}
                source={sources[option]}
                video={video}
                canMarkWatched={canMarkWatched}
                autoFocus={option === first}
                onChoose={onAudioSelect}
            />
        ));
    }

    return (
        <Panel className={styles['auto-play']} ariaLabel={strings.watch} header={header}>
            <div className={styles['body']} role={'group'}>
                {body}
            </div>
        </Panel>
    );
};

export default AutoPlay;
