// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useGoBack, useNavigateWithOrigin } from 'stremio-router';
import { HorizontalNavBar } from 'stremio/components/NavBar';
import DelayedRenderer from 'stremio/components/DelayedRenderer';
import { useContentGamepadNavigation } from 'stremio/services/GamepadNavigation';
import useGridNavigation from 'stremio/common/useGridNavigation';
import { useProfile, withCoreSuspender } from 'stremio/common';
import { hidesSpoiler } from './format';
import useMediaQuery from 'stremio/common/useMediaQuery';
import screenSizes from 'stremio/common/screen-sizes.less';
import useDetails from './useDetails';
import useSeason from './useSeason';
import useEpisodeNavigation from './useEpisodeNavigation';
import useExternalPlayerCallback from './useExternalPlayerCallback';
import useDetailsActions from './useDetailsActions';
import useHeroCollapse from './useHeroCollapse';
import Background from './Background';
import HeroArt from './HeroArt';
import Hero from './Hero';
import usePtMeta from 'stremio/services/PtBr/usePtMeta';
import Actions from './Actions';
import Toolbar from './Actions/Toolbar';
import Videos from './Videos';
import type { ScrollMemory } from './Videos';
import AutoPlay, { useAudioPreference } from './AutoPlay';
import { episodeTag, episodeTitle, videoFromHref } from 'stremio/routes/Player/nativeStream';
import type { Audio } from './AutoPlay';
import Live from './Live';
import Placeholder from './Placeholder';
import Panel from './Panel';
import Message from './Message';
import styles from './Details.less';

const GAMEPAD_HANDLER_ID = 'metadetails';

// Entradas do histórico (tela de episódio) que já tocaram: ao voltar do player para a mesma tela,
// o episódio não começa de novo sozinho.
const PLAYED_ENTRIES = new Set<string>();

const useIsMobile = () => useMediaQuery(`(max-width: ${screenSizes.xxsmall})`);

const LivePlaceholder = () => {
    const { t } = useTranslation();
    const isMobile = useIsMobile();

    return (
        <div className={styles['content']}>
            <Placeholder className={styles['hero']} variant={'live'} />
            <Panel ariaLabel={t('LIVE_TV_SCHEDULE')} header={<Placeholder variant={'guide'} />}>
                <Placeholder variant={isMobile ? 'agenda' : 'timeline'} />
            </Panel>
        </div>
    );
};

