declare module '@stremio/stremio-core-web/bridge';

declare module 'langs' {
    type Language = {
        name: string,
        local: string,
        ietf: string,
        '1': string,
        '2': string,
        '2B': string,
        '2T': string,
        '3': string,
    };

    const langs: { all: () => Language[] };
    export = langs;
}

declare module '*.less' {
    const resource: Record<string, string>;
    export = resource;
}

declare module 'stremio-router';
declare module 'stremio/components/NavBar';
declare module 'stremio/components/ModalDialog';
