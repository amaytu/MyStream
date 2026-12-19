// Copyright (C) 2026 MyStream contributors — GPL-2.0

const parseStream = require('./parseStream');
const scoreStream = require('./scoreStream');
const selectStreams = require('./selectStreams');
const deviceCapabilities = require('./deviceCapabilities');
const { getAudioPreference, setAudioPreference, hasAudioChoice, clearTitleChoices } = require('./audioPreference');
const { getMaxQuality, setMaxQuality } = require('./userSettings');
const { availableAudio, audioBadge } = require('./availableAudio');
const { prewarmTorrent } = require('./prewarm');
const { rememberFallbacks, fallbacksFor } = require('./playSession');
const { pickNextEpisode, prewarmNextEpisode, streamOrigin } = require('./prewarmNext');

module.exports = { parseStream, scoreStream, selectStreams, deviceCapabilities, getAudioPreference, setAudioPreference, hasAudioChoice, clearTitleChoices, getMaxQuality, setMaxQuality, availableAudio, audioBadge, prewarmTorrent, rememberFallbacks, fallbacksFor, pickNextEpisode, prewarmNextEpisode, streamOrigin };
