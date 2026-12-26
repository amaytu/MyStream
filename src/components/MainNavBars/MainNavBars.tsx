// Copyright (C) 2017-2023 Smart code 203358507

import React, { memo } from 'react';
import classnames from 'classnames';
import { useLocation } from 'react-router';
import Button from 'stremio/components/Button';
import { ANIME_HREF, catalogHref } from 'stremio/common/catalogLinks';
import { useContentGamepadNavigation } from 'stremio/services/GamepadNavigation';
import useGridNavigation from 'stremio/common/useGridNavigation';
import useFocusMemory from 'stremio/common/useFocusMemory';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import { listProfiles, initialOf } from 'stremio/services/Profiles';
import { MYSTREAM_SYMBOL } from 'stremio/common/brand';
import NavIcon from './icons';
import styles from './MainNavBars.less';

// MyStream: menu lateral flutuante (inspirado nos apps de streaming de TV). Fechado, mostra só
// os ícones; com o foco nele, abre com os nomes e escurece o conteúdo. ◀ na borda esquerda do
// conteúdo abre; ▶ volta para onde estava. Abre/fecha só com opacity/transform (:focus-within).
// Sem Addons (o AutoSource escolhe a fonte) e sem Calendário.
// "Assistir mais tarde" é a biblioteca filtrada (services/WatchLater).
const TABS = [
    { id: 'search', label: 'Buscar', href: '/search' },
    { id: 'board', label: 'Início', href: '/' },
    { id: 'movies', label: 'Filmes', href: catalogHref('movie') },
    { id: 'series', label: 'Séries', href: catalogHref('series') },
    { id: 'animes', label: 'Animes', href: ANIME_HREF },
    { id: 'themes', label: 'Temas', href: '/themes' },
    { id: 'library', label: 'Assistir mais tarde', href: '/library' },
    { id: 'settings', label: 'Ajustes', href: '/settings' },
];
// Perfil infantil: sem as listas gerais (Séries, Animes e Temas quase não têm o que mostrar lá)
const KIDS_TABS = [
    { id: 'search', label: 'Buscar', href: '/search' },
    { id: 'board', label: 'Início', href: '/' },
    { id: 'movies', label: 'Filmes', href: catalogHref('movie', 'Family') },
    { id: 'library', label: 'Assistir mais tarde', href: '/library' },
    { id: 'settings', label: 'Ajustes', href: '/settings' },
];
const NAV_LABEL = 'Menu principal';
const SWITCH_LABEL = 'Trocar perfil';
const FOCUSABLE = '[tabindex]:not([tabindex="-1"]), a[href]:not([tabindex="-1"]), button:not([tabindex="-1"])';

const getSelectedTab = (route: string | undefined, pathname: string, search: string, kids: boolean) => {
    if (route === 'discover') {
        if (kids) return 'movies';
        if (pathname.includes('anime-kitsu')) return 'animes';
        if (search.includes('genre=')) return 'themes'; // catálogo aberto a partir de Temas
        if (pathname.includes('/movie/top')) return 'movies';
        if (pathname.includes('/series/top')) return 'series';
        return 'themes';
    }
    if (route === 'continue_watching') return 'board';
    return route;
};

const firstVisible = (scope: HTMLElement | null): HTMLElement | null => {
    if (scope === null) return null;
    return Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE)).find((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
    }) ?? null;
};

const activeProfile = () => {
    try {
        const state = listProfiles();
        return state.list.find((profile: { id: string }) => profile.id === state.active) ?? state.list[0] ?? null;
    } catch (_) {
        return null;
    }
};

const ProfileAvatar = ({ name, color, url }: { name: string, color: string, url: string | null }) => {
    const [broken, setBroken] = React.useState(false);
    return (
        <span className={styles['avatar']} style={{ backgroundColor: color }}>
            {url !== null && !broken ? <img src={url} alt={''} onError={() => setBroken(true)} /> : initialOf(name)}
        </span>
    );
};

type Props = {
    className: string,
    route?: string,
    query?: string,
    children?: React.ReactNode,
};

