// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Entrada do Web Worker do core: o do Stremio, com o fetch ajustado (streamHeaders).
const { wrapFetch } = require('./streamHeaders');

self.fetch = wrapFetch(self.fetch.bind(self));

require('@stremio/stremio-core-web/worker');