const Details = () => {
    const { type, id, videoId } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const { getStoredOrigin } = useNavigateWithOrigin();
    const { t } = useTranslation();
    const isMobile = useIsMobile();
    const profile = useProfile();
    const rootRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const scrollMemoryRef = useRef<ScrollMemory | null>(null);
    const details = useDetails({ type, id, videoId });
    // MyStream: nome, sinopse e episódios em português quando o TMDB tem (senão, os originais)
    const { meta: metaItem, ready: textReady } = usePtMeta(details.metaItem?.content.type === 'Ready' ? details.metaItem.content.content : null);
    const metaPath = details.selected?.metaPath ?? null;
    const metaLoading = details.metaItem?.content.type === 'Loading';
    const streamPath = details.selected?.streamPath ?? null;
    const video = useMemo(() => {
        return streamPath !== null && metaItem !== null ?
            metaItem.videos.find((video) => video.id === streamPath.id) ?? null
            :
            null;
    }, [metaItem, streamPath]);
    const addonUrl = details.metaItem?.addon.transportUrl;
    const isEpgProvider = useMemo(() => {
        return profile.addons.some((addon) => addon.transportUrl === addonUrl && addon.manifest.behaviorHints?.epgProvider === true);
    }, [profile.addons, addonUrl]);
    const isLiveMeta = isEpgProvider && metaItem !== null && (metaItem.behaviorHints?.isLive === true || metaItem.type === 'tv');
    const canMarkWatched = video !== null && details.libraryItem?.state.video_id === video.id && details.libraryItem.state.duration > 0;
    const [season, setSeason] = useSeason();
    // MyStream: Dublado/Legendado lembrado por título, escolhido já na tela da série
    const [audio, setAudio, audioChosen] = useAudioPreference(id);
    const isSeries = type !== 'movie';
    // Série/anime com Dublado/Legendado já escolhido: abrir o episódio já começa a tocar
    // só com os dados deste episódio carregados: no 1º desenho após trocar de episódio o core
    // ainda tem o anterior, e o início automático tocaria o episódio errado
    // a chave do histórico se repete quando uma tela substitui outra: marca também o episódio
    const playedKey = `${location.key}|${location.pathname}`;
    // veio do "Próximo episódio" do player: o player já está aberto esperando a fonte, então
    // começa sozinho mesmo se o título ainda não tem Dublado/Legendado salvo (usa o áudio de
    // sempre). Antes a tela ficava parada nos botões, escondida atrás do player carregando.
    const autoNext = (location.state as { autoNext?: boolean } | null)?.autoNext === true;
    const autoStart = isSeries && (audioChosen || autoNext) && !PLAYED_ENTRIES.has(playedKey) &&
        /^\/(detail|metadetails)\//.test(location.pathname) &&
        typeof videoId === 'string' && details.selected?.streamPath?.id === videoId;
    const onAudioSelect = useCallback((selected: Audio) => {
        PLAYED_ENTRIES.add(playedKey);
        setAudio(selected);
    }, [playedKey, setAudio]);
    const onToggleAudio = useCallback(() => {
        setAudio(audio === 'dub' ? 'sub' : 'dub');
    }, [audio, setAudio]);
    const actions = useDetailsActions(metaItem, details.libraryItem);
    const originPath = useMemo(() => getStoredOrigin(), [getStoredOrigin]);
    const leave = useGoBack(originPath);
    const { fromVideos, insertVideos, openEpisode } = useEpisodeNavigation();
    const directVideo = video !== null && video.id === videoId && !fromVideos && !metaItem?.behaviorHints.defaultVideoId ? video : null;
    // MyStream: as fontes acompanham o episódio aberto (próximo episódio, Continuar assistindo)
    const episodeId = streamPath?.id ?? null;
    // (o original congelava a lista ao abrir um episódio direto; com o início automático isso
    // deixava o episódio sem fontes para sempre)
    const streams = details.streams;

    const videosVisible = streamPath === null && metaPath !== null && !(type === 'movie' && metaLoading);
    const [videosMounted, setVideosMounted] = useState(videosVisible);
    if (videosVisible && !videosMounted) {
        setVideosMounted(true);
    }
    const videosSeason = season ?? metaItem?.videos.find((episode) => episode.id === videoId)?.season ?? null;

    useExternalPlayerCallback({ type, id, videoId }, details);
    useContentGamepadNavigation(contentRef, GAMEPAD_HANDLER_ID);
    // MyStream: ▲▼ pulam direto entre episódios/botões em vez de rolar a lista
    useGridNavigation(contentRef, { upToTabs: false });
    useHeroCollapse(rootRef, contentRef, isMobile && !isLiveMeta);

    const insertedVideosKeyRef = useRef<string | null>(null);
    useEffect(() => {
        // início automático: o player substitui esta tela no histórico, então Voltar vai direto
        // para onde o usuário estava (sem inserir a lista de episódios no meio)
        // e só quando esta tela é a atual: depois que o player a substitui ela ainda fica montada
        // um instante (com o próprio endereço) e reinseria a lista no histórico
        const isCurrent = window.location.hash.slice(1).split('?')[0] === location.pathname;
        if (isCurrent && directVideo !== null && !autoStart && insertedVideosKeyRef.current !== location.key) {
            insertedVideosKeyRef.current = location.key;
            insertVideos(directVideo);
        }
    }, [directVideo, autoStart, location.key, location.pathname, insertVideos]);

    // Início automático: a tela de carregamento do player (fundo preto, logo, loading) aparece na
    // hora; esta tela fica por trás enquanto a fonte é escolhida.
    const tvPlayer = (window as unknown as { MyStreamTV?: { prepare?: (json: string) => void } }).MyStreamTV;
    const brandName = metaItem?.name ?? '';
    const brandLogo = metaItem?.logo ?? null;
    useLayoutEffect(() => {
        if (!autoStart || streamPath === null || typeof tvPlayer?.prepare !== 'function') return;
        tvPlayer.prepare(JSON.stringify({ title: brandName, logo: brandLogo, episode: episodeTag(video), episodeTitle: episodeTitle(video) }));
    }, [autoStart, streamPath, tvPlayer, brandName, brandLogo, video]);
    // clicar num episódio já abre a tela de carregamento, antes mesmo desta tela montar
    const openEpisodeFast = useCallback((href: string) => {
        if (isSeries && audioChosen && typeof tvPlayer?.prepare === 'function') {
            const target = videoFromHref(metaItem?.videos ?? [], href);
            tvPlayer.prepare(JSON.stringify({ title: brandName, logo: brandLogo, episode: episodeTag(target), episodeTitle: episodeTitle(target) }));
        }
        openEpisode(href);
    }, [isSeries, audioChosen, tvPlayer, brandName, brandLogo, metaItem, openEpisode]);

    const onEpisodeSearch = useCallback((season: number, episode: number) => {
        const nextVideoId = encodeURIComponent(`${id}:${season}:${episode}`);
        const pathname = location.pathname;
        const nextPathname = typeof videoId !== 'string' || videoId.length === 0 ?
            `${pathname}${pathname.endsWith('/') ? '' : '/'}${nextVideoId}`
            :
            pathname.replace(encodeURIComponent(videoId), nextVideoId);
        navigate(nextPathname, { replace: true, state: location.state });
    }, [id, videoId, location.pathname, location.state, navigate]);

    const navBar = (
        <HorizontalNavBar
            className={styles['nav-bar']}
            backButton={true}
            fullscreenButton={true}
            originPath={fromVideos ? undefined : originPath}
            onBackButtonClick={isMobile ? undefined : leave}
        />
    );

    if (type === 'tv' && (details.selected === null || (isEpgProvider && details.metaItem?.content.type === 'Loading'))) {
        return (
            <div className={styles['details']}>
                {navBar}
                <LivePlaceholder />
            </div>
        );
    }

    if (isLiveMeta && metaItem !== null) {
        return (
            <Live
                key={metaItem.id}
                className={styles['details']}
                contentRef={contentRef}
                meta={metaItem}
                streams={details.streams}
                isMobile={isMobile}
                onToggleLibrary={actions.toggleLibrary}
            >
                {navBar}
            </Live>
        );
    }

    return (
        <div ref={rootRef} className={styles['details']}>
            {
                !isMobile ?
                    <Background src={metaItem?.background} />
                    :
                    null
            }
            {navBar}
            <div ref={contentRef} className={styles['content']}>
                {
                    isMobile && metaItem !== null ?
                        <HeroArt
                            art={metaItem.background}
                            still={video?.thumbnail}
                            logo={metaItem.logo}
                            name={metaItem.name}
                            label={
                                video !== null && typeof video.season === 'number' && typeof video.episode === 'number' ?
                                    `${metaItem.name} · ${t('SEASON_NUMBER', { season: video.season })} · ${t('EPISODE')} ${video.episode}`
                                    :
                                    video !== null ? metaItem.name : null
                            }
                            title={video !== null ? video.title || video.id : null}
                            blurred={video !== null && typeof video.thumbnail === 'string' && video.thumbnail.length > 0 && hidesSpoiler(video, profile.settings.hideSpoilers)}
                        />
                        :
                        null
                }
                <div className={styles['hero']}>
                    {
                        metaPath === null ?
                            <DelayedRenderer delay={500}>
                                <Message label={t('ERR_NO_META_SELECTED')} />
                            </DelayedRenderer>
                            :
                            details.metaItem === null ?
                                <Message label={t('ERR_NO_ADDONS_FOR_META')} />
                                :
                                details.metaItem.content.type === 'Err' ?
                                    <Message label={t('ERR_NO_META_FOUND')} />
                                    :
                                    metaItem === null ?
                                        <Placeholder variant={streamPath !== null && type !== 'movie' ? 'episode' : 'hero'} />
                                        :
                                        <Hero key={metaItem.id} metaItem={metaItem} video={video} libraryItem={details.libraryItem} compact={isMobile} textReady={textReady}>
                                            {/* MyStream: na tela do título só existem "Assistir dublado/legendado"
                                                (painel AutoPlay), a temporada e salvar em "Assistir mais tarde". */}
                                            <Actions
                                                primary={null}
                                                inLibrary={metaItem.inLibrary}
                                                onToggleLibrary={actions.toggleLibrary}
                                                audio={isSeries ? audio : undefined}
                                                onToggleAudio={isSeries ? onToggleAudio : undefined}
                                                toggles={true}
                                            />
                                        </Hero>
                    }
                </div>
                {
                    streamPath !== null ?
                        <AutoPlay
                            key={`${episodeId}:${location.key}`}
                            streams={streams}
                            type={streamPath.type}
                            videoId={streamPath.id}
                            video={video}
                            canMarkWatched={canMarkWatched}
                            audio={audio}
                            onAudioSelect={onAudioSelect}
                            autoStart={autoStart}
                        />
                        :
                        metaPath !== null && type === 'movie' && metaLoading ?
                            <Panel ariaLabel={t('STREAMS')} header={<Placeholder variant={'control'} />}>
                                <Placeholder variant={'streams'} />
                            </Panel>
                            :
                            null
                }
                {
                    videosMounted ?
                        <Videos
                            key={metaItem?.id}
                            hidden={!videosVisible}
                            metaItem={metaItem}
                            hideSpoilers={profile.settings.hideSpoilers}
                            openEpisode={openEpisodeFast}
                            error={details.metaItem?.content.type === 'Err'}
                            libraryItem={details.libraryItem}
                            season={videosSeason}
                            onSeasonSelect={setSeason}
                            onMarkVideoWatched={actions.markVideoWatched}
                            onMarkSeasonWatched={actions.markSeasonWatched}
                            onEpisodeSearch={onEpisodeSearch}
                            scrollMemoryRef={scrollMemoryRef}
                        />
                        :
                        null
                }
            </div>
            {
                isMobile && metaItem !== null ?
                    <Toolbar
                        inLibrary={metaItem.inLibrary}
                        onToggleLibrary={actions.toggleLibrary}
                        watched={metaItem.watched}
                        onToggleWatched={actions.toggleWatched}
                        ratingInfo={details.ratingInfo}
                    />
                    :
                    isMobile && metaLoading ?
                        <Placeholder variant={'dock'} />
                        :
                        null
            }
        </div>
    );
};

const DetailsFallback = () => {
    const { type } = useParams();

    return (
        <div className={styles['details']}>
            <HorizontalNavBar
                className={styles['nav-bar']}
                backButton={true}
                fullscreenButton={true}
            />
            {
                type === 'tv' ?
                    <LivePlaceholder />
                    :
                    null
            }
        </div>
    );
};

export default withCoreSuspender(Details, DetailsFallback);
