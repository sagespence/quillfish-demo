// HTTP routes, origin checks, visitor cookies, and files from the built site.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pageAt } from '../shared/pages.ts';
import { REFERENCE_HEADER, SESSION_TAG_HEADER } from '../shared/reservations.ts';
import type { SessionStatus } from '../shared/reservations.ts';
import { LOCAL_CONNECT_SOURCES } from '@tensorpass/aiconnect/local-connection';
import { refusal } from '../src/chat/words.ts';
import { SessionLimit, visitorAddress } from './limit.ts';
import type { Store } from './store.ts';
import type { createMcp } from './mcp.ts';

export const BODY_LIMIT = 8_192;
const COOKIE = 'quillfish_session';
const REFERENCE = /^[a-z0-9-]{36}$/;
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};
const security = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  `connect-src 'self' https://plan.tensorpass.app https://openrouter.ai ${LOCAL_CONNECT_SOURCES.join(' ')}`,
  "worker-src 'self' blob:",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function headers(res: ServerResponse) {
  res.setHeader('Content-Security-Policy', security);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cache-Control', 'no-store');
  // A demonstration of a made-up restaurant has no place in search results.
  res.setHeader('X-Robots-Tag', 'noindex');
}

function json(res: ServerResponse, status: number, value: object) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

function methodNotAllowed(res: ServerResponse, allow: string) {
  res.setHeader('Allow', allow);
  json(res, 405, { code: 'method_not_allowed' });
}

class BodyError extends Error {
  readonly status: number;

  constructor(status: number) {
    super('Invalid request body');
    this.status = status;
  }
}

async function body(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > BODY_LIMIT) {
      throw new BodyError(413);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const raw = await body(req);
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw new BodyError(400);
  }
}

function sessionId(req: IncomingMessage): string | undefined {
  const cookie = req.headers.cookie?.split(';').find((part) => part.trimStart().startsWith(`${COOKIE}=`));
  return cookie?.trim().slice(COOKIE.length + 1);
}

function apiResult(res: ServerResponse, result: object, successStatus = 200) {
  const code = 'code' in result ? result.code : undefined;
  const status = code === 'not_this_session' ? 404 :
    code === 'invalid_details' ? 400 : code === 'limit_reached' ? 429 : code ? 409 : successStatus;
  json(res, status, result);
}

// What depends on where the server runs: the limit on new sessions, how many proxies to trust for a visitor's
// address, and the one origin that pages are served on, if the settings name one.
export interface Guard {
  limit: SessionLimit;
  hops: number;
  canonical?: string;
}

