// Copyright (C) 2026 MyStream contributors — GPL-2.0

// No app da TV o vídeo toca no player nativo (ExoPlayer): ele decodifica AC3/E-AC3/DTS, que o
// WebView não toca, e tem a interface minimalista. Esta rota só prepara a fonte, abre o player
// nativo e, quando ele fecha, salva o progresso no core (Continuar assistindo) e volta.

const React = require('react');
const { useParams } = require('react-router');
const { useGoBack } = require('stremio-router');
const { useStreamingServer, withCoreSuspender } = require('stremio/common');
const { getAudioPreference } = require('stremio/services/AutoSource');
const usePlayer = require('./usePlayer');
const { nativeStreamUrl, resumeTime, portugueseSubtitles } = require('./nativeStream');

const DEVICE = 'MyStream TV';
const BLACK = { width: '100%', height: '100%', backgroundColor: '#000000' };
// "Legendado": espera as legendas dos addons até este tempo antes de abrir o player
const SUBTITLES_WAIT_MS = 5000;

const NativePlayer = () => {
    const { stream, streamTransportUrl, metaTransportUrl, type, id, videoId } = useParams();
    const urlParams = React.useMemo(() => ({ stream, streamTransportUrl, metaTransportUrl, type, id, videoId }), [stream, streamTransportUrl, metaTransportUrl, type, id, videoId]);
    const [player, , , timeChanged, , , ended] = usePlayer(urlParams);
    const streamingServer = useStreamingServer();
    const goBack = useGoBack();
    const openedRef = React.useRef(null);
    const [waitedSubtitles, setWaitedSubtitles] = React.useState(false);

    const serverUrl = streamingServer.selected?.transportUrl ?? 'http://127.0.0.1:11470/';
    const selected = player.stream?.type === 'Ready' ? player.stream.content : null;
    const url = React.useMemo(() => (selected !== null ? nativeStreamUrl(selected, serverUrl) : null), [selected, serverUrl]);
    // a escolha "Assistir legendado" fica guardada por título (audioPreference)
    const wantsSubtitles = getAudioPreference(id) === 'sub';
    const subtitles = React.useMemo(() => portugueseSubtitles([
        player.selected?.stream?.subtitles ?? [],
        Array.isArray(player.subtitles) ? player.subtitles : [],
    ]), [player.selected, player.subtitles]);

    React.useEffect(() => {
        if (!wantsSubtitles || url === null) return;
        const timer = setTimeout(() => setWaitedSubtitles(true), SUBTITLES_WAIT_MS);
        return () => clearTimeout(timer);
    }, [wantsSubtitles, url]);

    // abre o player nativo uma vez por fonte
    React.useEffect(() => {
        if (url === null || player.selected === null || openedRef.current === url) return;
        if (player.metaItem?.type === 'Loading') return; // espera o nome/logo do título
        if (wantsSubtitles && subtitles.length === 0 && !waitedSubtitles) return; // espera as legendas
        openedRef.current = url;
        const metaItem = player.metaItem?.type === 'Ready' ? player.metaItem.content : null;
        window.MyStreamTV.play(JSON.stringify({
            url,
            // nome do filme/série (player.title é o nome da fonte, ex.: "Torrentio 1080p")
            title: metaItem?.name ?? '',
            logo: metaItem?.logo ?? null,
            // continua de onde parou só no mesmo vídeo; outro título/episódio começa do 0
            startMs: resumeTime(player),
            showSubtitles: wantsSubtitles,
            subtitles: wantsSubtitles ? subtitles : [],
        }));
    }, [url, player, wantsSubtitles, subtitles, waitedSubtitles]);

    // o player nativo fechou: salva o progresso e volta para a tela anterior
    React.useEffect(() => {
        const onClosed = (event) => {
            const { timeMs = 0, durationMs = 0, ended: finished = false } = event.detail ?? {};
            if (timeMs > 0) timeChanged(timeMs, durationMs, DEVICE);
            if (finished) ended();
            goBack();
        };
        window.addEventListener('mystream-native-player', onClosed);
        return () => window.removeEventListener('mystream-native-player', onClosed);
    }, [timeChanged, ended, goBack]);

    return <div style={BLACK} />;
};

const NativePlayerFallback = () => <div style={BLACK} />;

module.exports = withCoreSuspender(NativePlayer, NativePlayerFallback);
