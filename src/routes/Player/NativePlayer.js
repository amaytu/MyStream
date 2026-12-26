// Copyright (C) 2026 MyStream contributors — GPL-2.0

// No app da TV o vídeo toca no player nativo (ExoPlayer): ele decodifica AC3/E-AC3/DTS, que o
// WebView não toca, e tem a interface minimalista. Esta rota só prepara a fonte, abre o player
// nativo e, quando ele fecha, salva o progresso no core (Continuar assistindo) e volta — ou, se o
// usuário pediu o próximo episódio, abre o próximo (que começa sozinho no mesmo áudio).
// Enquanto toca, o player nativo manda o ponto atual a cada 15 s (mystream-native-progress): o
// Continuar assistindo não depende de o player fechar direito.

const React = require('react');
const { useParams, useNavigate } = require('react-router');
const { useGoBack } = require('stremio-router');
const { useStreamingServer, withCoreSuspender } = require('stremio/common');
const { useCore } = require('stremio/core');
const useProfile = require('stremio/common/useProfile');
const usePtMeta = require('stremio/services/PtBr/usePtMeta').default;
const { getAudioPreference, fallbacksFor, rememberFallbacks, prewarmTorrent, pickNextEpisode, deviceCapabilities, streamOrigin } = require('stremio/services/AutoSource');
const { fetchSkipTimes, lookupFor } = require('stremio/services/SkipTimes/skipTimes');
const { audioLanguagesFor, fetchCountry } = require('./audioLanguage');
const usePlayer = require('./usePlayer');
const { nativeStreamUrl, nativeHeaders, unproxied, resumeTime, brazilianSubtitles, nextEpisode, episodeTag, episodeTitle, playerPath, episodePath, sameEpisode } = require('./nativeStream');
const { matchSubtitles } = require('./subtitleMatch');

const DEVICE = 'MyStream TV';
const BLACK = { width: '100%', height: '100%', backgroundColor: '#000000' };
// o próximo episódio é escolhido depois deste tempo tocando (não disputa banda com o início)
const PREWARM_NEXT_AFTER_MS = 30000;
// reservas mandadas junto com o próximo (se a 1ª falhar, o player troca sozinho)
const NEXT_FALLBACKS = 3;
// a legenda do próximo é preparada com folga (faltam minutos para ele começar)
const NEXT_SUBTITLES_BUDGET_MS = 15000;

