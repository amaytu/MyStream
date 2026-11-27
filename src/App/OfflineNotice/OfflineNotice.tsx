// Copyright (C) 2026 MyStream contributors — GPL-2.0

import React, { useEffect, useState } from 'react';
import styles from './OfflineNotice.less';

const MESSAGE = 'Sem conexão com a internet. Os títulos voltam a carregar quando a rede voltar.';

// Aviso fixo no topo quando a TV perde a internet. Sem isso, as telas só ficavam carregando
// para sempre, sem explicar o motivo.
const OfflineNotice = () => {
    const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));

    useEffect(() => {
        const update = () => setOnline(navigator.onLine !== false);
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
        return () => {
            window.removeEventListener('online', update);
            window.removeEventListener('offline', update);
        };
    }, []);

    if (online) return null;
    return (
        <div className={styles['offline-notice']} role={'alert'}>
            <span className={styles['dot']} />
            {MESSAGE}
        </div>
    );
};

export default OfflineNotice;
