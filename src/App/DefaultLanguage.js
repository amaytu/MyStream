// Copyright (C) 2026 MyStream contributors — GPL-2.0

// O MyStream é PT-BR. No primeiro boot (e em perfis antigos que ainda estão em outro idioma por
// padrão) grava pt-BR nos ajustes uma única vez; se o usuário trocar depois, respeita.

const React = require('react');
const { useCore } = require('stremio/core');
const { useProfile } = require('stremio/common');

const STORAGE_KEY = 'mystream.defaultLanguageApplied';
const LANGUAGE = 'pt-BR';

const alreadyApplied = () => {
    try {
        return localStorage.getItem(STORAGE_KEY) === LANGUAGE;
    } catch (_) {
        return false;
    }
};

const markApplied = () => {
    try {
        localStorage.setItem(STORAGE_KEY, LANGUAGE);
    } catch (_) {
        // sem storage: tenta de novo no próximo boot, sem prejuízo
    }
};

const DefaultLanguage = () => {
    const core = useCore();
    const profile = useProfile();

    React.useEffect(() => {
        if (!profile.settings || alreadyApplied()) return;
        markApplied();
        if (profile.settings.interfaceLanguage === LANGUAGE) return;
        core.transport.dispatch({
            action: 'Ctx',
            args: {
                action: 'UpdateSettings',
                args: { ...profile.settings, interfaceLanguage: LANGUAGE },
            },
        });
    }, [core.transport, profile.settings]);

    return null;
};

module.exports = DefaultLanguage;
