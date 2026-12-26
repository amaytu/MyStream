// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useEffect, useMemo, useRef, useState } from 'react';
import useProfile from 'stremio/common/useProfile';
import { cached, checkable, requestBadge } from '../AudioBadges/audioBadges';
import { cachedKids, isKidsProfile, loadKids } from '../Kids';
import { splitWatchable } from './watchable';

type Item = { id: string, type: string };
type Watchable<T> = { items: T[], pending: boolean };

// junta as respostas que chegam perto uma da outra num redesenho só
const REFRESH_MS = 250;

/**
 * Os títulos da lista que dá para assistir em português (dublado, ou legendado com legenda).
 * No perfil infantil, só os feitos para criança ou para a família (services/Kids).
 * O que falta conferir é pedido aos poucos, na ordem; `pending` = ainda há títulos por conferir.
 * @param limit quantos a tela mostra: atingido, para de consultar
 */
const useWatchable = <T extends Item>(items: T[], limit = Infinity): Watchable<T> => {
    const { addons } = useProfile();
    const [kids] = useState(() => isKidsProfile());
    const [version, setVersion] = useState(0);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const mountedRef = useRef(true);
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            if (timerRef.current !== null) clearTimeout(timerRef.current);
            timerRef.current = null;
        };
    }, []);

    // O que já foi decidido vale até a tela fechar: a lista não encolhe quando o guardado vence,
    // nem ganha um título no meio quando a legenda aparece depois.
    const decidedRef = useRef(new Map<string, boolean>());
    const result = useMemo(() => splitWatchable(items, (item: T) => {
        const key = `${item.type}:${item.id}`;
        const decided = decidedRef.current.get(key);
        if (decided !== undefined) return decided;
        if (kids) {
            const friendly = cachedKids(item.type, item.id);
            if (friendly !== true) {
                if (friendly === false) decidedRef.current.set(key, false);
                return friendly;
            }
        }
        // canais, e qualquer título quando não há addon para perguntar: não dá para conferir
        if (!checkable(addons, item.type, item.id)) return true;
        const known = cached(key);
        if (known === null) return undefined;
        const show = known.badge !== null || known.unknown;
        decidedRef.current.set(key, show);
        return show;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- version avisa que chegou resposta nova no cache
    }, limit), [items, addons, kids, limit, version]);

    const nextKey = result.next.map((item) => `${item.type}:${item.id}`).join('|');
    useEffect(() => {
        result.next.forEach((item) => {
            const childCheck = kids && cachedKids(item.type, item.id) === undefined;
            const check: Promise<unknown> = childCheck ?
                loadKids(item.type, item.id).then((friendly) => {
                    // sem resposta do serviço: fica de fora só até a tela fechar
                    if (!friendly) decidedRef.current.set(`${item.type}:${item.id}`, false);
                })
                :
                requestBadge(addons, item.type, item.id);
            check.then(() => {
                if (!mountedRef.current || timerRef.current !== null) return;
                timerRef.current = setTimeout(() => {
                    timerRef.current = null;
                    setVersion((value) => value + 1);
                }, REFRESH_MS);
            });
        });
    }, [nextKey, addons]); // eslint-disable-line react-hooks/exhaustive-deps

    return useMemo(() => ({ items: result.items as T[], pending: result.pending }), [result]);
};

export default useWatchable;
