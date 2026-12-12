// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useEffect, useMemo, useState } from 'react';
import { applyPt, loadPt, supports } from './index';

// Espera no máximo isto pela tradução antes de mostrar a sinopse original.
const WAIT_MS = 1500;

type Meta = { id: string, type: string };

/**
 * Título da tela de detalhes com nome, sinopse, logo e episódios em português (o que o TMDB
 * tiver; o resto fica original). `ready`: a tradução chegou ou desistiu de esperar — antes disso
 * a sinopse fica escondida, para não aparecer em inglês e trocar logo depois.
 */
const usePtMeta = <T extends Meta>(meta: T | null): { meta: T | null, ready: boolean } => {
    const key = meta !== null ? `${meta.type}:${meta.id}` : null;
    const valid = meta !== null && supports(meta.type, meta.id);
    const [result, setResult] = useState<{ key: string, pt: unknown, done: boolean } | null>(null);

    useEffect(() => {
        if (key === null || !valid) return;
        let cancelled = false;
        const timer = setTimeout(() => {
            if (!cancelled) setResult((current) => (current !== null && current.key === key ? current : { key, pt: null, done: true }));
        }, WAIT_MS);
        const [type, id] = [meta!.type, meta!.id];
        loadPt(type, id).then((pt: unknown) => {
            if (cancelled) return;
            clearTimeout(timer);
            setResult({ key, pt, done: true });
        });
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [key, valid]); // eslint-disable-line react-hooks/exhaustive-deps

    const current = result !== null && result.key === key ? result : null;
    const translated = useMemo(() => (
        meta !== null && current !== null && current.pt !== null ? applyPt(meta, current.pt) as T : meta
    ), [meta, current]);
    return { meta: translated, ready: !valid || current !== null };
};

export default usePtMeta;
