// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import MainNavBars from 'stremio/components/MainNavBars';
import { getAudioPreference, setAudioPreference, clearTitleChoices, getMaxQuality, setMaxQuality } from 'stremio/services/AutoSource';
import { clearBadges } from 'stremio/services/AudioBadges/audioBadges';
import PcBoost from './PcBoost';
import { bridge as updateBridge, readStatus as readUpdate, describe as describeUpdate, canInstall } from 'stremio/services/AppUpdate';
import GoogleAccount from './GoogleAccount';
import SubtitleAccounts from './SubtitleAccounts';
import { listProfiles, initialOf } from 'stremio/services/Profiles';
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
    profilesTitle: 'Perfil',
    profilesHint: (name: string, count: number) => `Assistindo como ${name}. ${count > 1 ? `${count} perfis nesta conta.` : 'Crie perfis para cada pessoa da casa ter o próprio histórico.'}`,
    switchProfile: 'Trocar perfil',
    aboutTitle: 'Sobre',
    checkUpdate: 'Procurar atualização',
    checkingUpdate: 'Procurando…',
    installUpdate: (version: string) => `Atualizar para ${version}`,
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
type UpdateStatus = { state: string, current: string, latest: string | null, newer?: boolean, progress: number, lastCheckAt?: number, error?: string } | null;

// Sobre: versão instalada, situação da atualização e o botão para procurar/instalar
const useUpdate = () => {
    const target = updateBridge();
    const [status, setStatus] = useState<UpdateStatus>(() => readUpdate());
    useEffect(() => {
        if (target === null) return;
        const timer = setInterval(() => setStatus(readUpdate()), 1000);
        return () => clearInterval(timer);
    }, [target]);
    const check = useCallback(() => target?.updateCheck?.(true), [target]);
    const install = useCallback(() => target?.updateInstall?.(), [target]);
    return { available: target !== null, status, check, install };
};

const MyStreamSettings = () => {
    const firstRef = useRef<HTMLElement>(null);
    const update = useUpdate();
    // perfis só no app da TV (a troca depende da abertura do app)
    const tvApp = typeof (window as unknown as { MyStreamTV?: object }).MyStreamTV === 'object';
    const profiles = listProfiles();
    const currentProfile = profiles.list.find((profile: { id: string }) => profile.id === profiles.active) ?? profiles.list[0];
    const onSwitchProfile = useCallback(() => window.dispatchEvent(new Event('mystream-profiles')), []);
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
                {
                    tvApp &&
                    <section className={styles['row']}>
                        <div className={classNames(styles['text'], styles['account'])}>
                            <span className={styles['profile-avatar']} style={{ backgroundColor: currentProfile.color }}>
                                {initialOf(currentProfile.name)}
                                {
                                    currentProfile.avatar?.url ?
                                        <img className={styles['profile-photo']} src={currentProfile.avatar.url} alt={''} decoding={'async'} draggable={false} onError={(event) => (event.currentTarget.style.display = 'none')} />
                                        : null
                                }
                            </span>
                            <div className={styles['account-text']}>
                                <h2 className={styles['row-title']}>{TEXT.profilesTitle}</h2>
                                <p className={styles['hint']}>{TEXT.profilesHint(currentProfile.name, profiles.list.length)}</p>
                            </div>
                        </div>
                        <div className={styles['choices']}>
                            <Button className={styles['choice']} onClick={onSwitchProfile}>{TEXT.switchProfile}</Button>
                        </div>
                    </section>
                }
                <GoogleAccount />
                <PcBoost />
                <SubtitleAccounts />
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
                        {update.status !== null && describeUpdate(update.status) ? <p className={styles['hint']}>{describeUpdate(update.status)}</p> : null}
                    </div>
                    {
                        update.available &&
                        <div className={styles['choices']}>
                            {
                                canInstall(update.status) ?
                                    <Button className={classNames(styles['choice'], styles['on'])} onClick={update.install}>{TEXT.installUpdate(update.status?.latest ?? '')}</Button>
                                    :
                                    <Button className={styles['choice']} disabled={update.status?.state === 'checking' || update.status?.state === 'downloading'} onClick={update.check}>{update.status?.state === 'checking' ? TEXT.checkingUpdate : TEXT.checkUpdate}</Button>
                            }
                        </div>
                    }
                </section>
            </div>
        </MainNavBars>
    );
};

export default MyStreamSettings;
