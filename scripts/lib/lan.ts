/** This computer's address on the local Wi-Fi/Ethernet, for a phone on the same network. */
import { networkInterfaces } from 'node:os';

export function lanAddress(): string | null {
  const all = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    (list ?? []).filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map((i) => ({ name, address: i.address })));
  // Wi-Fi and Ethernet first (en0 on a Mac); container bridges last.
  const rank = (n: string) => (/^(en|wl|eth)/.test(n) ? 0 : /^(docker|br-|veth|bridge|vboxnet|utun)/.test(n) ? 2 : 1);
  all.sort((a, b) => rank(a.name) - rank(b.name));
  return all[0]?.address ?? null;
}
