// Copyright (C) 2026 MyStream contributors — GPL-2.0

// "Quem está assistindo?" no estilo Netflix: escolher, criar, editar (nome e foto) e excluir
// perfis, tudo com o controle remoto (teclado na tela, grade de fotos).
//
// Fotos: bonecos do DiceBear (./avatars). Perfil novo já ganha um sorteado; "Sortear" troca.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { LETTERS, applyKey } from 'stremio/routes/Search/TvKeyboard/keyboardText';
import { initialOf, MAX_PROFILES, randomAvatar } from 'stremio/services/Profiles';
import { avatarGallery } from './avatars';
import styles from './ProfilePicker.less';

type Photo = { url: string, title: string };
type Profile = { id: string, name: string, color: string, avatar?: Photo, kids?: boolean };
type Changes = { name?: string, avatar?: Photo | null, kids?: boolean };

type Props = {
    profiles: { active: string, list: Profile[] },
    // perfil sendo aberto (troca com recarga): mostra "Abrindo…"
    opening: string | null,
    onChoose: (id: string) => void,
    onCreate: (name: string, avatar: Photo | null, kids: boolean) => void,
    onUpdate: (id: string, changes: Changes) => void,
    onDelete: (id: string) => void,
};

const TEXT = {
    title: 'Quem está assistindo?',
    manageTitle: 'Gerenciar perfis',
    plus: '+',
    add: 'Adicionar perfil',
    manage: 'Gerenciar perfis',
    done: 'Pronto',
    manageHint: 'Escolha um perfil para mudar o nome, a foto ou excluir.',
    newTitle: 'Nome do novo perfil',
    renameTitle: 'Nome do perfil',
    placeholder: 'Digite o nome',
    space: 'Espaço',
    erase: 'Apagar',
    create: 'Criar perfil',
    ok: 'OK',
    cancel: 'Cancelar',
    editTitle: 'Editar perfil',
    changePhoto: 'Trocar foto',
    save: 'Salvar',
    deleteProfile: 'Excluir perfil',
    activeHint: 'Este é o perfil em uso. Para excluí-lo, entre em outro perfil primeiro.',
    photoTitle: (name: string) => `Escolha uma foto para ${name}`,
    photoHint: 'Escolha um personagem.',
    shuffle: 'Sortear',
    noPhoto: 'Só a inicial',
    noGallery: 'Sem imagens agora (sem internet?). Use a inicial ou tente mais tarde.',
    confirm: (name: string) => `Excluir o perfil "${name}"?`,
    confirmHint: 'O histórico, o Continuar assistindo e o Assistir mais tarde dele serão apagados em todas as TVs.',
    delete: 'Excluir',
    kids: 'Perfil infantil',
    kidsHint: 'Mostra só filmes, desenhos e séries para crianças e para a família.',
    kidsBadge: 'Infantil',
    on: 'Ligado',
    off: 'Desligado',
    opening: (name: string) => `Abrindo o perfil de ${name}…`,
};

// rascunho da edição: só vai para o perfil no "Salvar"
type Draft = { id: string, name: string, avatar: Photo | null, kids: boolean };
type Mode =
    | { kind: 'pick' }
    | { kind: 'manage' }
    | { kind: 'add' }
    | { kind: 'edit', draft: Draft }
    | { kind: 'rename', draft: Draft }
    | { kind: 'photo', draft: Draft }
    | { kind: 'confirm', draft: Draft };

const PICK: Mode = { kind: 'pick' };
const MANAGE: Mode = { kind: 'manage' };

/** Tela de cima (Voltar do controle); null na escolha de perfis, onde o Voltar sai do app. */
const parentOf = (mode: Mode): Mode | null => {
    switch (mode.kind) {
        case 'pick': return null;
        case 'manage':
        case 'add': return PICK;
        case 'edit': return MANAGE;
        default: return { kind: 'edit', draft: mode.draft };
    }
};

const capitalize =(text: string) => text.replace(/(^|\s)(\S)/g, (_, space: string, letter: string) => space + letter.toUpperCase());

