// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useEffect, useState } from 'react';
import { cachedName, loadPt, supports } from './index';

/**
 * Nome do cartão em português. Já conhecido: na hora. Se não, busca quando o cartão aparece na
 * tela (como o selo dub/leg). Sem tradução, fica o nome original.
 */
const usePtName = (ref: React.RefObject<HTMLElement | null>, type: unknown, id: unknown, name: string | undefined): string | undefined => {
    const valid = supports(type, id);
    const [ptName, setPtName] = useState<string | undefined>(() => (valid ? cachedName(type, id) : undefined));

    useEffect(() => {
        if (!valid) {
            setPtName(undefined);
            return;
        }
        const known = cachedName(type, id);
        setPtName(known);
        const element = ref.current;
        if (known !== undefined || !element || typeof IntersectionObserver !== 'function') return;
        let cancelled = false;
        const observer = new IntersectionObserver((entries) => {
            if (!entries.some((entry) => entry.isIntersecting)) return;
            observer.disconnect();
            loadPt(type, id).then((pt: { name: string | null } | null) => {
                if (!cancelled) setPtName(pt?.name ?? '');
            });
        }, { rootMargin: '200px' });
        observer.observe(element);
        return () => {
            cancelled = true;
            observer.disconnect();
        };
    }, [ref, valid, type, id]);

    return typeof ptName === 'string' && ptName.length > 0 ? ptName : name;
};

export default usePtName;
