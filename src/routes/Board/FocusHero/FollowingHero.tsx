// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { memo } from 'react';
import FocusHero from './FocusHero';
import type { HeroItem } from './FocusHero';
import useFocusedItem from './useFocusedItem';

type Props = {
    className?: string,
    containerRef: React.RefObject<HTMLElement | null>,
    items: HeroItem[],
    onFocus?: () => void,
};

// Hero que segue o cartão em foco. O estado "item em foco" mora aqui dentro: quando ele muda,
// só o hero redesenha (antes o Início inteiro re-renderizava todas as fileiras, ~130 ms na TV).
const FollowingHero = memo(({ className, containerRef, items, onFocus }: Props) => {
    const focused = useFocusedItem(containerRef, items);
    const item = focused ?? items[0] ?? null;
    return <FocusHero className={className} item={item} featured={focused === null} onFocus={onFocus} />;
});

FollowingHero.displayName = 'FollowingHero';

export default FollowingHero;
