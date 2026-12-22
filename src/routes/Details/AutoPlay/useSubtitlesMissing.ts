// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useEffect, useState } from 'react';
import useProfile from 'stremio/common/useProfile';
import { subtitleUrlsFor } from 'stremio/services/AudioBadges/audioBadges';
import { findSubtitles } from 'stremio/services/AudioBadges/compute';
import { searchAccountSubtitles } from '../../Player/accountSubtitles';

/**
 * Não existe legenda em português para este filme/episódio? Só diz que sim depois de perguntar aos
 * addons e às contas de legenda; na dúvida (sem resposta, sem addon que atenda), false.
 * @param enabled há fonte com o áudio original e nenhuma já traz a legenda
 */
const useSubtitlesMissing = (type: string, videoId: string, enabled: boolean): boolean => {
    const { addons } = useProfile();
    const key = `${type}:${videoId}`;
    const [missingKey, setMissingKey] = useState<string | null>(null);
    useEffect(() => {
        const urls = enabled ? subtitleUrlsFor(addons, type, videoId) : [];
        if (urls.length === 0) return;
        let cancelled = false;
        (async () => {
            const { found, failed } = await findSubtitles(urls, window.fetch.bind(window));
            if (found || failed) return;
            const fromAccounts = await searchAccountSubtitles(videoId) as unknown[];
            if (!cancelled && fromAccounts.length === 0) setMissingKey(key);
        })();
        return () => {
            cancelled = true;
        };
    }, [enabled, key]); // eslint-disable-line react-hooks/exhaustive-deps
    return enabled && missingKey === key;
};

export default useSubtitlesMissing;
