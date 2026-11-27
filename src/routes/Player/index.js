// Copyright (C) 2017-2023 Smart code 203358507
// MyStream (2026): no app da TV usa o player nativo (window.MyStreamTV.play)

const React = require('react');
const NativePlayer = require('./NativePlayer');

const hasNativePlayer = typeof window !== 'undefined' && window.MyStreamTV !== undefined && typeof window.MyStreamTV.play === 'function';

// O player web (hls.js, stremio-video, legendas) é ~1,7 MB de código que a TV nunca usa: vira um
// pedaço separado, baixado só no navegador.
const WebPlayer = React.lazy(() => import('./Player'));
const BLACK = { width: '100%', height: '100%', backgroundColor: '#000000' };
const LazyWebPlayer = (props) => React.createElement(
    React.Suspense,
    { fallback: React.createElement('div', { style: BLACK }) },
    React.createElement(WebPlayer, props)
);

module.exports = hasNativePlayer ? NativePlayer : LazyWebPlayer;
