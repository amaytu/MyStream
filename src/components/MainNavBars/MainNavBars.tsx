// Copyright (C) 2017-2023 Smart code 203358507

import React, { memo } from 'react';
import classnames from 'classnames';
import { useLocation } from 'react-router';
import Button from 'stremio/components/Button';
import { useContentGamepadNavigation } from 'stremio/services/GamepadNavigation';
import styles from './MainNavBars.less';

// MyStream: barra superior com texto (pedido do usuário: nada de barra lateral nem ícones).
// Sem Addons (o AutoSource escolhe a fonte) e sem Calendário.
// "Assistir mais tarde" é a biblioteca filtrada (services/WatchLater).
const CINEMETA = encodeURIComponent('https://v3-cinemeta.strem.io/manifest.json');
const TABS = [
    { id: 'search', label: 'Buscar', href: '/search' },
    { id: 'board', label: 'Início', href: '/' },
    { id: 'movies', label: 'Filmes', href: `/discover/${CINEMETA}/movie/top` },
    { id: 'series', label: 'Séries', href: `/discover/${CINEMETA}/series/top` },
    { id: 'themes', label: 'Temas', href: '/discover' },
    { id: 'library', label: 'Assistir mais tarde', href: '/library' },
];
const SETTINGS_TAB = { id: 'settings', label: 'Ajustes', href: '/settings' };
const BRAND = 'MS';
const NAV_LABEL = 'Menu principal';

const getSelectedTab = (route: string | undefined, pathname: string) => {
    if (route === 'discover') {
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
    const { pathname } = useLocation();
    const contentRef = React.useRef(null);
    const selected = getSelectedTab(route, pathname);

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
            <nav className={styles['top-nav']} aria-label={NAV_LABEL}>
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