const MainNavBars = memo(({ className, route, children }: Props) => {
    const { pathname, search } = useLocation();
    const contentRef = React.useRef<HTMLDivElement>(null);
    const lastContentRef = React.useRef<HTMLElement | null>(null);
    // Voltar para esta tela (ou abri-la pelo menu): o foco volta para onde estava no conteúdo;
    // na primeira vez, o primeiro item visível (o Início foca o próprio banner)
    const routeActive = useRouteActive();
    const isHome = route === 'board';
    const contentFallback = React.useCallback(() => (isHome ? null : firstVisible(contentRef.current)), [isHome]);
    useFocusMemory(contentRef, routeActive, contentFallback);
    const profile = React.useMemo(activeProfile, [routeActive]);
    const kids = profile?.kids === true;
    const selected = getSelectedTab(route, pathname, search, kids);

    // Escolheu um item do menu: o foco vai para o conteúdo assim que o primeiro item surgir
    // (o catálogo ainda carregando deixava o foco perdido e o 1º ◀ ou OK só servia para achá-lo;
    // entre Filmes/Séries/Animes a tela é a mesma e o foco ficava no menu aberto).
    // Por ~6 s, se o foco se perder (o catálogo novo substituiu os cartões), volta ao 1º item.
    const fromMenuRef = React.useRef(false);
    const navRef = React.useRef<HTMLElement>(null);
    const locationKey = pathname + search;
    React.useEffect(() => {
        if (!routeActive || isHome) return;
        let tries = 0;
        const timer = setInterval(() => {
            tries += 1;
            if (tries > 40) {
                fromMenuRef.current = false;
                clearInterval(timer);
                return;
            }
            const content = contentRef.current;
            if (content === null || content.getClientRects().length === 0) return;
            const active = document.activeElement as HTMLElement | null;
            const inMenu = fromMenuRef.current && active !== null && navRef.current?.contains(active) === true;
            const lost = active === null || active === document.body || active.getClientRects().length === 0 || inMenu;
            if (!lost) return;
            const first = firstVisible(content);
            if (first !== null) {
                fromMenuRef.current = false;
                first.focus({ preventScroll: true });
            }
        }, 150);
        return () => clearInterval(timer);
    }, [routeActive, isHome, locationKey]);
    const onMenuChoose = React.useCallback(() => {
        fromMenuRef.current = true;
    }, []);

    React.useEffect(() => {
        const content = contentRef.current;
        if (content === null) return;
        const onFocusIn = (event: FocusEvent) => {
            lastContentRef.current = event.target as HTMLElement;
        };
        content.addEventListener('focusin', onFocusIn);
        return () => content.removeEventListener('focusin', onFocusIn);
    }, []);

    // Entrando no menu, o foco cai no item da tela atual: fica claro onde você está.
    const onNavFocus = React.useCallback((event: React.FocusEvent<HTMLElement>) => {
        const nav = event.currentTarget;
        const from = event.relatedTarget as Node | null;
        if (from !== null && nav.contains(from)) return; // já estava no menu
        const current = nav.querySelector<HTMLElement>('[aria-current="page"]');
        if (current !== null && current !== event.target) current.focus({ preventScroll: true });
    }, []);

    // ▲▼ entre os itens do menu, ◀▶ do conteúdo cuidam de entrar/sair (useGridNavigation)
    useGridNavigation(contentRef);

    const onNavKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLElement>) => {
        if (event.key === 'ArrowRight') {
            // ▶ volta para o conteúdo, onde estava
            event.preventDefault();
            const last = lastContentRef.current;
            const usable = last !== null && last.isConnected && contentRef.current?.contains(last) && last.getClientRects().length > 0;
            const target = usable ? last : firstVisible(contentRef.current);
            target?.focus({ preventScroll: true });
            return;
        }
        if (event.key === 'ArrowLeft') {
            event.preventDefault();
            return;
        }
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-nav-item]'));
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next = items[index + (event.key === 'ArrowDown' ? 1 : -1)];
        event.preventDefault();
        if (index !== -1 && next !== undefined) next.focus({ preventScroll: true });
    }, []);

    const onSwitchProfile = React.useCallback(() => window.dispatchEvent(new Event('mystream-profiles')), []);

    const navRoute = route === 'continue_watching' ? 'library' : (route ?? '');
    useContentGamepadNavigation(contentRef, navRoute);

    return (
        <div className={classnames(className, styles['main-nav-bars-container'])}>
            <div ref={contentRef} className={styles['nav-content-container']}>{children}</div>
            <nav ref={navRef} className={styles['side-nav']} aria-label={NAV_LABEL} onFocus={onNavFocus} onKeyDown={onNavKeyDown}>
                <div className={styles['dim']} />
                <div className={styles['panel']} />
                {
                    profile !== null ?
                        <Button className={classnames(styles['item'], styles['profile'])} onClick={onSwitchProfile} title={SWITCH_LABEL} data-nav-item={true}>
                            <ProfileAvatar name={profile.name} color={profile.color} url={profile.avatar?.url ?? null} />
                            <span className={styles['profile-text']}>
                                <span className={styles['profile-name']}>{profile.name}</span>
                                <span className={styles['profile-switch']}>{SWITCH_LABEL}</span>
                            </span>
                        </Button>
                        :
                        null
                }
                <div className={styles['items']}>
                    {(kids ? KIDS_TABS : TABS).map((tab) => (
                        <Button
                            key={tab.id}
                            className={classnames(styles['item'], { [styles['selected']]: tab.id === selected })}
                            href={`#${tab.href}`}
                            aria-current={tab.id === selected ? 'page' : undefined}
                            data-nav-item={true}
                            onClick={onMenuChoose}
                        >
                            <NavIcon className={styles['icon']} name={tab.id} />
                            <span className={styles['label']}>{tab.label}</span>
                        </Button>
                    ))}
                </div>
                <img className={styles['brand']} src={MYSTREAM_SYMBOL} alt={''} />
            </nav>
        </div>
    );
});

export default MainNavBars;
