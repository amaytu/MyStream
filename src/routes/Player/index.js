// Copyright (C) 2017-2023 Smart code 203358507
// MyStream (2026): no app da TV usa o player nativo (window.MyStreamTV.play)

const Player = require('./Player');
const NativePlayer = require('./NativePlayer');

const hasNativePlayer = typeof window !== 'undefined' && window.MyStreamTV !== undefined && typeof window.MyStreamTV.play === 'function';

module.exports = hasNativePlayer ? NativePlayer : Player;
