// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { useRef } from 'react';
import useAudioBadge from 'stremio/services/AudioBadges/useAudioBadge';
import styles from './styles.less';

type Props = {
    type: unknown,
    id: unknown,
};

// Selo no canto inferior direito da capa: "dub", "leg" ou "dub/leg".
const AudioBadge = ({ type, id }: Props) => {
    const ref = useRef<HTMLDivElement>(null);
    const badge = useAudioBadge(ref, type, id);
    return (
        <div ref={ref} className={styles['audio-badge-layer']} aria-hidden={badge === null}>
            {badge !== null ? <span className={styles['audio-badge']}>{badge}</span> : null}
        </div>
    );
};

export default AudioBadge;
