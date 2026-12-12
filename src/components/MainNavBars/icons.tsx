// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React from 'react';

// Ícones do menu lateral: traço de 1.75 em 24×24, na cor do texto (currentColor).
const PATHS: Record<string, React.ReactNode> = {
    search: <><circle cx={'11'} cy={'11'} r={'6.5'} /><path d={'M16 16l4.5 4.5'} /></>,
    board: <path d={'M3.5 10.5 12 3.5l8.5 7V19a1.5 1.5 0 0 1-1.5 1.5h-4v-6h-6v6H5A1.5 1.5 0 0 1 3.5 19z'} />,
    movies: <><rect x={'3.5'} y={'4.5'} width={'17'} height={'15'} rx={'2'} /><path d={'M7.5 4.5v15M16.5 4.5v15M3.5 9.5h4M3.5 14.5h4M16.5 9.5h4M16.5 14.5h4'} /></>,
    series: <><rect x={'3'} y={'6.5'} width={'18'} height={'12.5'} rx={'2'} /><path d={'M8.5 3 12 6.5 15.5 3'} /></>,
    animes: <path d={'M12 3.5l2.2 5.3 5.3 2.2-5.3 2.2L12 18.5l-2.2-5.3L4.5 11l5.3-2.2z'} />,
    themes: <><rect x={'4'} y={'4'} width={'6.5'} height={'6.5'} rx={'1.5'} /><rect x={'13.5'} y={'4'} width={'6.5'} height={'6.5'} rx={'1.5'} /><rect x={'4'} y={'13.5'} width={'6.5'} height={'6.5'} rx={'1.5'} /><rect x={'13.5'} y={'13.5'} width={'6.5'} height={'6.5'} rx={'1.5'} /></>,
    library: <path d={'M6.5 3.5h11v17l-5.5-3.75-5.5 3.75z'} />,
    settings: <><path d={'M4 7h9M17 7h3M4 17h3M11 17h9'} /><circle cx={'15'} cy={'7'} r={'2'} /><circle cx={'9'} cy={'17'} r={'2'} /></>,
};

const NavIcon = ({ name, className }: { name: string, className?: string }) => (
    <svg className={className} viewBox={'0 0 24 24'} fill={'none'} stroke={'currentColor'} strokeWidth={1.75} strokeLinecap={'round'} strokeLinejoin={'round'} aria-hidden={'true'}>
        {PATHS[name] ?? null}
    </svg>
);

export default NavIcon;
