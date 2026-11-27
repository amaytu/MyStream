// Copyright (C) 2026 MyStream contributors — GPL-2.0

import { useCallback, useState } from 'react';
import { getAudioPreference, setAudioPreference, hasAudioChoice } from 'stremio/services/AutoSource';
import type { Audio } from './useAutoSource';

type State = { id: string | null, audio: Audio, chosen: boolean };

const readState = (id: string | null): State => ({ id, audio: getAudioPreference(id) as Audio, chosen: hasAudioChoice(id) });

// Dublado/Legendado lembrado por título; a tela de detalhes e a do episódio leem o mesmo valor.
// "chosen": o usuário já escolheu para este título (série: o episódio começa a tocar sozinho).
const useAudioPreference = (titleId: string | null | undefined): [Audio, (audio: Audio) => void, boolean] => {
    const id = typeof titleId === 'string' ? titleId : null;
    const [state, setState] = useState<State>(() => readState(id));
    // trocou de título sem desmontar: relê a preferência daquele título
    const current = state.id === id ? state : readState(id);
    if (current !== state) setState(current);

    const select = useCallback((audio: Audio) => {
        setAudioPreference(id, audio);
        setState({ id, audio, chosen: id !== null });
    }, [id]);

    return [current.audio, select, current.chosen];
};

export default useAudioPreference;
