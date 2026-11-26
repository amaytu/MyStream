// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useCallback, useState } from 'react';
import { getAudioPreference, setAudioPreference } from 'stremio/services/AutoSource';
import type { Audio } from './useAutoSource';

// Dublado/Legendado lembrado por título; a tela de detalhes e a do episódio leem o mesmo valor.
const useAudioPreference = (titleId: string | null | undefined): [Audio, (audio: Audio) => void] => {
    const id = typeof titleId === 'string' ? titleId : null;
    const [state, setState] = useState<{ id: string | null, audio: Audio }>(() => ({ id, audio: getAudioPreference(id) }));
    // trocou de título sem desmontar: relê a preferência daquele título
    const current = state.id === id ? state : { id, audio: getAudioPreference(id) as Audio };
    if (current !== state) setState(current);

    const select = useCallback((audio: Audio) => {
        setAudioPreference(id, audio);
        setState({ id, audio });
    }, [id]);

    return [current.audio, select];
};

export default useAudioPreference;
