// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { useEffect, useRef, useState } from 'react';
import useProfile from 'stremio/common/useProfile'; // direto: 'stremio/common' fecharia um ciclo
import styles from './EpisodeStill.less';

type Props = {
    label: string,
    src: string,
};

// Cartão focado do Continuar assistindo: mostra a cena do episódio por cima do pôster. A imagem só
// é pedida no foco (não ocupa memória dos outros cartões) e aparece por opacidade.
const EpisodeStill = ({ label, src }: Props) => {
    const ref = useRef<HTMLDivElement>(null);
    const [focused, setFocused] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const { settings: { hideSpoilers } } = useProfile();
    useEffect(() => {
        const card = ref.current?.closest('a, [tabindex]');
        if (!card) return;
        const onFocus = () => setFocused(true);
        const onBlur = () => {
            setFocused(false);
            setLoaded(false);
        };
        card.addEventListener('focus', onFocus);
        card.addEventListener('blur', onBlur);
        if (card === document.activeElement) onFocus();
        return () => {
            card.removeEventListener('focus', onFocus);
            card.removeEventListener('blur', onBlur);
        };
    }, []);

    return (
        <div ref={ref} className={styles['episode-still']}>
            {
                focused && !hideSpoilers ?
                    <img className={styles['image']} style={{ opacity: loaded ? 1 : 0 }} src={src} alt={''} decoding={'async'} onLoad={() => setLoaded(true)} onError={() => setLoaded(false)} />
                    :
                    null
            }
            <div className={styles['label']} style={{ opacity: focused ? 1 : 0 }}>{label}</div>
        </div>
    );
};

export default EpisodeStill;
