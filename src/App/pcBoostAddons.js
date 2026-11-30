// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Quais add-ons instalados vão para o PC Boost (puro, testável sem React).

const PC_BOOST_ID = 'community.mystream.boost';

const hasStreams = (manifest) => (manifest.resources || []).some((resource) => (
    resource === 'stream' || (resource && resource.name === 'stream')
));

const streamAddonUrls = (addons) => addons
    .filter((addon) => addon.manifest && addon.manifest.id !== PC_BOOST_ID && hasStreams(addon.manifest))
    .map((addon) => addon.transportUrl)
    .filter((url) => typeof url === 'string' && /^https?:\/\//.test(url) && url.endsWith('/manifest.json'))
    .filter((url) => !/127\.0\.0\.1|localhost/.test(url));

module.exports = { streamAddonUrls };
