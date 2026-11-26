// Copyright (C) 2017-2023 Smart code 203358507

import React, { memo } from 'react';
import classnames from 'classnames';
import { useLocation } from 'react-router';
import { VerticalNavBar, HorizontalNavBar } from 'stremio/components/NavBar';
import { useContentGamepadNavigation, useVerticalNavGamepadNavigation } from 'stremio/services/GamepadNavigation';
import styles from './MainNavBars.less';

// MyStream: menu da direção Cinema (docs/DESIGN-TV.md). Sem Addons (o AutoSource escolhe a
// fonte) e sem Calendário. "Assistir mais tarde" é a biblioteca filtrada (services/WatchLater).
const CINEMETA = encodeURIComponent('https://v3-cinemeta.strem.io/manifest.json');
const TABS = [
    { id: 'search', label: 'Buscar', icon: 'search', href: '/search' },
    { id: 'board', label: 'Início', icon: 'home', href: '/' },
    { id: 'movies', label: 'Filmes', icon: 'movies', href: `/discover/${CINEMETA}/movie/top` },
    { id: 'series', label: 'Séries', icon: 'series', href: `/discover/${CINEMETA}/series/top` },
    { id: 'library', label: 'Assistir mais tarde', icon: 'library', href: '/library' },
    { id: 'settings', label: 'Ajustes', icon: 'settings', href: '/settings' },
];

const getSelectedTab = (route: string | undefined, pathname: string) => {
    if (route === 'discover') return pathname.includes('/series/') ? 'series' : 'movies';
    if (route === 'continue_watching') return 'board';
    return route;
};

type Props = {
    className: string,
    route?: string,
    query?: string,
    children?: React.ReactNode,
};

const MainNavBars = memo(({ className, route, query, children }: Props) => {
    const { pathname } = useLocation();
    const navRef = React.useRef(null);
    const contentRef = React.useRef(null);

    const navRoute = route === 'continue_watching' ? 'library' : (route ?? '');
    useContentGamepadNavigation(contentRef, navRoute);
    useVerticalNavGamepadNavigation(navRef, navRoute);

    return (
        <div className={classnames(className, styles['main-nav-bars-container'])}>
            <HorizontalNavBar
                className={styles['horizontal-nav-bar']}
                route={route}
                query={query}
                backButton={false}
                searchBar={true}
                fullscreenButton={true}
                navMenu={true}
            />
            <VerticalNavBar
                ref={navRef}
                className={styles['vertical-nav-bar']}
                selected={getSelectedTab(route, pathname)}
                tabs={TABS}
            />
            <div ref={contentRef} className={styles['nav-content-container']}>{children}</div>
        </div>
    );
});

export default MainNavBars;

