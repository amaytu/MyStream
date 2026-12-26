import { useCallback, useEffect, useMemo, useRef } from 'react';

const useInterval = (duration: number) => {
    const interval = useRef<NodeJS.Timeout | null>(null);

    const cancel = useCallback(() => {
        interval.current && clearInterval(interval.current);
        interval.current = null;
    }, []);

    const start = useCallback((callback: () => void) => {
        cancel();
        interval.current = setInterval(callback, duration);
    }, [cancel, duration]);

    useEffect(() => cancel, [cancel]);

    return useMemo(() => ({ start, cancel }), [start, cancel]);
};

export default useInterval;
