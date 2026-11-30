// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import MainNavBars from 'stremio/components/MainNavBars';
import { getAudioPreference, setAudioPreference, clearTitleChoices, getMaxQuality, setMaxQuality } from 'stremio/services/AutoSource';
import { clearBadges } from 'stremio/services/AudioBadges/audioBadges';
import PcBoost from './PcBoost';
import GoogleAccount from './GoogleAccount';
import styles from './MyStreamSettings.less';

type Option<T> = { value: T, label: string };

// MyStream é só PT-BR por enquanto (ver AutoPlay/strings.ts)
const TEXT = {
    title: 'Ajustes',
    audioTitle: 'Áudio padrão',
    audioHint: 'Usado nos títulos em que você ainda não escolheu dublado ou legendado.',
    qualityTitle: 'Qualidade máxima',
    qualityHint: 'Automática usa o melhor que esta TV mostra. Se a internet for lenta, escolha 720p.',
    dataTitle: 'Dados do app',
    dataHint: 'Use se algo parecer desatualizado.',
    forgetAudio: 'Esquecer áudio das séries',
    recalcBadges: 'Recalcular selos dub/leg',
    forgotAudio: 'Escolhas de áudio por série apagadas.',
    recalculated: 'Selos dub/leg apagados. Eles voltam aos poucos.',
    aboutTitle: 'Sobre',
    about: (version: string, commit: string) => `MyStream ${version} (${commit}). Software livre (GPL-2.0), baseado no Stremio Web.`,
};

const AUDIO: Option<'dub' | 'sub'>[] = [
    { value: 'dub', label: 'Dublado' },
    { value: 'sub', label: 'Legendado' },
];
const QUALITY: Option<string>[] = [
    { value: 'auto', label: 'Automática' },
    { value: '1080', label: '1080p' },
    { value: '720', label: '720p' },
];

type RowProps<T> = {
    title: string,
    hint: string,
    options: Option<T>[],
    value: T,
    onSelect: (value: T) => void,
    firstRef?: React.Ref<HTMLElement>,
};

const ChoiceRow = <T extends string>({ title, hint, options, value, onSelect, firstRef }: RowProps<T>) => (
    <section className={styles['row']}>
        <div className={styles['text']}>
            <h2 className={styles['row-title']}>{title}</h2>
            <p className={styles['hint']}>{hint}</p>
        </div>
        <div className={styles['choices']} role={'radiogroup'} aria-label={title}>
            {options.map((option, index) => (
                <Button
                    key={option.value}
                    ref={index === 0 ? firstRef : undefined}
                    className={classNames(styles['choice'], { [styles['on']]: option.value === value })}
                    role={'radio'}
                    aria-checked={option.value === value}
                    onClick={() => onSelect(option.value)}
                >
                    {option.label}
                </Button>
            ))}
        </div>
    </section>
);

// Ajustes do MyStream: só o que faz sentido na TV (sem conta, Trakt, addons ou atalhos).
const MyStreamSettings = () => {
    const firstRef = useRef<HTMLElement>(null);
    const [audio, setAudio] = useState(() => getAudioPreference(null) as 'dub' | 'sub');
    const [quality, setQuality] = useState(() => getMaxQuality() as string);
    const [done, setDone] = useState<string | null>(null);

    useEffect(() => {
        firstRef.current?.focus({ preventScroll: true });
    }, []);
    useEffect(() => {
        if (done === null) return;
        const timer = setTimeout(() => setDone(null), 2500);
        return () => clearTimeout(timer);
    }, [done]);

    const onAudio = useCallback((value: 'dub' | 'sub') => {
        setAudioPreference(null, value);
        setAudio(value);
    }, []);
    const onQuality = useCallback((value: string) => {
        setMaxQuality(value);
        setQuality(value);
    }, []);
    const onClearChoices = useCallback(() => {
        clearTitleChoices();
        setDone(TEXT.forgotAudio);
    }, []);
    const onClearBadges = useCallback(() => {
        clearBadges();
        setDone(TEXT.recalculated);
    }, []);

    return (
        <MainNavBars className={styles['settings-container']} route={'settings'}>
            <div className={styles['settings-content']}>
                <h1 className={styles['title']}>{TEXT.title}</h1>
                <ChoiceRow
                    title={TEXT.audioTitle}
                    hint={TEXT.audioHint}
                    options={AUDIO}
                    value={audio}
                    onSelect={onAudio}
                    firstRef={firstRef}
                />
                <ChoiceRow
                    title={TEXT.qualityTitle}
                    hint={TEXT.qualityHint}
                    options={QUALITY}
                    value={quality}
                    onSelect={onQuality}
                />
                <GoogleAccount />
                <PcBoost />
                <section className={styles['row']}>
                    <div className={styles['text']}>
                        <h2 className={styles['row-title']}>{TEXT.dataTitle}</h2>
                        <p className={styles['hint']}>{done ?? TEXT.dataHint}</p>
                    </div>
                    <div className={styles['choices']}>
                        <Button className={styles['choice']} onClick={onClearChoices}>{TEXT.forgetAudio}</Button>
                        <Button className={styles['choice']} onClick={onClearBadges}>{TEXT.recalcBadges}</Button>
                    </div>
                </section>
                <section className={classNames(styles['row'], styles['about'])}>
                    <div className={styles['text']}>
                        <h2 className={styles['row-title']}>{TEXT.aboutTitle}</h2>
                        <p className={styles['hint']}>{TEXT.about(String(process.env.VERSION), String(process.env.COMMIT_HASH).slice(0, 7))}</p>
                    </div>
                </section>
            </div>
        </MainNavBars>
    );
};

export default MyStreamSettings;