async function api(req: IncomingMessage, res: ServerResponse, path: string, store: Store, guard: Guard) {
  const id = sessionId(req);
  const expectedTag = req.headersDistinct[SESSION_TAG_HEADER.toLowerCase()]?.join(',');
  if (path === '/api/requests') {
    if (req.method !== 'GET') {
      return methodNotAllowed(res, 'GET');
    }
    const requests = store.list(id, expectedTag);
    return apiResult(res, Array.isArray(requests) ? { requests, count: requests.length } : requests);
  }
  const decision = /^\/api\/proposals\/([a-z0-9-]{36})\/(approve|decline|stop)$/.exec(path);
  const stopping = /^\/api\/references\/([a-z0-9-]{36})\/stop$/.exec(path);
  if (path !== '/api/session' && path !== '/api/proposals' && !decision && !stopping) {
    return json(res, 404, { code: 'not_found' });
  }
  if (req.method !== 'POST') {
    return methodNotAllowed(res, 'POST');
  }
  if (path === '/api/proposals') {
    const reference = req.headersDistinct[REFERENCE_HEADER.toLowerCase()]?.join(',');
    const details = await readJson(req);
    if (reference !== undefined && !REFERENCE.test(reference)) {
      return json(res, 400, { code: 'invalid_reference' });
    }
    return apiResult(res, store.propose(id, details, expectedTag, reference), 201);
  }
  // Consume the bounded body on POST routes that take no inputs.
  if ((await body(req)).length) {
    return json(res, 400, { code: 'invalid_body' });
  }
  if (decision) {
    const action = decision[2] as 'approve' | 'decline' | 'stop';
    return apiResult(res, store.decide(id, decision[1], action));
  }
  if (stopping) {
    return apiResult(res, store.stopReference(id, stopping[1], expectedTag));
  }
  // Only a new session counts against an address. One that exists is confirmed however often it asks.
  const address = visitorAddress(req.socket.remoteAddress, req.headersDistinct['x-forwarded-for']?.join(','),
    guard.hops);
  if (!Array.isArray(store.list(id)) && !guard.limit.allows(address)) {
    return json(res, 429, refusal('too_many_sessions'));
  }
  const session = store.start(id);
  if ('code' in session) {
    return apiResult(res, session);
  }
  if (session.created) {
    guard.limit.count(address);
  }
  // Set the cookie only for a new session. Repeating it when a session is confirmed would let a late reply
  // put an earlier session's cookie back.
  if (session.created) {
    const secure = req.headers.origin?.startsWith('https://') ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE}=${session.id}; Path=/; HttpOnly; SameSite=Strict${secure}`);
  }
  json(res, 200, {
    approvalTtlMs: store.lifetime,
    sessionTag: session.tag,
  } satisfies SessionStatus);
}

async function mcp(req: IncomingMessage, res: ServerResponse, serve: ReturnType<typeof createMcp>) {
  if (req.method !== 'POST') {
    return methodNotAllowed(res, 'POST');
  }
  const bytes = await body(req);
  const fields = new Headers();
  for (let index = 0; index < req.rawHeaders.length; index += 2) {
    fields.append(req.rawHeaders[index], req.rawHeaders[index + 1]);
  }
  const disconnected = new AbortController();
  res.once('close', () => disconnected.abort());
  const request = new Request('http://quillfish.local/mcp', {
    method: 'POST', headers: fields, body: new Uint8Array(bytes), signal: disconnected.signal,
  });
  const response = await serve(request, sessionId(req));
  if (!response) {
    res.destroy();
    return;
  }
  if (res.destroyed) {
    await response.body?.cancel();
    return;
  }
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.writeHead(response.status);
  if (response.body) {
    await pipeline(Readable.from(response.body), res);
  } else {
    res.end();
  }
}

async function serveFile(req: IncomingMessage, res: ServerResponse, path: string, dist: string) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return methodNotAllowed(res, 'GET, HEAD');
  }
  const asset = /^\/(assets\/[\w.-]+|quillfish\.svg)$/.exec(path)?.[1];
  const page = pageAt(path);
  // An address with no file extension is a page of the app. An unknown one gets the app's not-found page.
  // The bare /api is not a page: it gets the same JSON 404 as any unknown API address.
  const filename = asset ?? (page || path !== '/api' && !/\.[^/]*$/.test(path) ? 'index.html' : undefined);
  const contentType = filename && types[extname(filename)];
  if (!filename || !contentType) {
    return json(res, 404, { code: 'not_found' });
  }
  const file = join(dist, filename);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) {
    return json(res, 404, { code: 'not_found' });
  }
  res.writeHead(asset || page ? 200 : 404, {
    'Content-Type': contentType,
    'Content-Length': info.size,
    'Cache-Control': filename.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') {
    res.end();
  } else {
    await pipeline(createReadStream(file), res);
  }
}

// The same host can be written in any case, with a trailing dot or with its scheme's own port. Redirecting one of
// those could send a visitor round in a loop behind a proxy that writes it so. Only a plain host with an optional
// port is read: the URL parser would pass over a user, a path, a query or a fragment.
function sameHost(asked: string | undefined, keyed: URL): boolean {
  if (!/^(?:\[[0-9a-f:.]+\]|[a-z0-9._-]+)(?::\d+)?$/i.test(asked ?? '')) {
    return false;
  }
  const host = URL.parse(`${keyed.protocol}//${asked}`)?.host;
  return host?.replace(/\.(?=:|$)/, '') === keyed.host;
}

// A host can give the service more than one address, and the site key works on one. Input: a request, its parsed
// address and the keyed origin. Output: where a page asked for elsewhere is sent, or nothing. The target's host
// comes from the setting alone; only the path and query come from the request.
function keyedAddress(req: IncomingMessage, url: URL, canonical: string): string | undefined {
  const path = url.pathname;
  const page = (req.method === 'GET' || req.method === 'HEAD') && path !== '/mcp' && path !== '/api' &&
    !path.startsWith('/api/') && (pageAt(path) || !/\.[^/]*$/.test(path));
  if (!page || sameHost(req.headers.host, new URL(canonical))) {
    return;
  }
  return new URL(canonical + (req.url?.startsWith('/') ? req.url : path + url.search)).href;
}

// dist is the built site's folder. Only a test passes another one.
export function routes(
  store: Store, serve: ReturnType<typeof createMcp>, allowedOrigins: () => readonly string[], dist = DIST,
  guard: Guard = { limit: new SessionLimit(Date.now), hops: 0 },
) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    headers(res);
    try {
      const url = URL.parse(req.url ?? '/', 'http://quillfish.local');
      if (!url) {
        return json(res, 400, { code: 'invalid_request' });
      }
      const path = url.pathname;
      const isApi = path.startsWith('/api/');
      if (req.method === 'POST' && (path === '/mcp' || isApi)) {
        const origins = req.headersDistinct.origin;
        // This is an origin filter. It neither authorizes actions nor stops clients from sending a false Origin.
        if (origins?.length !== 1 || origins[0] === 'null' || !allowedOrigins().includes(origins[0])) {
          req.resume();
          return json(res, 403, { code: 'origin_not_allowed' });
        }
      }
      const keyed = guard.canonical && keyedAddress(req, url, guard.canonical);
      if (keyed) {
        res.writeHead(302, { Location: keyed });
        res.end();
      } else if (isApi) {
        await api(req, res, path, store, guard);
      } else if (path === '/mcp') {
        await mcp(req, res, serve);
      } else {
        await serveFile(req, res, path, dist);
      }
    } catch (error) {
      if (res.headersSent || res.destroyed) {
        res.destroy();
        return;
      }
      if (error instanceof BodyError && error.status === 413) {
        res.setHeader('Connection', 'close');
        req.resume();
        return json(res, 413, { code: 'body_too_large' });
      }
      if (error instanceof BodyError) {
        return json(res, 400, { code: 'invalid_json' });
      }
      json(res, 500, { code: 'server_error' });
    }
  };
}
