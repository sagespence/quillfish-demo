// A limit on how fast one visitor address may start sessions, so that one visitor cannot quickly use up the server's.
// It is not a cap on how many an address holds: one that keeps its sessions alive can still come to hold them all.
import { isIP } from 'node:net';

export const NEW_SESSIONS = 20;
export const WINDOW_MS = 10 * 60_000;
const MAX_ADDRESSES = 1_024;
const MAX_HOPS = 10;

/** Takes the clock and how many addresses to remember; counts the sessions each address started lately. */
export class SessionLimit {
  // When each address started its sessions, the address that has gone longest without starting one first.
  private readonly started = new Map<string, number[]>();
  private readonly clock: () => number;
  private readonly max: number;

  constructor(clock: () => number, max = MAX_ADDRESSES) {
    this.clock = clock;
    this.max = max;
  }

  get size(): number {
    return this.started.size;
  }

  private recent(address: string): number[] {
    const from = this.clock() - WINDOW_MS;
    return (this.started.get(address) ?? []).filter((at) => at > from);
  }

  /** Input: an address. Output: whether it may start another session now. */
  allows(address: string): boolean {
    return this.recent(address).length < NEW_SESSIONS;
  }

  /** Input: an address that has just started a session. Output: nothing; the start is remembered. */
  count(address: string): void {
    const times = [...this.recent(address), this.clock()].slice(-NEW_SESSIONS);
    this.started.delete(address);
    this.started.set(address, times);
    // Drop what is too old to count, and then the oldest if there is still too much.
    for (const [key, kept] of this.started) {
      if (this.started.size <= this.max && kept.at(-1)! > this.clock() - WINDOW_MS) {
        break;
      }
      this.started.delete(key);
    }
  }
}

/** Input: the TRUSTED_PROXY_HOPS setting. Output: the number; throws on anything but 0 to 10. */
export function trustedHops(setting: string | undefined): number {
  const hops = /^\d{0,2}$/.test(setting ?? '') ? Number(setting || 0) : Number.NaN;
  if (!(hops <= MAX_HOPS)) {
    throw new RangeError(`TRUSTED_PROXY_HOPS must be a whole number from 0 to ${MAX_HOPS}, not "${setting}".`);
  }
  return hops;
}

// One IPv6 network of /64 counts as one visitor: the rest of the address is the visitor's to choose.
function network(address: string): string {
  if (isIP(address) !== 6) {
    return address;
  }
  const words = (group: string) => {
    if (!group.includes('.')) {
      return [Number.parseInt(group, 16)];
    }
    const [a, b, c, d] = group.split('.').map(Number);
    return [a * 256 + b, c * 256 + d];
  };
  const [head = [], tail] = address.split('%')[0].split('::')
    .map((part) => part ? part.split(':').flatMap(words) : []);
  const all = tail ? [...head, ...new Array<number>(8 - head.length - tail.length).fill(0), ...tail] : head;
  // An IPv4 address written as IPv6 is that IPv4 address.
  if (all.slice(0, 5).every((word) => word === 0) && all[5] === 0xffff) {
    return [all[6] >> 8, all[6] & 255, all[7] >> 8, all[7] & 255].join('.');
  }
  return `${all.slice(0, 4).map((word) => word.toString(16)).join(':')}::/64`;
}

/**
 * Input: the connection's address, the X-Forwarded-For header, and how many of its entries from the right were
 * added by proxies that are trusted (0 ignores the header). Output: what the visitor is counted by.
 */
export function visitorAddress(socket: string | undefined, forwarded: string | undefined, hops: number): string {
  const named = hops ? forwarded?.split(',').at(-hops)?.trim() : undefined;
  return network(named && isIP(named) ? named : socket ?? '');
}
