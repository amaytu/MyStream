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
import { pickVertical } from 'stremio/common/gridNavigation';
import styles from './MainNavBars.less';

// MyStream: barra superior com texto (pedido do usuário: nada de barra lateral nem ícones).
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
];
const SETTINGS_TAB = { id: 'settings', label: 'Ajustes', href: '/settings' };
const BRAND = 'MS';
const NAV_LABEL = 'Menu principal';

const getSelectedTab = (route: string | undefined, pathname: string, search: string) => {
    if (route === 'discover') {
        if (pathname.includes('anime-kitsu')) return 'animes';
        if (search.includes('genre=')) return 'themes'; // catálogo aberto a partir de Temas
        if (pathname.includes('/movie/top')) return 'movies';
        if (pathname.includes('/series/top')) return 'series';
        return 'themes';
    }
    if (route === 'continue_watching') return 'board';
    return route;
};

// quando uma aba foi escolhida com OK (a tela nova mantém o foco na aba)
let lastTabActivation = 0;
const TAB_FOCUS_WINDOW_MS = 3000;
const markTabActivation = () => {
    lastTabActivation = Date.now();
};

type Props = {
    className: string,
    route?: string,
    query?: string,
    children?: React.ReactNode,
};

const MainNavBars = memo(({ className, route, children }: Props) => {
    const { pathname, search } = useLocation();
    const contentRef = React.useRef(null);
    const rootRef = React.useRef<HTMLDivElement>(null);
    // Voltar para esta tela (ou abri-la por uma aba): o foco volta para onde estava; na
    // primeira vez, fica na aba atual (▼ desce para o conteúdo)
    const routeActive = useRouteActive();
    // No Início o foco próprio ("Assistir" do destaque) vale, salvo se a tela veio de uma aba.
    // Nas outras telas (inclusive recriadas ao Voltar), a aba atual: ▼ desce para o conteúdo.
    const isHome = route === 'board';
    const currentTab = React.useCallback(() => (
        !isHome || Date.now() - lastTabActivation < TAB_FOCUS_WINDOW_MS ? rootRef.current?.querySelector<HTMLElement>('nav [aria-current="page"]') ?? null : null
    ), [isHome]);
    useFocusMemory(rootRef, routeActive, currentTab);
    const selected = getSelectedTab(route, pathname, search);

    // Subindo do conteúdo para a barra, o foco cai na aba atual (não na que estiver mais perto
    // na horizontal): fica claro onde você está e ◀▶ trocam de aba a partir dali.
    const onNavFocus = React.useCallback((event: React.FocusEvent<HTMLElement>) => {
        const nav = event.currentTarget;
        const from = event.relatedTarget as Node | null;
        if (from !== null && nav.contains(from)) return; // já estava na barra
        const current = nav.querySelector<HTMLElement>('[aria-current="page"]');
        if (current !== null && current !== event.target) current.focus();
    }, []);

    // ▲▼ em grade em todas as telas com a barra (Filmes, Séries, Animes, Temas, Busca…);
    // ▲ sem nada acima vai para a aba atual. O Início trata as fileiras antes (useRowNavigation).
    useGridNavigation(contentRef);

    // ◀▶ entre abas: vizinha direta, sem o polyfill de navegação espacial (caro na TV)
    const onNavKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLElement>) => {
        if (event.key === 'ArrowDown') {
            // ▼ da barra: o item do conteúdo mais próximo, logo abaixo da aba
            const content = contentRef.current as HTMLElement | null;
            const tab = document.activeElement as HTMLElement | null;
            if (content === null || tab === null) return;
            const candidates = Array.from(content.querySelectorAll<HTMLElement>('[tabindex]:not([tabindex="-1"]), a[href]:not([tabindex="-1"])'))
                .filter((element) => element.closest('[data-vertical-skip]') === null);
            const rects = candidates.map((element) => element.getBoundingClientRect());
            const visible = rects.map((rect) => (rect.bottom > 0 && rect.top < window.innerHeight ? rect : { ...rect.toJSON(), width: 0, height: 0 }));
            const best = pickVertical(tab.getBoundingClientRect(), visible, 'down');
            event.preventDefault();
            if (best !== -1) candidates[best].focus({ preventScroll: true });
            return;
        }
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            return;
        }
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href]'));
        const index = tabs.indexOf(document.activeElement as HTMLElement);
        const next = tabs[index + (event.key === 'ArrowRight' ? 1 : -1)];
        event.preventDefault();
        if (index !== -1 && next !== undefined) next.focus({ preventScroll: true });
    }, []);

    const navRoute = route === 'continue_watching' ? 'library' : (route ?? '');
    useContentGamepadNavigation(contentRef, navRoute);

    const renderTab = (tab: { id: string, label: string, href: string }) => (
        <Button
            key={tab.id}
            className={classnames(styles['tab'], { [styles['selected']]: tab.id === selected })}
            href={`#${tab.href}`}
            aria-current={tab.id === selected ? 'page' : undefined}
            onClick={markTabActivation}
        >
            {tab.label}
        </Button>
    );

    return (
        <div ref={rootRef} className={classnames(className, styles['main-nav-bars-container'])}>
            <nav className={styles['top-nav']} aria-label={NAV_LABEL} onFocus={onNavFocus} onKeyDown={onNavKeyDown}>
                <div className={styles['brand']}>{BRAND}</div>
                <div className={styles['tabs']}>{TABS.map(renderTab)}</div>
                <div className={styles['spacer']} />
                {renderTab(SETTINGS_TAB)}
            </nav>
            <div ref={contentRef} className={styles['nav-content-container']}>{children}</div>
        </div>
    );
});

export default MainNavBars;
