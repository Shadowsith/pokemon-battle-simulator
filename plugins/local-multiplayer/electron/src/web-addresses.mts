import { networkInterfaces } from 'node:os';

/**
 * The machine's LAN addresses for the QR code (docs/local-webserver-concept.md,
 * 4.3): IPv4 only, no loopback and no link-local (169.254.*); known virtual
 * adapters (VirtualBox, WSL, Docker, …) sort last, the real NIC first.
 */

export interface HostAddress {
  ip: string;
  /** Interface name for the UI's address picker ("en0", "Wi-Fi", …). */
  iface: string;
  /** Hotspot interfaces only exist on Android; Electron never reports one. */
  hotspot: boolean;
}

const VIRTUAL = /virtualbox|vmware|vethernet|docker|wsl|utun|hyper-v|tap|tun/i;

export function lanAddresses(): HostAddress[] {
  const real: HostAddress[] = [];
  const virtual: HostAddress[] = [];
  for (const [iface, addrs] of Object.entries(networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue;
      const entry: HostAddress = { ip: addr.address, iface, hotspot: false };
      (VIRTUAL.test(iface) ? virtual : real).push(entry);
    }
  }
  return [...real, ...virtual];
}
