// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useEffect, useState } from 'react';
import useProfile from 'stremio/common/useProfile';
import { cached, requestBadge } from './audioBadges';

type Badge = 'dub' | 'leg' | 'dub/leg' | null;

/** Selo dub/leg de um cartão; só consulta os addons quando o cartão aparece na tela. */
const useAudioBadge = (ref: React.RefObject<HTMLElement | null>, type: unknown, id: unknown): Badge => {
    const profile = useProfile();
    const valid = (type === 'movie' || type === 'series') && typeof id === 'string' && id.length > 0;
    const key = valid ? `${type}:${id}` : null;
    const [badge, setBadge] = useState<Badge>(() => (key !== null ? (cached(key)?.badge ?? null) : null));

    useEffect(() => {
        const element = ref.current;
        if (!valid || !element) return;
        let cancelled = false;
        const observer = new IntersectionObserver((entries) => {
            if (!entries.some((entry) => entry.isIntersecting)) return;
            observer.disconnect();
            requestBadge(profile.addons, type as string, id as string).then((result: Badge) => {
                if (!cancelled) setBadge(result);
            });
        }, { rootMargin: '200px' });
        observer.observe(element);
        return () => {
            cancelled = true;
            observer.disconnect();
        };
    }, [valid, type, id, profile.addons, ref]);

    return badge;
};

export default useAudioBadge;