const NativePlayer = () => {
    const { stream, streamTransportUrl, metaTransportUrl, type, id, videoId } = useParams();
    const urlParams = React.useMemo(() => ({ stream, streamTransportUrl, metaTransportUrl, type, id, videoId }), [stream, streamTransportUrl, metaTransportUrl, type, id, videoId]);
    const [player, , , timeChanged, , , ended] = usePlayer(urlParams);
    const streamingServer = useStreamingServer();
    const profile = useProfile();
    const goBack = useGoBack();
    const navigate = useNavigate();
    const core = useCore();
    const openedRef = React.useRef(null);
    // rota do player do próximo episódio, com a fonte entregue ao player nativo (prepareNext)
    const nextRouteRef = React.useRef(null);
    const sentSubtitlesRef = React.useRef(new Set());

    const serverUrl = streamingServer.selected?.transportUrl ?? 'http://127.0.0.1:11470/';
    const content = player.stream?.type === 'Ready' ? player.stream.content : null;
    const selected = React.useMemo(() => unproxied(content), [content]);
    const url = React.useMemo(() => (selected !== null ? nativeStreamUrl(selected, serverUrl) : null), [selected, serverUrl]);
    const metaItem = player.metaItem?.type === 'Ready' ? player.metaItem.content : null;
    // a escolha "Assistir legendado" fica guardada por título (audioPreference)
    const wantsSubtitles = getAudioPreference(id) === 'sub';
    // Legendas da mesma versão do vídeo primeiro (subtitleMatch): o player nativo fica com a
    // primeira da lista que baixar, e a de outra versão aparece adiantada ou atrasada o episódio
    // inteiro. Quando há uma régua (legenda de outra língua feita para esta versão), a do Brasil
    // vai acertada por ela. null = ainda procurando (até 6 s, junto com o vídeo carregando); até
    // lá nenhuma vai para o player. Sem resposta, ficam as que o core trouxer, como antes.
    const [matched, setMatched] = React.useState(null);
    const streamRef = React.useRef(selected);
    streamRef.current = selected;
    const addonsRef = React.useRef(profile.addons);
    addonsRef.current = profile.addons;
    React.useEffect(() => {
        setMatched(null);
        if (!wantsSubtitles || url === null) return;
        let cancelled = false;
        matchSubtitles({ addons: addonsRef.current, type, videoId, stream: streamRef.current }).then((list) => {
            if (!cancelled) setMatched(list);
        });
        return () => {
            cancelled = true;
        };
    }, [wantsSubtitles, url, type, videoId]);
    const subtitles = React.useMemo(() => brazilianSubtitles([
        player.selected?.stream?.subtitles ?? [],
        matched ?? [],
        Array.isArray(player.subtitles) ? player.subtitles : [],
    ]), [player.selected, player.subtitles, matched]);
    const episode = React.useMemo(() => (metaItem !== null ? episodeTag(metaItem.videos.find((video) => video.id === videoId)) : ''), [metaItem, videoId]);
    // o core já carregou o episódio desta rota? (na troca para o próximo, por um instante ele
    // ainda está no anterior: o tempo iria para o episódio errado)
    // Nome do episódio ao lado da etiqueta ("T1EP1 · Piloto"), em português quando o TMDB tem
    // (a tela do episódio já buscou: costuma vir na hora). A etiqueta continua sendo a chave do
    // episódio para o progresso; o nome é só para mostrar.
    const { meta: ptMeta } = usePtMeta(metaItem);
    const titleOf = React.useCallback((id) => episodeTitle((ptMeta?.videos ?? []).find((video) => video.id === id)), [ptMeta]);
    const titleOfRef = React.useRef(titleOf);
    titleOfRef.current = titleOf;
    const currentTitle = React.useMemo(() => titleOf(videoId), [titleOf, videoId]);
    const sentTitleRef = React.useRef(null);
    const loadedRef = React.useRef(false);
    loadedRef.current = (player.selected?.streamRequest?.path?.id ?? null) === (videoId ?? null);
    // fontes reserva (mesmo áudio): o player troca sozinho se esta falhar ou demorar
    const fallbacks = React.useMemo(() => (selected !== null ?
        fallbacksFor(selected).map((stream) => nativeStreamUrl(stream, serverUrl)).filter((value) => typeof value === 'string' && value !== url)
        :
        []), [selected, serverUrl, url]);
    // Faixa de áudio: dublado = português; legendado = o áudio original (anime em japonês…)
    const [country, setCountry] = React.useState(null);
    React.useEffect(() => {
        let cancelled = false;
        fetchCountry({ id, type }).then((value) => {
            if (!cancelled) setCountry(value);
        });
        return () => {
            cancelled = true;
        };
    }, [id, type]);
    const audioLanguages = React.useMemo(() => audioLanguagesFor({ audio: wantsSubtitles ? 'sub' : 'dub', id, type, country }), [wantsSubtitles, id, type, country]);
    const sentAudioRef = React.useRef(null);

    const next = React.useMemo(() => (metaItem !== null ? nextEpisode(metaItem.videos, videoId) : null), [metaItem, videoId]);

    // Abre o player nativo assim que a fonte e o nome do título estão prontos. Não espera as
    // legendas: o vídeo já começa a carregar e as legendas chegam depois (efeito abaixo).
    React.useEffect(() => {
        if (url === null || player.selected === null || openedRef.current === url) return;
        if (player.metaItem?.type === 'Loading') return; // espera o nome/logo do título
        openedRef.current = url;
        const initial = wantsSubtitles && matched !== null ? subtitles : [];
        initial.forEach((subtitle) => sentSubtitlesRef.current.add(subtitle.url));
        window.MyStreamTV.play(JSON.stringify({
            url,
            // nome do filme/série (player.title é o nome da fonte, ex.: "Torrentio 1080p")
            title: metaItem?.name ?? '',
            logo: metaItem?.logo ?? null,
            // "T2EP4" ao lado do nome, para saber qual episódio está tocando
            episode,
            episodeTitle: currentTitle,
            // continua de onde parou só no mesmo vídeo; outro título/episódio começa do 0
            startMs: resumeTime(player),
            showSubtitles: wantsSubtitles,
            subtitles: initial,
            hasNext: next !== null,
            fallbacks,
            headers: nativeHeaders(selected !== null ? [selected, ...fallbacksFor(selected)] : [], serverUrl),
            audioLanguages,
        }));
        sentAudioRef.current = audioLanguages.join(',');
        sentTitleRef.current = `${episode}|${currentTitle}`;
        // a 1ª reserva já fica aquecida: se precisar trocar, ela começa rápido
        const reserve = selected !== null ? fallbacksFor(selected)[0] : null;
        if (reserve) prewarmTorrent(reserve, serverUrl);
    }, [url, player, metaItem, episode, currentTitle, wantsSubtitles, matched, subtitles, next, fallbacks, selected, serverUrl, audioLanguages]);

    // o nome traduzido chegou depois de o player abrir: troca só o texto (não abre player)
    React.useEffect(() => {
        if (openedRef.current === null || sentTitleRef.current === null || typeof window.MyStreamTV.episodeTitle !== 'function') return;
        const key = `${episode}|${currentTitle}`;
        if (key === sentTitleRef.current) return;
        sentTitleRef.current = key;
        window.MyStreamTV.episodeTitle(JSON.stringify({ episode, episodeTitle: currentTitle }));
    }, [episode, currentTitle]);

    // o país de origem chegou depois de o vídeo abrir: troca para a faixa original
    React.useEffect(() => {
        if (openedRef.current === null || sentAudioRef.current === null || typeof window.MyStreamTV.audioLanguages !== 'function') return;
        const key = audioLanguages.join(',');
        if (key === sentAudioRef.current) return;
        sentAudioRef.current = key;
        window.MyStreamTV.audioLanguages(JSON.stringify(audioLanguages));
    }, [audioLanguages]);

    // "Pular abertura/resumo" e a hora dos créditos (para chamar o próximo episódio)
    const currentVideo = React.useMemo(() => (metaItem !== null ? metaItem.videos.find((video) => video.id === videoId) ?? null : null), [metaItem, videoId]);
    React.useEffect(() => {
        if (url === null || currentVideo === null || typeof window.MyStreamTV.skips !== 'function') return;
        // A IntroDB só libera CORS para o próprio site: quem consulta é o Android (TvBridge.introDb)
        const lookup = lookupFor({ type, id, video: currentVideo });
        if (lookup !== null && lookup.source === 'introdb' && typeof window.MyStreamTV.introDb === 'function') {
            window.MyStreamTV.introDb(JSON.stringify(lookup));
            return;
        }
        let cancelled = false;
        fetchSkipTimes({ type, id, video: currentVideo }).then((skips) => {
            if (!cancelled && skips !== null) window.MyStreamTV.skips(JSON.stringify(skips));
        });
        return () => {
            cancelled = true;
        };
    }, [url, currentVideo, type, id]);

    // Depois de 30 s tocando, escolhe a fonte do próximo episódio (mesmo áudio) e entrega ao
    // player nativo: ele aquece o torrent nos 2 últimos minutos e, no "Próximo episódio" ou no
    // fim deste, toca direto. Não depende desta página, que fica em segundo plano (e com os
    // timers freados pelo navegador) enquanto o vídeo está na tela.
    React.useEffect(() => {
        if (url === null || next === null || metaItem === null || typeof window.MyStreamTV.prepareNext !== 'function') return;
        let cancelled = false;
        const timer = setTimeout(() => {
            pickNextEpisode({
                addons: profile.addons,
                type,
                videoId: next.id,
                audio: getAudioPreference(id),
                device: deviceCapabilities({ streamingServerReady: true, nativePlayer: true }),
            }).then((ranked) => {
                if (cancelled || ranked.length === 0) return null;
                const [best, ...rest] = ranked;
                const nextUrl = nativeStreamUrl(best, serverUrl);
                if (typeof nextUrl !== 'string') return null;
                // a legenda do próximo já vai escolhida pela versão da fonte dele
                const nextSubtitles = wantsSubtitles ? matchSubtitles({ addons: profile.addons, type, videoId: next.id, stream: best, budgetMs: NEXT_SUBTITLES_BUDGET_MS }) : Promise.resolve([]);
                return nextSubtitles.then((matchedNext) => ({ best, rest, nextUrl, matchedNext }));
            }).then((found) => {
                if (cancelled || found === null) return;
                const { best, rest, nextUrl, matchedNext } = found;
                // No "Próximo", a página vai direto para o player do próximo com esta mesma fonte
                // (o player nativo já está tocando ela). Antes passava pela tela do episódio, que
                // escolhia tudo de novo e às vezes não chegava ao player: ficava carregando para
                // sempre e o progresso do episódio novo não era salvo.
                Promise.resolve(core.transport.encodeStream(best)).then((encodedStream) => {
                    const path = playerPath({
                        encodedStream,
                        streamTransportUrl: streamOrigin(best),
                        metaTransportUrl,
                        type,
                        id,
                        videoId: next.id,
                    });
                    if (!cancelled && path !== null) nextRouteRef.current = { videoId: next.id, path };
                }).catch(() => null);
                // a tela do próximo episódio, quando abrir, encontra as mesmas reservas
                rememberFallbacks(best, rest.slice(0, NEXT_FALLBACKS));
                window.MyStreamTV.prepareNext(JSON.stringify({
                    url: nextUrl,
                    title: metaItem.name ?? '',
                    logo: metaItem.logo ?? null,
                    episode: episodeTag(next),
                    episodeTitle: titleOfRef.current(next.id),
                    startMs: 0,
                    showSubtitles: wantsSubtitles,
                    subtitles: wantsSubtitles ? brazilianSubtitles([Array.isArray(best.subtitles) ? best.subtitles : [], matchedNext]) : [],
                    hasNext: nextEpisode(metaItem.videos, next.id) !== null,
                    fallbacks: rest.slice(0, NEXT_FALLBACKS).map((stream) => nativeStreamUrl(stream, serverUrl)).filter((value) => typeof value === 'string' && value !== nextUrl),
                    headers: nativeHeaders([best, ...rest.slice(0, NEXT_FALLBACKS)], serverUrl),
                    audioLanguages,
                }));
            }).catch(() => null);
        }, PREWARM_NEXT_AFTER_MS);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [url, next, metaItem, profile.addons, type, id, serverUrl, wantsSubtitles, audioLanguages, core, metaTransportUrl]);

    // Legendas que chegaram depois que o player abriu: manda para o player nativo (as da mesma
    // versão vão na frente; por isso espera a busca terminar)
    React.useEffect(() => {
        if (!wantsSubtitles || matched === null || openedRef.current === null || typeof window.MyStreamTV.subtitles !== 'function') return;
        const fresh = subtitles.filter((subtitle) => !sentSubtitlesRef.current.has(subtitle.url));
        if (fresh.length === 0) return;
        fresh.forEach((subtitle) => sentSubtitlesRef.current.add(subtitle.url));
        window.MyStreamTV.subtitles(JSON.stringify(fresh));
    }, [wantsSubtitles, matched, subtitles, url]);

    // Progresso enquanto toca (a cada 15 s, e na hora em que o app sai da tela: Home, TV
    // desligando). Só do episódio desta página: logo depois do "Próximo" o player já toca o outro.
    React.useEffect(() => {
        const onProgress = (event) => {
            const { timeMs = 0, durationMs = 0 } = event.detail ?? {};
            if (openedRef.current === null || !loadedRef.current || !sameEpisode(event.detail, episode)) return;
            if (timeMs > 0) timeChanged(timeMs, durationMs, DEVICE);
        };
        window.addEventListener('mystream-native-progress', onProgress);
        return () => window.removeEventListener('mystream-native-progress', onProgress);
    }, [timeChanged, episode]);

    // o player nativo fechou: salva o progresso e volta (ou segue para o próximo episódio)
    React.useEffect(() => {
        const onClosed = (event) => {
            const { timeMs = 0, durationMs = 0, ended: finished = false, next: wantsNext = false } = event.detail ?? {};
            if (event.detail?.next === true && openedRef.current === null) return; // não é deste episódio
            if (loadedRef.current && sameEpisode(event.detail, episode)) {
                if (timeMs > 0) timeChanged(timeMs, durationMs, DEVICE);
                if (finished) ended();
            }
            if (wantsNext && next !== null) {
                const route = nextRouteRef.current;
                if (route !== null && route.videoId === next.id) {
                    // a fonte do próximo já foi entregue ao player nativo: esta página vira o
                    // player dele na hora (o nativo reconhece o episódio e não reinicia o vídeo)
                    navigate(route.path, { replace: true });
                    return;
                }
                // Sem fonte pronta: o player continua aberto (carregando). Por trás, a tela do
                // próximo episódio substitui esta, escolhe a fonte no mesmo áudio e manda para o
                // player — mesmo que o título ainda não tenha Dublado/Legendado salvo (autoNext).
                navigate(episodePath({ type, id, videoId: next.id }), { replace: true, state: { autoNext: true } });
                return;
            }
            goBack();
        };
        window.addEventListener('mystream-native-player', onClosed);
        return () => window.removeEventListener('mystream-native-player', onClosed);
    }, [timeChanged, ended, goBack, navigate, next, type, id, episode]);

    return <div style={BLACK} />;
};

const NativePlayerFallback = () => <div style={BLACK} />;

module.exports = withCoreSuspender(NativePlayer, NativePlayerFallback);
