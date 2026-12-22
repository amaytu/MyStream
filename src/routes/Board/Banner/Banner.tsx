// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { memo, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import styles from './Banner.less';

export type BannerSlide = {
    id: string,
    type: string,
    name: string,
    background: string,
    logo: string | null,
    description: string,
    year: number | null,
    genres: string[],
    href: string,
};

type Props = {
    className?: string,
    slides: BannerSlide[],
    onFocus?: () => void,
};

const WATCH = 'Assistir';
const TYPE_LABELS: Record<string, string> = { movie: 'Filme', series: 'Série' };

// Banner do Início: um slide largo com o próximo aparecendo à direita. ◀▶ trocam de slide
// (a fileira desliza com transform; a moldura de foco fica parada, os slides passam por baixo).
// ◀ no primeiro slide abre o menu lateral; OK abre o título.
const Banner = ({ className, slides, onFocus }: Props) => {
    const [index, setIndex] = useState(0);
    const focusRef = useRef<HTMLAnchorElement>(null);
    // imagens só do slide atual e vizinhos (e das que já apareceram): menos memória na TV
    const loaded = useRef(new Set<number>());
    const count = slides.length;
    const current = Math.min(index, Math.max(0, count - 1));
    const currentRef = useRef(current);
    currentRef.current = current;

    // listener nativo no próprio elemento: roda antes da navegação por setas do container
    // (que, sem vizinho à esquerda, levaria o foco para o menu lateral)
    useEffect(() => {
        const element = focusRef.current;
        if (element === null) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
            const next = currentRef.current + step;
            if (step === 0 || next < 0 || next >= count) return;
            event.preventDefault();
            currentRef.current = next;
            setIndex(next);
        };
        element.addEventListener('keydown', onKeyDown);
        return () => element.removeEventListener('keydown', onKeyDown);
    }, [count]);

    // Foco inicial: ao abrir o Início, o OK já abre o destaque.
    const hasSlides = count > 0;
    useEffect(() => {
        const active = document.activeElement as HTMLElement | null;
        const lost = active === null || active === document.body || active.getClientRects().length === 0;
        if (hasSlides && lost) focusRef.current?.focus({ preventScroll: true });
    }, [hasSlides]);

    if (!hasSlides) {
        return <section className={classNames(className, styles['banner'], styles['empty'])} />;
    }

    const slide = slides[current];
    return (
        <section className={classNames(className, styles['banner'])} data-row-nav-top={true} onFocus={onFocus}>
            <div className={styles['stage']}>
                <div className={styles['track']} style={{ transform: `translate3d(calc(${-current} * (100% + var(--banner-gap))), 0, 0)` }}>
                    {slides.map((item, position) => {
                        const near = Math.abs(position - current) <= 1;
                        if (near) loaded.current.add(position);
                        const showArt = near || loaded.current.has(position);
                        const facts = [item.year !== null ? String(item.year) : null, item.genres.join(', ') || null]
                            .filter((fact): fact is string => fact !== null && fact.length > 0);
                        return (
                            <div
                                key={item.id}
                                className={classNames(styles['slide'], { [styles['active']]: position === current, [styles['passed']]: position < current })}
                                style={{ transform: `translate3d(calc(${position} * (100% + var(--banner-gap))), 0, 0)` }}
                                aria-hidden={position !== current}
                            >
                                {showArt ? <img className={styles['art']} src={item.background} alt={''} decoding={'async'} /> : null}
                                <div className={styles['scrim']} />
                                <div className={styles['info']}>
                                    {TYPE_LABELS[item.type] ? <div className={styles['tag']}>{TYPE_LABELS[item.type]}</div> : null}
                                    {
                                        item.logo !== null && showArt ?
                                            <img className={styles['logo']} src={item.logo} alt={item.name} decoding={'async'} />
                                            :
                                            <div className={styles['title']}>{item.name}</div>
                                    }
                                    {item.description.length > 0 ? <p className={styles['description']}>{item.description}</p> : null}
                                    {facts.length > 0 ? <div className={styles['facts']}>{facts.join(' • ')}</div> : null}
                                    {/* o banner inteiro é o botão (OK abre o título já no Dublado/Legendado) */}
                                    <div className={styles['watch']}><span className={styles['watch-icon']} />{WATCH}</div>
                                </div>
                            </div>
                        );
                    })}
                </div>
                <a ref={focusRef} className={styles['focus']} href={slide.href} title={slide.name} tabIndex={0} />
            </div>
            <div className={styles['dots']} aria-hidden={'true'}>
                {slides.map((item, position) => (
                    <span key={item.id} className={classNames(styles['dot'], { [styles['on']]: position === current })} />
                ))}
            </div>
        </section>
    );
};

export default memo(Banner);
