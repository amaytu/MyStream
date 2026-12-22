// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useGoBack } from 'stremio-router';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { useProfile } from 'stremio/common';
import useStreamingServer from 'stremio/common/useStreamingServer';
import { prewarmTorrent, rememberFallbacks } from 'stremio/services/AutoSource';
import { raceTorrents, keepOpen } from 'stremio/services/AutoSource/raceSources';
import { getEpisodeLabel } from '../format';
import Panel from '../Panel';
import useEpisodeNavigation from '../useEpisodeNavigation';
import useStreamPlay from '../Streams/useStreamPlay';
import useAutoSource from './useAutoSource';
import useSubtitlesMissing from './useSubtitlesMissing';
import type { Audio, AutoSourceState, RankedStream } from './useAutoSource';
import Spinner from 'stremio/components/Spinner';
import strings from './strings';
import styles from './AutoPlay.less';

type Props = {
    streams: MetaDetails['streams'],
    // o que está sendo pedido aos addons (filme ou episódio)
    type: string,
    videoId: string,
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
// Prazo do começo automático: passado isto com uma fonte tocável, começa com ela sem esperar a
// lista final nem a corrida (um addon que não responde não pode segurar o player carregando).
const START_DEADLINE_MS = 10000;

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

const sameStream = (a: Stream, b: Stream) => (typeof a.infoHash === 'string' ?
    a.infoHash.toLowerCase() === String(b.infoHash).toLowerCase() && (a.fileIdx ?? 0) === (b.fileIdx ?? 0)
    :
    a.url === b.url);

type Race = { done: boolean, winner: RankedStream | null };

// Corrida de fontes: as melhores torrents (mesma resolução) abrem juntas no servidor local e
// fica a primeira que conecta. Sem corrida possível (1 fonte, link direto), termina na hora.
const useRace = (source: AutoSourceState, enabled: boolean): Race => {
    const streamingServer = useStreamingServer();
    const serverUrl = streamingServer.selected?.transportUrl ?? null;
    const ranked = useMemo(() => (source.best !== null ? [source.best, ...source.fallbacks] : []), [source.best, source.fallbacks]);
    const key = ranked.slice(0, 3).map(({ stream }) => stream.infoHash ?? stream.url ?? '').join('|');
    const rankedRef = useRef(ranked);
    rankedRef.current = ranked;
    const [result, setResult] = useState<{ key: string, winner: Stream | null } | null>(null);
    useEffect(() => {
        if (!enabled || serverUrl === null || key === '') return;
        let cancelled = false;
        raceTorrents(rankedRef.current, serverUrl).then((winner: { stream: object } | null) => {
            if (!cancelled) setResult({ key, winner: winner !== null ? winner.stream as Stream : null });
        });
        return () => {
            cancelled = true;
        };
    }, [enabled, serverUrl, key]);
    // sem servidor local ou sem fontes não há corrida: terminada (antes ficava "correndo" para
    // sempre e o começo automático nunca abria o player)
    const raceable = serverUrl !== null && key !== '';
    const done = !raceable || (result !== null && result.key === key);
    const winnerStream = done ? result?.winner ?? null : null;
    const winner = winnerStream !== null ? ranked.find(({ stream }) => sameStream(stream, winnerStream)) ?? null : null;
    return { done, winner };
};

// Fonte escolhida (a vencedora da corrida, ou a melhor do AutoSource) + a ação de tocar
// (guarda a escolha, as reservas e abre o player)
const useChoice = (audio: Audio, source: AutoSourceState, race: Race, video: Video | null, canMarkWatched: boolean, onChoose: (audio: Audio) => void) => {
    const profile = useProfile();
    const chosen = race.winner ?? source.best;
    const { href, target, download, play } = useStreamPlay(chosen?.stream ?? null, profile.settings.playerType, {
        videoId: video?.id,
        videoReleased: video?.released,
        canMarkWatched,
    });
    const canPlay = chosen !== null && typeof href === 'string';
    const choose = useCallback(() => {
        onChoose(audio);
        // fontes reserva: o player troca sozinho se esta falhar
        if (chosen !== null) {
            keepOpen(chosen.stream); // a corrida pode ainda estar rodando: não fecha esta
            const others = [source.best, ...source.fallbacks].filter((item): item is RankedStream => item !== null && item !== chosen);
            rememberFallbacks(chosen.stream, others.map((item) => item.stream));
        }
        play();
    }, [audio, onChoose, play, chosen, source.best, source.fallbacks]);
    return { href, target, download, canPlay, choose, chosen };
};

// Aquece a fonte escolhida: metadados + peers + começo do arquivo já prontos no Play.
const usePrewarm = (chosen: RankedStream | null, enabled: boolean) => {
    const streamingServer = useStreamingServer();
    const serverUrl = streamingServer.selected?.transportUrl ?? null;
    const stream = enabled && chosen !== null ? chosen.stream : null;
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
    // a corrida começa quando há lista (final ou provisória depois de PROVISIONAL_WAIT_MS)
    const [graceOver, setGraceOver] = useState(false);
    const listReady = source.best !== null && (source.status === 'ready' || graceOver);
    const race = useRace(source, listReady);
    const { href, canPlay, choose, chosen } = useChoice(audio, source, race, video, canMarkWatched, onChoose);

    // Voltar na tela de carregamento do player (antes de a fonte chegar): volta para onde estava.
    // O player desistiu de esperar (timedOut): fica nesta tela, com os botões para escolher.
    useEffect(() => {
        const onClosed = (event: Event) => {
            const detail = (event as CustomEvent<{ cancelled?: boolean, timedOut?: boolean }>).detail;
            if (detail?.cancelled !== true) return;
            if (detail.timedOut === true) onChoose(audio);
            else goBack();
        };
        window.addEventListener('mystream-native-player', onClosed);
        return () => window.removeEventListener('mystream-native-player', onClosed);
    }, [goBack, onChoose, audio]);
    // aquece já a fonte escolhida: o player abre em seguida
    usePrewarm(chosen, true);

    const hasBest = source.best !== null;
    useEffect(() => {
        if (!hasBest) return;
        const timer = setTimeout(() => setGraceOver(true), PROVISIONAL_WAIT_MS);
        return () => clearTimeout(timer);
    }, [hasBest]);
    const [deadlineOver, setDeadlineOver] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setDeadlineOver(true), START_DEADLINE_MS);
        return () => clearTimeout(timer);
    }, []);
    const startedRef = useRef(false);
    useEffect(() => {
        if (!canPlay || startedRef.current || typeof href !== 'string') return;
        // espera a lista e o fim da corrida (no máximo 6 s; sem corrida termina na hora); passado
        // o prazo, vai com a melhor que tem
        if (!deadlineOver && (!listReady || !race.done)) return;
        startedRef.current = true;
        choose();
        // o player substitui esta tela no histórico: Voltar no player volta para onde o usuário estava
        navigate(href.startsWith('#') ? href.slice(1) : href, { replace: true });
    }, [canPlay, href, listReady, race.done, deadlineOver, choose, navigate]);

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
    // corrida enquanto o usuário decide (só a lista final do áudio preferido); se ele apertar
    // antes de terminar, toca a melhor sem esperar
    const racing = preferred && source.status === 'ready';
    const race = useRace(source, racing);
    const { href, target, download, canPlay, choose, chosen } = useChoice(audio, source, race, video, canMarkWatched, onChoose);
    const ref = useRef<HTMLElement>(null);
    usePrewarm(chosen, racing);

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

const AutoPlay = ({ streams, type, videoId, video, canMarkWatched, audio, onAudioSelect, autoStart = false }: Props) => {
    const goBack = useGoBack();
    const { openVideos } = useEpisodeNavigation();
    const dub = useAutoSource(streams, 'dub');
    const sub = useAutoSource(streams, 'sub');
    const sources: Record<Audio, AutoSourceState> = { dub, sub };
    const complete = dub.complete;
    // "legendado" sem legenda em português não é opção
    const subtitlesMissing = useSubtitlesMissing(type, videoId, dub.available.sub && !dub.available.subbed);
    const available = { dub: dub.available.dub, sub: dub.available.sub && !subtitlesMissing };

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
    const visible = order.filter((option) => available[option] || (!complete && !(option === 'sub' && subtitlesMissing)));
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
