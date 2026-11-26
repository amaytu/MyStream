// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Detecta, uma vez, o que esta TV consegue tocar. O resultado é estável durante a sessão.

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
        const height = Math.round(window.screen.height * (window.devicePixelRatio || 1));
        cached = {
            maxResolution: height >= 2000 ? 2160 : height >= 1000 ? 1080 : 720,
            hevc: canPlay(video, 'video/mp4; codecs="hvc1.1.6.L150.B0"') || canPlay(video, 'video/mp4; codecs="hev1.1.6.L150.B0"'),
            av1: canPlay(video, 'video/mp4; codecs="av01.0.08M.08"'),
            hdr: typeof window.matchMedia === 'function' && window.matchMedia('(dynamic-range: high)').matches,
        };
    }
    // torrents dependem do streaming server; player nativo (Tizen/webOS) aceita MKV etc.
    return { ...cached, torrents: streamingServerReady, nativePlayer };
};

module.exports = deviceCapabilities;
