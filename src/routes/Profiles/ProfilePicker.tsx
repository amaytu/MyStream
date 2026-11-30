// Copyright (C) 2026 MyStream contributors — GPL-2.0

// "Quem está assistindo?": escolher, criar (com teclado na tela) e excluir perfis.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { LETTERS, applyKey } from 'stremio/routes/Search/TvKeyboard/keyboardText';
import { initialOf, MAX_PROFILES } from 'stremio/services/Profiles';
import styles from './ProfilePicker.less';

type Profile = { id: string, name: string, color: string };

type Props = {
    profiles: { active: string, list: Profile[] },
    // perfil sendo aberto (troca com recarga): mostra "Abrindo…"
    opening: string | null,
    onChoose: (id: string) => void,
    onCreate: (name: string) => void,
    onDelete: (id: string) => void,
};

const TEXT = {
    title: 'Quem está assistindo?',
    plus: '+',
    add: 'Adicionar perfil',
    manage: 'Gerenciar perfis',
    done: 'Pronto',
    manageHint: 'Escolha um perfil para excluir. O perfil em uso não pode ser excluído.',
    inUse: 'em uso',
    newTitle: 'Nome do novo perfil',
    placeholder: 'Digite o nome',
    space: 'Espaço',
    erase: 'Apagar',
    create: 'Criar perfil',
    cancel: 'Cancelar',
    confirm: (name: string) => `Excluir o perfil "${name}"?`,
    confirmHint: 'O histórico, o Continuar assistindo e o Assistir mais tarde dele serão apagados em todas as TVs.',
    delete: 'Excluir',
    opening: (name: string) => `Abrindo o perfil de ${name}…`,
};

type Mode = 'pick' | 'manage' | 'add' | { confirm: Profile };

const Avatar = ({ profile, big = false }: { profile: Profile, big?: boolean }) => (
    <span className={classNames(styles['avatar'], { [styles['big']]: big })} style={{ backgroundColor: profile.color }}>
        {initialOf(profile.name)}
    </span>
);

const ProfilePicker = ({ profiles, opening, onChoose, onCreate, onDelete }: Props) => {
    const [mode, setMode] = useState<Mode>('pick');
    const [name, setName] = useState('');
    const rootRef = useRef<HTMLDivElement>(null);

    // foco previsível: perfil em uso / 1ª tecla / botão de confirmar
    useEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        const target = root.querySelector<HTMLElement>('[data-autofocus="true"]') ?? root.querySelector<HTMLElement>('[tabindex]');
        target?.focus();
    }, [mode]);

    const press = useCallback((key: string) => setName((current) => applyKey(current, key).slice(0, 20)), []);
    const create = useCallback(() => {
        if (name.trim().length === 0) return;
        onCreate(name.trim());
        setName('');
    }, [name, onCreate]);

    const openingProfile = opening !== null ? profiles.list.find((profile) => profile.id === opening) ?? null : null;
    if (openingProfile !== null) {
        return (
            <div ref={rootRef} className={styles['picker']}>
                <div className={styles['opening']}>
                    <Avatar profile={openingProfile} big={true} />
                    <p className={styles['opening-label']}>{TEXT.opening(openingProfile.name)}</p>
                </div>
            </div>
        );
    }

    if (mode === 'add') {
        return (
            <div ref={rootRef} className={styles['picker']}>
                <div className={styles['add']}>
                    <h1 className={styles['title']}>{TEXT.newTitle}</h1>
                    <div className={styles['typed']}>{name.length > 0 ? name.replace(/(^|\s)(\S)/g, (_, space: string, letter: string) => space + letter.toUpperCase()) : <span className={styles['placeholder']}>{TEXT.placeholder}</span>}</div>
                    <div className={styles['keys']}>
                        {LETTERS.map((letter: string, index: number) => (
                            <Button key={letter} className={styles['key']} data-autofocus={index === 0 ? 'true' : undefined} onClick={() => press(letter)}>
                                {letter}
                            </Button>
                        ))}
                        <Button className={classNames(styles['key'], styles['wide'])} onClick={() => press('space')}>{TEXT.space}</Button>
                        <Button className={classNames(styles['key'], styles['wide'])} onClick={() => press('backspace')}>{TEXT.erase}</Button>
                    </div>
                    <div className={styles['actions']}>
                        <Button className={classNames(styles['action'], styles['primary'])} disabled={name.trim().length === 0} onClick={create}>{TEXT.create}</Button>
                        <Button className={styles['action']} onClick={() => setMode('pick')}>{TEXT.cancel}</Button>
                    </div>
                </div>
            </div>
        );
    }

    if (typeof mode === 'object') {
        return (
            <div ref={rootRef} className={styles['picker']}>
                <div className={styles['confirm']}>
                    <Avatar profile={mode.confirm} big={true} />
                    <h1 className={styles['title']}>{TEXT.confirm(mode.confirm.name)}</h1>
                    <p className={styles['hint']}>{TEXT.confirmHint}</p>
                    <div className={styles['actions']}>
                        <Button className={styles['action']} data-autofocus={'true'} onClick={() => setMode('manage')}>{TEXT.cancel}</Button>
                        <Button
                            className={classNames(styles['action'], styles['danger'])}
                            onClick={() => {
                                onDelete(mode.confirm.id);
                                setMode('pick');
                            }}
                        >
                            {TEXT.delete}
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    const managing = mode === 'manage';
    return (
        <div ref={rootRef} className={styles['picker']}>
            <h1 className={styles['title']}>{TEXT.title}</h1>
            {managing ? <p className={styles['hint']}>{TEXT.manageHint}</p> : null}
            <div className={styles['grid']}>
                {profiles.list.map((profile) => {
                    const active = profile.id === profiles.active;
                    return (
                        <Button
                            key={profile.id}
                            className={classNames(styles['tile'], { [styles['disabled']]: managing && active })}
                            data-autofocus={active ? 'true' : undefined}
                            onClick={() => {
                                if (!managing) onChoose(profile.id);
                                else if (!active) setMode({ confirm: profile });
                            }}
                        >
                            <Avatar profile={profile} />
                            <span className={styles['name']}>{profile.name}</span>
                            {managing && active ? <span className={styles['tag']}>{TEXT.inUse}</span> : null}
                        </Button>
                    );
                })}
                {
                    !managing && profiles.list.length < MAX_PROFILES &&
                    <Button className={styles['tile']} onClick={() => setMode('add')}>
                        <span className={classNames(styles['avatar'], styles['plus'])}>{TEXT.plus}</span>
                        <span className={styles['name']}>{TEXT.add}</span>
                    </Button>
                }
            </div>
            {
                profiles.list.length > 1 &&
                <Button className={styles['manage']} onClick={() => setMode(managing ? 'pick' : 'manage')}>
                    {managing ? TEXT.done : TEXT.manage}
                </Button>
            }
        </div>
    );
};

export default ProfilePicker;
