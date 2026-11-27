// Copyright (C) 2017-2023 Smart code 203358507

import React, { memo } from 'react';
import classnames from 'classnames';
import { useLocation } from 'react-router';
import Button from 'stremio/components/Button';
import { ANIME_HREF, catalogHref } from 'stremio/common/catalogLinks';
import { useContentGamepadNavigation } from 'stremio/services/GamepadNavigation';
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

type Props = {
    className: string,
    route?: string,
    query?: string,
    children?: React.ReactNode,
};

const MainNavBars = memo(({ className, route, children }: Props) => {
    const { pathname, search } = useLocation();
    const contentRef = React.useRef(null);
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

    // ▲ quando não há nada acima no conteúdo: vai direto para a aba atual (todas as telas).
    // Telas com fileiras tratam ▲ antes (useRowNavigation) e marcam o evento como resolvido.
    React.useEffect(() => {
        const content = contentRef.current as HTMLElement | null;
        if (!content) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'ArrowUp' || event.defaultPrevented) return;
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const current = document.activeElement as HTMLElement | null;
            if (!current || !content.contains(current)) return;
            const top = current.getBoundingClientRect().top;
            const hasAbove = Array.from(content.querySelectorAll<HTMLElement>('[tabindex]:not([tabindex="-1"])'))
                .some((element) => {
                    if (element === current || element.contains(current)) return false;
                    const rect = element.getBoundingClientRect();
                    return rect.width > 0 && rect.height > 0 && rect.bottom <= top + 1;
                });
            if (hasAbove) return;
            const tab = document.querySelector<HTMLElement>('nav [aria-current="page"]');
            if (tab === null) return;
            event.preventDefault();
            tab.focus({ preventScroll: true });
        };
        content.addEventListener('keydown', onKeyDown);
        return () => content.removeEventListener('keydown', onKeyDown);
    }, []);

    const navRoute = route === 'continue_watching' ? 'library' : (route ?? '');
    useContentGamepadNavigation(contentRef, navRoute);

    const renderTab = (tab: { id: string, label: string, href: string }) => (
        <Button
            key={tab.id}
            className={classnames(styles['tab'], { [styles['selected']]: tab.id === selected })}
            href={`#${tab.href}`}
            aria-current={tab.id === selected ? 'page' : undefined}
        >
            {tab.label}
        </Button>
    );

    return (
        <div className={classnames(className, styles['main-nav-bars-container'])}>
            <nav className={styles['top-nav']} aria-label={NAV_LABEL} onFocus={onNavFocus}>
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
