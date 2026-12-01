// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Rede local: quem pode acessar o servidor, IPs do PC e o anúncio mDNS/Bonjour
// (_mystream._tcp), que a TV usa para achar o PC sozinha, mesmo se o IP mudar (DHCP).

import os from 'node:os';
import { Bonjour, Service } from 'bonjour-service';

// O bonjour-service põe na resposta um registro A para cada placa do PC. A TV pega o primeiro
// (ex.: 172.x do WSL), não alcança e descarta o PC. Cada anúncio leva só o IP da própria
// interface. O endereço é preso na 1ª chamada de records(), que acontece dentro do publish().
let publishingAddress = null;
const allRecords = Service.prototype.records;
Service.prototype.records = function records() {
    if (this.mystreamAddress === undefined) this.mystreamAddress = publishingAddress;
    const list = allRecords.call(this);
    if (!this.mystreamAddress) return list;
    return list.filter((record) => record.type !== 'A' && record.type !== 'AAAA' || record.data === this.mystreamAddress);
};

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

/**
 * Um anúncio por interface: sem `interface`, o multicast sai por uma só placa — no Windows com
 * WSL/Hyper-V costuma ser a vEthernet (172.x) e a TV, no Wi-Fi, nunca recebe a resposta.
 */
export const advertise = ({ name, port, version }) => {
    const addresses = lanAddresses().filter(isPrivateAddress);
    const instances = (addresses.length ? addresses : [null]).map((address) => {
        const bonjour = new Bonjour(address ? { interface: address } : {});
        publishingAddress = address;
        const service = bonjour.publish({
            name: `${name} (${os.hostname()})`.slice(0, 63),
            type: 'mystream',
            protocol: 'tcp',
            port,
            host: `${os.hostname()}.local`, // alvo do SRV: sem .local o Android não resolve o IP
            txt: { path: '/manifest.json', version },
            probe: false, // sem sondagem: num reinício rápido o nome antigo ainda "existe" e o anúncio seria cancelado
        });
        publishingAddress = null;
        service.on('error', (error) => console.warn(`[mdns] ${address || 'padrão'}: ${error.message}`));
        return bonjour;
    });
    return () => Promise.all(instances.map((bonjour) => new Promise((resolve) => bonjour.unpublishAll(() => {
        bonjour.destroy();
        resolve();
    }))));
};
