// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Rede local: quem pode acessar o servidor, IPs do PC e o anúncio mDNS/Bonjour
// (_mystream._tcp), que a TV usa para achar o PC sozinha, mesmo se o IP mudar (DHCP).

import os from 'node:os';
import { Bonjour } from 'bonjour-service';

/** Só aceita endereços privados (LAN) e loopback. */
export const isPrivateAddress = (address) => {
    if (!address) return false;
    const ip = address.replace(/^::ffff:/, '');
    if (ip === '::1' || ip.startsWith('127.')) return true;
    if (/^(10\.|192\.168\.|169\.254\.)/.test(ip)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true;
    if (/^(fc|fd|fe80)/i.test(ip)) return true;
    return false;
};

export const lanAddresses = () => Object.values(os.networkInterfaces())
    .flat()
    .filter((item) => item && item.family === 'IPv4' && !item.internal)
    .map((item) => item.address);

export const advertise = ({ name, port, version }) => {
    const bonjour = new Bonjour();
    const service = bonjour.publish({
        name: `${name} (${os.hostname()})`.slice(0, 63),
        type: 'mystream',
        protocol: 'tcp',
        port,
        txt: { path: '/manifest.json', version },
        probe: false, // sem sondagem: num reinício rápido o nome antigo ainda "existe" e o anúncio seria cancelado
    });
    service.on('error', (error) => console.warn(`[mdns] ${error.message}`));
    return () => new Promise((resolve) => bonjour.unpublishAll(() => {
        bonjour.destroy();
        resolve();
    }));
};
