// Copyright (C) 2017-2026 Smart code 203358507

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useLiveRef } from 'stremio/common';
import { holdSeekOffset, holdSpeed } from './holdSeek';

type DebouncedCallback = (() => void) & {
    cancel: () => void,
    flush: () => void,
};

type Props = {
    time: number | null,
    duration: number | null,
    minimum?: number | null,
    onSeek: (time: number) => void,
    setSeeking: (seeking: boolean) => void,
};

const debounce = require('lodash.debounce') as (callback: () => void, wait: number) => DebouncedCallback;
const DEBOUNCE_TIME = 300;
const PREVIEW_TIME = 1500;

const useKeyboardSeek = ({ time, duration, minimum = 0, onSeek, setSeeking }: Props) => {
    const [target, setTarget] = useState<number | null>(null);
    const targetRef = useRef<number | null>(null);
    const pendingRef = useRef(false);
    // MyStream: segurar ◀▶ acelera por tempo (1x → 5x), ver holdSeek.ts
    const holdRef = useRef<{ direction: 1 | -1, startedAt: number, lastAt: number } | null>(null);
    const [speed, setSpeed] = useState<number | null>(null);
    const timeRef = useLiveRef(time);
    const durationRef = useLiveRef(duration);
    const minimumRef = useLiveRef(minimum ?? 0);
    const onSeekRef = useLiveRef(onSeek);
    const setSeekingRef = useLiveRef(setSeeking);

    const stopHold = useCallback(() => {
        holdRef.current = null;
        setSpeed(null);
    }, []);
    const move = useCallback((offset: number) => {
        if (timeRef.current === null) return;

        const currentTime = targetRef.current ?? timeRef.current;
        const target = Math.max(currentTime + offset, minimumRef.current ?? 0);
        const clampedTarget = durationRef.current !== null && !isNaN(durationRef.current) ?
            Math.min(target, durationRef.current)
            :
            target;
        targetRef.current = clampedTarget;
        pendingRef.current = true;
        setTarget(clampedTarget);
        setSeekingRef.current(true);
    }, []);

    const reset = useCallback(debounce(() => {
        targetRef.current = null;
        pendingRef.current = false;
        setTarget(null);
    }, PREVIEW_TIME), []);
    const commit = useCallback(debounce(() => {
        if (pendingRef.current && targetRef.current !== null) {
            pendingRef.current = false;
            onSeekRef.current(targetRef.current);
            setSeekingRef.current(false);
            reset();
        }
    }, DEBOUNCE_TIME), []);
    const cancel = useCallback(() => {
        const active = pendingRef.current;
        stopHold();
        commit.cancel();
        reset.cancel();
        targetRef.current = null;
        pendingRef.current = false;
        setTarget(null);
        if (active) {
            setSeekingRef.current(false);
        }
    }, []);
    const flush = useCallback(() => {
        stopHold();
        if (pendingRef.current) {
            commit();
        }
        commit.flush();
        setSeekingRef.current(false);
    }, []);
    const release = useCallback(() => {
        stopHold();
        if (pendingRef.current) {
            commit();
            requestAnimationFrame(commit.flush);
        }
    }, []);
    const seekTo = useCallback((time: number) => {
        cancel();
        onSeekRef.current(time);
    }, []);
    const seekBy = useCallback((offset: number) => {
        if (timeRef.current === null) return;

        reset.cancel();
        commit.cancel();

        const direction: 1 | -1 = offset < 0 ? -1 : 1;
        const now = Date.now();
        const hold = holdRef.current;
        if (hold !== null && hold.direction !== direction) {
            return; // apertou o lado oposto sem soltar: ignora
        }

        const heldMs = hold !== null ? now - hold.startedAt : 0;
        const frameMs = hold !== null ? now - hold.lastAt : 0;
        holdRef.current = { direction, startedAt: hold?.startedAt ?? now, lastAt: now };
        setSpeed(holdSpeed(heldMs));
        move(holdSeekOffset(direction, Math.abs(offset), heldMs, frameMs));
    }, []);

    useLayoutEffect(() => {
        return () => {
            stopHold();
            commit.cancel();
            reset.cancel();
        };
    }, []);

    return {
        time: target,
        speed,
        seekBy,
        seekTo,
        cancel,
        flush,
        release,
    };
};

export default useKeyboardSeek;
