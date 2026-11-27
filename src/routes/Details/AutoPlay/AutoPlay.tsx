// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useGoBack } from 'stremio-router';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { useProfile } from 'stremio/common';
import useStreamingServer from 'stremio/common/useStreamingServer';
import { prewarmTorrent, rememberFallbacks } from 'stremio/services/AutoSource';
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
    // série/anime com Dublado/Legendado já escolhido: toca sozinho assim que achar a fonte
    autoStart?: boolean,
};

// Começo automático: espera a lista final (todos os addons + medição). Se algum addon demora,
// não segura o usuário: depois deste tempo com uma fonte boa em mãos, já começa com ela.
const PROVISIONAL_WAIT_MS = 2500;

type ChoiceProps = {
    audio: Audio,
    source: AutoSourceState,
    video: Video | null,
    canMarkWatched: boolean,
    autoFocus: boolean,
    // o áudio preferido: aquece o torrent dele antes do Play
    preferred: boolean,
    onChoose: (audio: Audio) => void,
};

// Fonte escolhida pelo AutoSource para um áudio + a ação de tocar (guarda a escolha e abre o player)
const useChoice = (audio: Audio, source: AutoSourceState, video: Video | null, canMarkWatched: boolean, onChoose: (audio: Audio) => void) => {
    const profile = useProfile();
    const { best } = source;
    const { href, target, download, play } = useStreamPlay(best?.stream ?? null, profile.settings.playerType, {
        videoId: video?.id,
        videoReleased: video?.released,
        canMarkWatched,
    });
    const canPlay = best !== null && typeof href === 'string';
    const choose = useCallback(() => {
        onChoose(audio);
        // fontes reserva: o player troca sozinho se esta falhar ou demorar para começar
        if (best !== null) rememberFallbacks(best.stream, source.fallbacks.map((item) => item.stream));
        play();
    }, [audio, onChoose, play, best, source.fallbacks]);
    return { href, target, download, canPlay, choose };
};

// Aquece o torrent mais provável: metadados + peers + começo do arquivo já prontos no Play.
const usePrewarm = (source: AutoSourceState, enabled: boolean) => {
    const streamingServer = useStreamingServer();
    const serverUrl = streamingServer.selected?.transportUrl ?? null;
    const stream = enabled && source.best !== null ? source.best.stream : null;
    useEffect(() => {
        if (stream !== null && serverUrl !== null) prewarmTorrent(stream, serverUrl);
    }, [stream, serverUrl]);
};

type StarterProps = {
    audio: Audio,
    source: AutoSourceState,
    video: Video | null,
    canMarkWatched: boolean,
    onChoose: (audio: Audio) => void,
};

// Início automático (série/anime com áudio já escolhido): sem botões, só "Começando…" e o player
// abre sozinho assim que a fonte está pronta.
const AutoStarter = ({ audio, source, video, canMarkWatched, onChoose }: StarterProps) => {
    const navigate = useNavigate();
    const goBack = useGoBack();
    const { href, canPlay, choose } = useChoice(audio, source, video, canMarkWatched, onChoose);

    // Voltar na tela de carregamento do player (antes de a fonte chegar): volta para onde estava
    useEffect(() => {
        const onClosed = (event: Event) => {
            const detail = (event as CustomEvent<{ cancelled?: boolean }>).detail;
            if (detail?.cancelled === true) goBack();
        };
        window.addEventListener('mystream-native-player', onClosed);
        return () => window.removeEventListener('mystream-native-player', onClosed);
    }, [goBack]);
    // aquece já a melhor fonte provisória: o player abre em seguida
    usePrewarm(source, true);

    const [graceOver, setGraceOver] = useState(false);
    useEffect(() => {
        if (!canPlay) return;
        const timer = setTimeout(() => setGraceOver(true), PROVISIONAL_WAIT_MS);
        return () => clearTimeout(timer);
    }, [canPlay]);
    const startedRef = useRef(false);
    useEffect(() => {
        if (!canPlay || startedRef.current || typeof href !== 'string') return;
        if (source.status !== 'ready' && !graceOver) return;
        startedRef.current = true;
        choose();
        // o player substitui esta tela no histórico: Voltar no player volta para onde o usuário estava
        navigate(href.startsWith('#') ? href.slice(1) : href, { replace: true });
    }, [canPlay, href, source.status, graceOver, choose, navigate]);

    return (
        <div className={styles['starting']} role={'status'}>
            <Spinner className={styles['starting-spinner']} size={'large'} label={strings.starting[audio]} />
            <p className={styles['starting-label']}>{strings.starting[audio]}</p>
            <p className={styles['hint']}>{strings.cancelHint}</p>
        </div>
    );
};

// Um botão "Assistir dublado" / "Assistir legendado". A fonte é escolhida pelo AutoSource
// (qualidade que a TV aproveita + velocidade medida na hora); o usuário nunca vê addons.
const PlayChoice = ({ audio, source, video, canMarkWatched, autoFocus, preferred, onChoose }: ChoiceProps) => {
    const { href, target, download, canPlay, choose } = useChoice(audio, source, video, canMarkWatched, onChoose);
    const ref = useRef<HTMLElement>(null);
    // aquece enquanto o usuário decide (só a lista final do áudio preferido)
    usePrewarm(source, preferred && source.status === 'ready');

    // Foco inicial previsível: quando a fonte aparece, o OK do controle já toca.
    const focusedRef = useRef(false);
    useEffect(() => {
        if (autoFocus && canPlay && !focusedRef.current && (document.activeElement === null || document.activeElement === document.body)) {
            focusedRef.current = true;
            ref.current?.focus();
        }
    }, [autoFocus, canPlay]);

    return (
        <Button
            ref={ref}
            className={styles['play-button']}
            title={strings.watchAudio[audio]}
            href={canPlay ? href ?? undefined : undefined}
            target={target}
            download={download}
            disabled={!canPlay}
            onClick={canPlay ? choose : undefined}
        >
            {/* procurando a fonte: loading circular no lugar do ícone de play */}
            {canPlay ? <Icon className={styles['play-icon']} name={'play'} /> : <Spinner className={styles['play-spinner']} size={'small'} label={strings.searching} />}
            <span className={styles['play-label']}>{strings.watchAudio[audio]}</span>
        </Button>
    );
};

const AutoPlay = ({ streams, video, canMarkWatched, audio, onAudioSelect, autoStart = false }: Props) => {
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

    // Início automático que não vai acontecer (sem o áudio escolhido / sem fontes): fecha a tela de
    // carregamento do player e mostra os botões
    const starting = autoStart && dub.status !== 'no-addons' && visible.includes(audio);
    useEffect(() => {
        if (!autoStart || starting) return;
        const tvPlayer = (window as unknown as { MyStreamTV?: { cancel?: () => void } }).MyStreamTV;
        if (typeof tvPlayer?.cancel === 'function') tvPlayer.cancel();
    }, [autoStart, starting]);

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
    } else if (starting) {
        // o áudio escolhido existe (ou ainda pode existir): vai direto para o player
        body = <AutoStarter audio={audio} source={sources[audio]} video={video} canMarkWatched={canMarkWatched} onChoose={onAudioSelect} />;
    } else {
        body = visible.map((option) => (
            <PlayChoice
                key={option}
                audio={option}
                source={sources[option]}
                video={video}
                canMarkWatched={canMarkWatched}
                autoFocus={option === first}
                preferred={option === audio}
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