/** Foto do perfil; sem foto (ou se a imagem falhar) mostra a inicial sobre a cor. */
const Avatar = ({ name, color, avatar, big = false }: { name: string, color: string, avatar?: Photo | null, big?: boolean }) => {
    const [broken, setBroken] = useState(false);
    useEffect(() => setBroken(false), [avatar?.url]);
    const photo = avatar && !broken ? avatar : null;
    return (
        <span className={classNames(styles['avatar'], { [styles['big']]: big })} style={{ backgroundColor: color }}>
            {
                photo ?
                    <img className={styles['photo']} src={photo.url} alt={''} decoding={'async'} draggable={false} onError={() => setBroken(true)} />
                    :
                    initialOf(name)
            }
        </span>
    );
};

/** Liga/desliga o perfil infantil. */
const KidsToggle = ({ value, onToggle }: { value: boolean, onToggle: () => void }) => (
    <Button className={classNames(styles['toggle'], { [styles['on']]: value })} role={'switch'} aria-checked={value} onClick={onToggle}>
        <span className={styles['toggle-text']}>
            <span className={styles['toggle-label']}>{TEXT.kids}</span>
            <span className={styles['toggle-hint']}>{TEXT.kidsHint}</span>
        </span>
        <span className={styles['toggle-value']}>{value ? TEXT.on : TEXT.off}</span>
    </Button>
);

/** Teclado na tela para o nome (o mesmo da busca, só letras). */
const NameKeyboard = ({ title, initial, confirmLabel, onConfirm, onCancel, children }: { title: string, initial: string, confirmLabel: string, onConfirm: (name: string) => void, onCancel: () => void, children?: React.ReactNode }) => {
    const [name, setName] = useState(initial.toLowerCase());
    const press = useCallback((key: string) => setName((current) => applyKey(current, key).slice(0, 20)), []);
    const empty = name.trim().length === 0;
    return (
        <div className={styles['add']}>
            <h1 className={styles['title']}>{title}</h1>
            <div className={styles['typed']}>{empty ? <span className={styles['placeholder']}>{TEXT.placeholder}</span> : capitalize(name)}</div>
            <div className={styles['keys']}>
                {LETTERS.map((letter: string, index: number) => (
                    <Button key={letter} className={styles['key']} data-autofocus={index === 0 ? 'true' : undefined} onClick={() => press(letter)}>
                        {letter}
                    </Button>
                ))}
                <Button className={classNames(styles['key'], styles['wide'])} onClick={() => press('space')}>{TEXT.space}</Button>
                <Button className={classNames(styles['key'], styles['wide'])} onClick={() => press('backspace')}>{TEXT.erase}</Button>
            </div>
            {children}
            <div className={styles['actions']}>
                <Button className={classNames(styles['action'], styles['primary'])} disabled={empty} onClick={() => !empty && onConfirm(capitalize(name.trim()))}>{confirmLabel}</Button>
                <Button className={styles['action']} onClick={onCancel}>{TEXT.cancel}</Button>
            </div>
        </div>
    );
};

