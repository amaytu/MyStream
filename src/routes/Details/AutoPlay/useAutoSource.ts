// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useEffect, useMemo, useState } from 'react';
import useStreamingServer from 'stremio/common/useStreamingServer';
import { availableAudio, deviceCapabilities, selectStreams } from 'stremio/services/AutoSource';
import useStreamsByAddon from '../Streams/useStreamsByAddon';

export type Audio = 'dub' | 'sub';

export type RankedStream = {
    stream: Stream,
    kind: 'http' | 'torrent' | 'other',
    resolution: number | null,
    dubbed: boolean,
    dual: boolean,
    cached: boolean,
    score: number,
};

export type AutoSourceState = {
    // 'searching': addons ainda respondendo (pode já haver uma fonte provisória)
    // 'ready': todos responderam e a lista final foi medida
    // 'empty': todos responderam e nada serve para este idioma
    // 'no-addons': nenhum addon oferece streams para este título
    status: 'searching' | 'ready' | 'empty' | 'no-addons',
    best: RankedStream | null,
    fallbacks: RankedStream[],
    // havia torrents, mas sem streaming server eles não tocam
    needsServer: boolean,
    // versões que existem e tocam nesta TV (parcial enquanto os addons respondem)
    // (subbed: alguma legendada já traz a legenda em português)
    available: { dub: boolean, sub: boolean, subbed: boolean },
    // todos os addons já responderam
    complete: boolean,
};

type Ranked = {
    list: RankedStream[],
    final: boolean,
    audio: Audio,
    groups: unknown,
};

const useAutoSource = (streams: MetaDetails['streams'], audio: Audio): AutoSourceState => {
    const streamingServer = useStreamingServer();
    const serverReady = streamingServer.settings !== null && streamingServer.settings.type === 'Ready';
    const { groups, loadingCount } = useStreamsByAddon(streams);
    const device = useMemo(() => deviceCapabilities({ streamingServerReady: serverReady, nativePlayer: false }), [serverReady]);
    const [ranked, setRanked] = useState<Ranked>({ list: [], final: false, audio, groups });

    useEffect(() => {
        let cancelled = false;
        const final = loadingCount === 0;
        // Enquanto os addons respondem, ordena sem medir (barato). A medição de latência
        // acontece uma vez, quando a lista está completa.
        selectStreams(groups, { audio, device, probe: final ? undefined : false })
            .then((list) => {
                // selectStreams é JS: o tipo inferido não conhece o formato exato
                if (!cancelled) setRanked({ list: list as unknown as RankedStream[], final, audio, groups });
            })
            .catch(() => {
                if (!cancelled) setRanked({ list: [], final, audio, groups });
            });
        return () => {
            cancelled = true;
        };
    }, [groups, loadingCount, audio, device]);

    return useMemo((): AutoSourceState => {
        // Rodada do outro idioma não serve. Rodada anterior do mesmo idioma continua valendo
        // como provisória enquanto a nova é medida, para o botão não piscar.
        const sameAudio = ranked.audio === audio;
        const current = sameAudio && ranked.groups === groups;
        const [best = null, ...fallbacks] = sameAudio ? ranked.list : [];
        const needsServer = !device.torrents && groups.some(({ streams }) => streams.some((stream) => typeof stream.infoHash === 'string'));
        let status: AutoSourceState['status'] = 'searching';
        if (streams.length === 0) status = 'no-addons';
        else if (current && ranked.final && loadingCount === 0) status = best !== null ? 'ready' : 'empty';
        const available = availableAudio(groups, device);
        return { status, best, fallbacks, needsServer, available, complete: loadingCount === 0 };
    }, [ranked, audio, streams.length, loadingCount, groups, device]);
};

export default useAutoSource;
