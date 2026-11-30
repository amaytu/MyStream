// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Manda ao PC Boost (via ponte nativa) os add-ons de streams instalados nesta TV. Assim o PC
// também passa na frente as fontes do Mico-Leão, FenixFlix, CineTorrent… e usa a SUA
// configuração do Torrentio. Só no app da TV; o PC recebe pela rede local.

const React = require('react');
const { useProfile } = require('stremio/common');
const { streamAddonUrls } = require('./pcBoostAddons');

const PcBoostUpstreams = () => {
    const profile = useProfile();
    const urls = React.useMemo(() => JSON.stringify(streamAddonUrls(profile.addons || [])), [profile.addons]);
    React.useEffect(() => {
        const bridge = typeof window !== 'undefined' ? window.MyStreamTV : undefined;
        if (!bridge || typeof bridge.boostUpstreams !== 'function') return;
        try {
            bridge.boostUpstreams(urls);
        } catch (_) {
            // ponte antiga (APK anterior): sem PC Boost
        }
    }, [urls]);
    return null;
};

module.exports = PcBoostUpstreams;
