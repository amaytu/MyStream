// Copyright (C) 2026 MyStream contributors — GPL-2.0

const parseStream = require('./parseStream');
const scoreStream = require('./scoreStream');
const selectStreams = require('./selectStreams');
const deviceCapabilities = require('./deviceCapabilities');
const { getAudioPreference, setAudioPreference } = require('./audioPreference');
const { availableAudio, audioBadge } = require('./availableAudio');

module.exports = { parseStream, scoreStream, selectStreams, deviceCapabilities, getAudioPreference, setAudioPreference, availableAudio, audioBadge };
