// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import type { Audio } from './useAutoSource';
import strings from './strings';
import styles from './AutoPlay.less';

type Props = {
    className?: string,
    value: Audio,
    onSelect: (audio: Audio) => void,
};

const OPTIONS: Audio[] = ['dub', 'sub'];

const AudioToggle = ({ className, value, onSelect }: Props) => (
    <div className={classNames(className, styles['audio-toggle'])} role={'group'} aria-label={strings.audioLabel}>
        {
            OPTIONS.map((audio) => (
                <Button
                    key={audio}
                    className={classNames(styles['audio-option'], { [styles['selected']]: audio === value })}
                    aria-pressed={audio === value}
                    onClick={() => onSelect(audio)}
                >
                    {strings[audio]}
                </Button>
            ))
        }
    </div>
);

export default AudioToggle;