const ProfilePicker = ({ profiles, opening, onChoose, onCreate, onUpdate, onDelete }: Props) => {
    const [mode, setMode] = useState<Mode>(PICK);
    const [gallery] = useState<Photo[]>(avatarGallery);
    const [focusedTitle, setFocusedTitle] = useState('');
    const [newKids, setNewKids] = useState(false); // perfil sendo criado
    const rootRef = useRef<HTMLDivElement>(null);

    // foco previsível a cada tela: perfil em uso / 1ª tecla / foto atual / botão principal
    useEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        const target = root.querySelector<HTMLElement>('[data-autofocus="true"]') ?? root.querySelector<HTMLElement>('[tabindex]');
        target?.focus();
        setFocusedTitle('');
    }, [mode.kind]); // só ao trocar de tela: ligar o modo infantil não tira o foco do botão

    // Voltar do controle: o Android pergunta à página antes de sair do app (MainActivity),
    // então nas subtelas ele sobe um nível como o "Cancelar" em vez de fechar o MyStream
    useEffect(() => {
        const parent = opening === null ? parentOf(mode) : null;
        if (parent === null) return;
        const hooks = window as unknown as { mystreamBack?: () => boolean };
        const back = () => {
            setMode(parent);
            return true;
        };
        hooks.mystreamBack = back;
        return () => {
            if (hooks.mystreamBack === back) delete hooks.mystreamBack;
        };
    }, [mode, opening]);

    const profileOf = (id: string) => profiles.list.find((profile) => profile.id === id);
    const colorOf = (id: string) => profileOf(id)?.color ?? '#7B61FF';
    const draftOf = (profile: Profile): Draft => ({ id: profile.id, name: profile.name, avatar: profile.avatar ?? null, kids: profile.kids === true });

    const openingProfile = opening !== null ? profileOf(opening) ?? null : null;
    if (openingProfile !== null) {
        return (
            <div ref={rootRef} className={styles['picker']}>
                <div className={styles['opening']}>
                    <Avatar name={openingProfile.name} color={openingProfile.color} avatar={openingProfile.avatar} big={true} />
                    <p className={styles['opening-label']}>{TEXT.opening(openingProfile.name)}</p>
                </div>
            </div>
        );
    }

    if (mode.kind === 'add') {
        return (
            <div ref={rootRef} className={styles['picker']}>
                <NameKeyboard
                    title={TEXT.newTitle}
                    initial={''}
                    confirmLabel={TEXT.create}
                    onConfirm={(name) => onCreate(name, randomAvatar(gallery, profiles.list), newKids)}
                    onCancel={() => setMode(PICK)}
                >
                    <KidsToggle value={newKids} onToggle={() => setNewKids((value) => !value)} />
                </NameKeyboard>
            </div>
        );
    }

    if (mode.kind === 'rename') {
        const { draft } = mode;
        return (
            <div ref={rootRef} className={styles['picker']}>
                <NameKeyboard
                    title={TEXT.renameTitle}
                    initial={draft.name}
                    confirmLabel={TEXT.ok}
                    onConfirm={(name) => setMode({ kind: 'edit', draft: { ...draft, name } })}
                    onCancel={() => setMode({ kind: 'edit', draft })}
                />
            </div>
        );
    }

    if (mode.kind === 'photo') {
        const { draft } = mode;
        const back = (avatar: Photo | null) => setMode({ kind: 'edit', draft: { ...draft, avatar } });
        const current = draft.avatar?.url;
        const hasCurrent = gallery.some((photo) => photo.url === current);
        return (
            <div
                ref={rootRef}
                className={classNames(styles['picker'], styles['top'])}
                onFocus={(event) => setFocusedTitle((event.target as HTMLElement).getAttribute('data-title') ?? '')}
            >
                <div className={styles['photo-head']}>
                    <Avatar name={draft.name} color={colorOf(draft.id)} avatar={draft.avatar} />
                    <div>
                        <h1 className={styles['title']}>{TEXT.photoTitle(draft.name)}</h1>
                        <p className={styles['hint']}>{gallery.length > 0 ? focusedTitle || TEXT.photoHint : TEXT.noGallery}</p>
                    </div>
                </div>
                <div className={styles['actions']}>
                    {gallery.length > 0 ? <Button className={classNames(styles['action'], styles['primary'])} onClick={() => back(randomAvatar(gallery, [{ avatar: draft.avatar }]))}>{TEXT.shuffle}</Button> : null}
                    <Button className={styles['action']} data-autofocus={gallery.length === 0 ? 'true' : undefined} onClick={() => back(null)}>{TEXT.noPhoto}</Button>
                    <Button className={styles['action']} onClick={() => back(draft.avatar)}>{TEXT.cancel}</Button>
                </div>
                <div className={styles['gallery']}>
                    {gallery.map((photo, index) => (
                        <Button
                            key={photo.url}
                            className={classNames(styles['choice'], { [styles['selected']]: photo.url === current })}
                            data-autofocus={(hasCurrent ? photo.url === current : index === 0) ? 'true' : undefined}
                            data-title={photo.title}
                            onClick={() => back(photo)}
                        >
                            <img className={styles['photo']} src={photo.url} alt={''} loading={'lazy'} decoding={'async'} draggable={false} />
                        </Button>
                    ))}
                </div>
            </div>
        );
    }

    if (mode.kind === 'confirm') {
        const { draft } = mode;
        return (
            <div ref={rootRef} className={styles['picker']}>
                <div className={styles['confirm']}>
                    <Avatar name={draft.name} color={colorOf(draft.id)} avatar={draft.avatar} big={true} />
                    <h1 className={styles['title']}>{TEXT.confirm(draft.name)}</h1>
                    <p className={styles['hint']}>{TEXT.confirmHint}</p>
                    <div className={styles['actions']}>
                        <Button className={styles['action']} data-autofocus={'true'} onClick={() => setMode({ kind: 'edit', draft })}>{TEXT.cancel}</Button>
                        <Button
                            className={classNames(styles['action'], styles['danger'])}
                            onClick={() => {
                                onDelete(draft.id);
                                setMode(MANAGE);
                            }}
                        >
                            {TEXT.delete}
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    if (mode.kind === 'edit') {
        const { draft } = mode;
        const original = profileOf(draft.id);
        const active = draft.id === profiles.active;
        const canDelete = profiles.list.length > 1 && !active;
        const changed = original !== undefined && (original.name !== draft.name || (original.avatar?.url ?? null) !== (draft.avatar?.url ?? null) || (original.kids === true) !== draft.kids);
        return (
            <div ref={rootRef} className={styles['picker']}>
                <h1 className={styles['title']}>{TEXT.editTitle}</h1>
                <div className={styles['edit']}>
                    <Button className={styles['edit-photo']} data-autofocus={'true'} onClick={() => setMode({ kind: 'photo', draft })}>
                        <Avatar name={draft.name} color={colorOf(draft.id)} avatar={draft.avatar} big={true} />
                        <span className={styles['edit-label']}>{TEXT.changePhoto}</span>
                    </Button>
                    <div className={styles['edit-fields']}>
                        <Button className={styles['field']} onClick={() => setMode({ kind: 'rename', draft })}>{draft.name}</Button>
                        <KidsToggle value={draft.kids} onToggle={() => setMode({ kind: 'edit', draft: { ...draft, kids: !draft.kids } })} />
                        {
                            canDelete ?
                                <Button className={classNames(styles['action'], styles['outline-danger'])} onClick={() => setMode({ kind: 'confirm', draft })}>{TEXT.deleteProfile}</Button>
                                :
                                active && profiles.list.length > 1 ? <p className={styles['hint']}>{TEXT.activeHint}</p> : null
                        }
                    </div>
                </div>
                <div className={styles['actions']}>
                    <Button
                        className={classNames(styles['action'], styles['primary'])}
                        disabled={!changed}
                        onClick={() => {
                            if (!changed) return;
                            onUpdate(draft.id, { name: draft.name, avatar: draft.avatar, kids: draft.kids });
                            setMode(MANAGE);
                        }}
                    >
                        {TEXT.save}
                    </Button>
                    <Button className={styles['action']} onClick={() => setMode(MANAGE)}>{TEXT.cancel}</Button>
                </div>
            </div>
        );
    }

    const managing = mode.kind === 'manage';
    return (
        <div ref={rootRef} className={styles['picker']}>
            <h1 className={styles['title']}>{managing ? TEXT.manageTitle : TEXT.title}</h1>
            {managing ? <p className={styles['hint']}>{TEXT.manageHint}</p> : null}
            <div className={styles['grid']}>
                {profiles.list.map((profile) => (
                    <Button
                        key={profile.id}
                        className={classNames(styles['tile'], { [styles['managing']]: managing })}
                        data-autofocus={profile.id === profiles.active ? 'true' : undefined}
                        onClick={() => (managing ? setMode({ kind: 'edit', draft: draftOf(profile) }) : onChoose(profile.id))}
                    >
                        <span className={styles['avatar-wrap']}>
                            <Avatar name={profile.name} color={profile.color} avatar={profile.avatar} />
                            {managing ? <span className={styles['pencil']} aria-hidden={true}>✎</span> : null}
                        </span>
                        <span className={styles['name']}>{profile.name}</span>
                        {profile.kids === true ? <span className={styles['kids-badge']}>{TEXT.kidsBadge}</span> : null}
                    </Button>
                ))}
                {
                    !managing && profiles.list.length < MAX_PROFILES &&
                    <Button className={styles['tile']} onClick={() => {
                        setNewKids(false);
                        setMode({ kind: 'add' });
                    }}>
                        <span className={classNames(styles['avatar'], styles['plus'])}>{TEXT.plus}</span>
                        <span className={styles['name']}>{TEXT.add}</span>
                    </Button>
                }
            </div>
            <Button className={styles['manage']} onClick={() => setMode(managing ? PICK : MANAGE)}>
                {managing ? TEXT.done : TEXT.manage}
            </Button>
        </div>
    );
};

export default ProfilePicker;
