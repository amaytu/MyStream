// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Detecta, uma vez, o que esta TV consegue tocar. O resultado é estável durante a sessão.

const { getMaxQuality, capResolution } = require('./userSettings');

let cached = null;

const canPlay = (video, type) => {
    try {
        if (typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(type)) return true;
        return video.canPlayType(type) !== '';
    } catch (_) {
        return false;
    }
};

const deviceCapabilities = ({ streamingServerReady = false, nativePlayer = false } = {}) => {
    if (cached === null) {
        const video = document.createElement('video');
        // No app da TV, o Android informa o painel real (a interface pode rodar em 720p num painel 1080p)
        const bridge = window.MyStreamTV;
        let panel = 0;
        try {
            panel = bridge && typeof bridge.panelHeight === 'function' ? Number(bridge.panelHeight()) || 0 : 0;
        } catch (_) {
            panel = 0;
        }
        const height = Math.max(panel, Math.round(window.screen.height * (window.devicePixelRatio || 1)));
        cached = {
            maxResolution: height >= 2000 ? 2160 : height >= 1000 ? 1080 : 720,
            hevc: canPlay(video, 'video/mp4; codecs="hvc1.1.6.L150.B0"') || canPlay(video, 'video/mp4; codecs="hev1.1.6.L150.B0"'),
            av1: canPlay(video, 'video/mp4; codecs="av01.0.08M.08"'),
            hdr: typeof window.matchMedia === 'function' && window.matchMedia('(dynamic-range: high)').matches,
        };
    }
    // torrents dependem do streaming server; player nativo (Tizen/webOS) aceita MKV etc.
    // Player nativo da TV (ExoPlayer) usa os decodificadores de hardware; o do navegador não.
    const native = nativePlayer || Boolean(window.MyStreamTV && typeof window.MyStreamTV.play === 'function');
    const audio = native ?
        { ac3: true, eac3: true, dts: true, truehd: false }
        :
        { ac3: false, eac3: false, dts: false, truehd: false };
    // Ajustes > Qualidade máxima (ex.: internet lenta: 720p)
    const maxResolution = capResolution(cached.maxResolution, getMaxQuality());
    return { ...cached, maxResolution, torrents: streamingServerReady, nativePlayer: native, audio };
};

module.exports = deviceCapabilities;
