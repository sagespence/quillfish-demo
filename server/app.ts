// Shared entry point for the running site and HTTP integration tests.
import { createServer } from 'node:http';
import { DEFAULT_TTL_MS } from '../shared/reservations.ts';
import type { MenuDish } from './data.ts';
import { BODY_LIMIT, routes } from './http.ts';
import { SessionLimit } from './limit.ts';
import { createMcp } from './mcp.ts';
import type { Hooks } from './mcp.ts';
import { Store } from './store.ts';
import type { Availability } from './store.ts';

export interface AppOptions {
  clock?: () => number;
  allowedOrigins?: readonly string[];
  approvalTtlMs?: number;
  availability?: Availability;
  hooks?: Hooks;
  menuForLookup?: () => readonly MenuDish[];
  // How many entries of X-Forwarded-For, from the right, were added by proxies that are trusted.
  trustedProxyHops?: number;
}

export function createApp(options: AppOptions = {}) {
  const ttl = options.approvalTtlMs ?? DEFAULT_TTL_MS;
  if (!Number.isSafeInteger(ttl) || ttl <= 0) {
    throw new RangeError('Approval lifetime must be a positive integer in milliseconds.');
  }
  const store = new Store(options.clock ?? Date.now, ttl, options.availability);
  const serve = createMcp(store, options.hooks ?? {}, BODY_LIMIT, options.menuForLookup);
  const origins = () => {
    const address = server.address();
    const port = address && typeof address === 'object' ? address.port : 3000;
    return options.allowedOrigins ?? [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
  };
  // Pages move to the allowed origin only when the settings name exactly one.
  const only = options.allowedOrigins?.length === 1 ? options.allowedOrigins[0] : '';
  const canonical = URL.canParse(only) && /^https?:$/.test(new URL(only).protocol) ? new URL(only).origin : undefined;
  const limit = new SessionLimit(options.clock ?? Date.now);
  const guard = { limit, hops: options.trustedProxyHops ?? 0, canonical };
  const server = createServer(routes(store, serve, origins, undefined, guard));
  server.once('close', () => store.close());
  return server;
}
