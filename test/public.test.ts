// What a public address needs: what the free answers say and when, keeping search engines out, a clean stop on
// SIGTERM, a container file that carries what the server loads, a limit on new sessions and one address for pages.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { request } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { dirname, join, relative, resolve } from 'node:path';
import { mock } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { ProviderSession } from '@tensorpass/aiconnect';
import { SessionLimit, trustedHops, WINDOW_MS } from '../server/limit.ts';
import type { SiteFetch } from '../src/chat/siteApi.ts';
import { scriptedModelName, unknownAnswer } from '../src/model/scripted.ts';
import { builtSite } from './browser.ts';
import { cases, caseTest, modelFor } from './cases.ts';
import { chatWith, fixture, NOW, Visitor } from './fixture.ts';
import { withSource } from './panel.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = (path: string) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const training = 'Questions go to AI services that may train on them, so leave out personal details.';

// What the live site may hold of this app's own files. A new file goes here when the live site is meant to have it.
const liveMayHold = [
  'server/data.ts', 'shared/pages.ts', 'shared/reservations.ts', 'shared/restaurantTime.ts', 'src/main.tsx',
  'src/model/live.ts',
  ...['approval', 'conversation', 'next', 'siteApi', 'siteTools', 'transcript', 'words']
    .map((name) => `src/chat/${name}.ts`),
  ...['Answer', 'Board', 'BookPage', 'Booking', 'ChatPanel', 'DishPrints', 'FreeNote', 'Harbour', 'HomePage',
    'LiveSite', 'Marks', 'MenuSection', 'NotFound', 'QuickBar', 'Site', 'Visit', 'WaitingSign', 'router']
    .map((name) => `src/ui/${name}.tsx`),
  ...['openChat', 'serviceClock', 'useNow'].map((name) => `src/ui/${name}.ts`),
];

caseTest('G-10', 0, async (app) => {
  // Words of our own stand in for the SDK's, to see which of them each state uses. Its opening line, which
  // promises free answers, is not used.
  const words = { intro: 'INTRO', left: '{count} LEFT', leftOne: 'ONE LEFT', title: 'TITLE', used: 'USED',
    busy: 'BUSY', refused: 'REFUSED', continueWith: 'CONTINUE', ownAi: 'OWN' };
  const session = {} as ProviderSession;
  await withSource(async ({ load, render }) => {
    const { FreeNote } = await load<typeof import('../src/ui/FreeNote.tsx')>('/src/ui/FreeNote.tsx');
    const shown = (free: Parameters<typeof FreeNote>[0]['free']) =>
      render(FreeNote, { free, words, connect: 'CONNECT' }).replace(/<[^>]+>/g, ' ').replace(/ +/g, ' ').trim();
    const private_ = `${training} Table requests here are simulated.`;
    assert.equal(shown({ session, left: null }), 'TensorPass gives up to 3 free answers in 24 hours. ' +
      `One question can use more than one, and sometimes none are available. ${private_} ` +
      'You can connect your own AI instead. CONNECT');
    const rest = `${private_} When free answers run out, connect your own AI. CONNECT`;
    assert.equal(shown({ session, left: 2 }), `2 LEFT ${rest}`);
    assert.equal(shown({ session, left: 1 }), `ONE LEFT ${rest}`);
    // Once they have ended, the panel's own connect button follows, and nothing is sent for free.
    assert.equal(shown({ left: 0, ended: 'free_used' }), 'USED OWN.');
    assert.equal(shown({ left: 0, ended: 'free_busy' }), 'BUSY OWN.');
    assert.equal(shown({ left: 0, ended: 'free_refused' }), 'REFUSED OWN.');
  });

  // With a site key the build offers the free answers, and there is no switch that turns them off.
  const saved = { ...process.env };
  try {
    Object.assign(process.env, { VITE_TENSORPASS_SITE_KEY: 'quillfish-test-site-key', VITE_FREE_ANSWERS: 'off' });
    await withSource(async ({ load }) => {
      const { liveClient } = await load<typeof import('../src/model/live.ts')>('/src/model/live.ts');
      // Read from the SDK's own field, as G-5 reads the accounts. Nothing is asked of TensorPass.
      const client = liveClient() as unknown as { web: { free: object | null } };
      assert.ok(client.web.free);
    });
  } finally {
    for (const name of ['VITE_TENSORPASS_SITE_KEY', 'VITE_FREE_ANSWERS']) {
      if (saved[name] === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = saved[name];
      }
    }
  }
  for (const path of ['src/model/live.ts', 'Dockerfile', 'README.md']) {
    assert.doesNotMatch(await source(path), /VITE_FREE_ANSWERS|freeAnswers:/, path);
  }
  // The README gives one count for a signed-out visitor, with what can make it less.
  const readme = await source('README.md');
  assert.match(readme, /up to 3 free answers in 24 hours, and one question can use more than one/);
  assert.equal([...readme.matchAll(/\d+ free answers/g)].length, 1);
  // Its other sentences that a run can hold to: what the script does with words it did not use, and no link to a
  // result file, which only a run writes.
  assert.match(readme, /a message that is not read drops it, and the whole request has to be sent again/);
  assert.doesNotMatch(readme, /\]\(test-results\//);
  assert.match(readme,
    /stand-ins that refuse, fail, ask for two tables or send wrong details \(G-10, G-11, U-13, U-18, U-20 and part of S17-8b\)/);
  // The live build holds none of the fixed script. The source maps name every file of this app that a build holds,
  // and the live build may hold these and no other: a script file under any name or folder would show, also one that
  // both builds import. The demo build shows that the script would be named. The script's own sentences are searched
  // for too, in case they are copied into one of these.
  const scriptWords = [scriptedModelName, unknownAnswer.slice(0, 40), 'This demo script only reads plain requests.'];
  const sources: Record<string, string[]> = {};
  for (const [mode, held] of [['demo', true], ['production', false]] as const) {
    const site = await builtSite(mode, {}, ['--sourcemap']);
    try {
      const files = await readdir(site.dist, { recursive: true });
      const read = (kind: RegExp) => Promise.all(files.filter((file) => kind.test(file))
        .map(async (file) => ({ at: join(site.dist, file), text: await readFile(join(site.dist, file), 'utf8') })));
      // A map names its sources from its own folder. Each is then named from the project's folder, so that the
      // names of the folders above the project make no difference.
      sources[mode] = (await read(/\.map$/)).flatMap(({ at, text }) => (JSON.parse(text) as { sources: string[] })
        .sources.map((path) => relative(root, resolve(dirname(at), path))))
        .filter((path) => !path.includes('node_modules'));
      const built = (await read(/\.(js|html)$/)).map(({ text }) => text).join('\n');
      for (const words of scriptWords) {
        assert.equal(built.includes(words), held, `${mode}: ${words}`);
      }
    } finally {
      await site.close();
    }
  }
  // Without its maps the live build would name no file at all, and pass.
  for (const path of ['src/main.tsx', 'src/model/live.ts']) {
    assert.ok(sources.production.includes(path), `the live build's source maps do not name ${path}`);
  }
  assert.deepEqual([...new Set(sources.production)].filter((path) => !liveMayHold.includes(path)), []);
  for (const name of ['answers', 'scripted', 'table', 'understand']) {
    assert.ok(sources.demo.includes(`src/model/${name}.ts`), name);
  }
  // The case table and the result file say what these cases do.
  assert.equal(cases['G-10'], 'The free answers are explained, and stay on');
  assert.deepEqual((['G-10', 'G-11', 'G-13', 'U-13', 'U-14'] as const).map(modelFor), [
    'A stand-in that refuses; no AI model', 'TensorPass gateway played in the test browser; no AI model',
    'None: its one chat message is refused before the fixed script is called',
    'Quillfish fixed script, with stand-ins that fail or ask for two tables',
    'Quillfish fixed script',
  ]);

  // A question refused because the free answers ended is not one to "ask again".
  const visitor = await app.visitor();
  const refusedWith = async (code: string) => {
    const model: ProviderSession = { providerId: 'test', model: 'test', async chat() {
      throw Object.assign(new Error('refused'), { code });
    } };
    const chat = chatWith(visitor, 0, visitor.fetch, NOW, model);
    await chat.ask('Hello');
    return chat.last().notices;
  };
  for (const code of ['free_used', 'free_busy', 'free_refused']) {
    assert.deepEqual(await refusedWith(code),
      ['That question was not answered: the free answers have ended. Connect your AI to keep asking.'], code);
  }
  assert.deepEqual(await refusedWith('provider_down'), ['The answer could not finish. You can ask again.']);
});

// The server on its own, as a container runs it. Input: nothing. Output: its address, process and end.
async function running() {
  const server = spawn(process.execPath, ['server/main.ts'],
    { cwd: root, env: { ...process.env, PORT: '0', BIND_ADDRESS: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  const [line] = await once(server.stdout, 'data');
  const port = Number(/:(\d+)\s*$/.exec(String(line))?.[1]);
  const ended = once(server, 'exit') as Promise<[number | null, string | null]>;
  return { server, port, ended };
}

// A POST whose body has only half arrived, so the server is in the middle of answering it.
function half(port: number) {
  const body = '{"date":"2027-01-12","time":"18:00","partySize":2}';
  const outgoing = request({ port, host: '127.0.0.1', path: '/api/proposals', method: 'POST',
    headers: { Origin: `http://127.0.0.1:${port}`, 'Content-Length': body.length } });
  const answer = new Promise<number | string>((done) => {
    outgoing.on('response', (response: IncomingMessage) => {
      response.resume();
      response.on('end', () => done(response.statusCode!));
    });
    outgoing.on('error', () => done('cut'));
  });
  outgoing.write(body.slice(0, 10));
  return { answer, finish: () => outgoing.end(body.slice(10)) };
}

caseTest('G-12', 0, async (app) => {
  for (const path of ['/', '/menu', '/nothing-here', '/api/nothing', '/mcp', '/x.png']) {
    const response = await fetch(app.origin + path);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex', path);
    await response.body?.cancel();
  }
  assert.match(await source('index.html'), /<meta name="robots" content="noindex" \/>/);
  // A target that is not an address is the caller's mistake, not the server's.
  const bad = await new Promise<[number, unknown, string]>((done, failed) => {
    const port = Number(new URL(app.origin).port);
    request({ port, host: '127.0.0.1', path: '//evil.example:99999/' }, (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => done([response.statusCode!, response.headers['x-robots-tag'], body]));
    }).on('error', failed).end();
  });
  assert.deepEqual(bad, [400, 'noindex', '{"code":"invalid_request"}']);
  assert.ok(!existsSync(resolve(root, 'public/.well-known')), 'no key file is served');

  // SIGTERM lets a request in progress finish, then ends the process cleanly.
  const first = await running();
  try {
    const busy = half(first.port);
    await wait(300);
    first.server.kill('SIGTERM');
    await wait(300);
    assert.equal(first.server.exitCode, null, 'still answering');
    busy.finish();
    assert.equal(await busy.answer, 404, 'the request in progress is answered');
    assert.deepEqual(await first.ended, [0, null]);
  } finally {
    first.server.kill('SIGKILL');
  }
  // A request that never finishes does not hold the process.
  const second = await running();
  try {
    const stuck = half(second.port);
    await wait(300);
    const from = Date.now();
    second.server.kill('SIGTERM');
    assert.deepEqual(await Promise.race([second.ended, wait(9_000, 'still running')]), [0, null]);
    assert.ok(Date.now() - from < 9_000);
    assert.equal(await stuck.answer, 'cut');
  } finally {
    second.server.kill('SIGKILL');
  }

  // The container file. This builds no image: it reads that the last stage has every file the server loads.
  const [build, run] = (await source('Dockerfile')).split(/^(?=FROM )/m).filter((stage) => stage.startsWith('FROM'));
  assert.match(build, /^FROM node:24/);
  assert.match(build, /^ARG VITE_TENSORPASS_SITE_KEY/m);
  assert.match(build, /npm ci/);
  assert.match(build, /npm run build$/m);
  assert.match(run, /^FROM node:24/);
  assert.match(run, /npm ci --omit=dev/);
  assert.match(run, /BIND_ADDRESS=0\.0\.0\.0/);
  assert.match(run, /^USER node$/m);
  assert.match(run, /^CMD \["node", "server\/main\.ts"\]$/m);
  const copied = [...run.matchAll(/^COPY (?!--from)(\S+) /gm)].map((found) => found[1].replace(/^\.\//, ''));
  const loaded = new Set<string>();
  const follow = async (path: string) => {
    if (loaded.has(path)) {
      return;
    }
    loaded.add(path);
    // Type-only imports are erased before the file runs.
    const code = (await source(path)).replace(/^import type [^;]+;/gm, '');
    for (const [, target] of code.matchAll(/from '(\.[^']+)'/g)) {
      await follow(relative(root, resolve(root, dirname(path), target)));
    }
  };
  await follow('server/main.ts');
  for (const path of loaded) {
    assert.ok(copied.some((entry) => path === entry || path.startsWith(`${entry.replace(/\/$/, '')}/`)),
      `the image lacks ${path}`);
  }
  const ignored = (await source('.dockerignore')).split('\n');
  for (const name of ['node_modules', 'dist', '.env*']) {
    assert.ok(ignored.includes(name), name);
  }
});

// Input: a running app and the X-Forwarded-For to send, if any. Output: the reply to asking for a new session.
const newSession = (origin: string, forwarded?: string, cookie?: string) => fetch(`${origin}/api/session`, {
  method: 'POST',
  headers: { Origin: origin, ...(forwarded !== undefined && { 'X-Forwarded-For': forwarded }),
    ...(cookie && { Cookie: cookie }) },
});
const statuses = async (origin: string, count: number, forwarded: (index: number) => string | undefined) => {
  const seen = [];
  for (let index = 0; index < count; index += 1) {
    const response = await newSession(origin, forwarded(index));
    seen.push(response.status);
    await response.body?.cancel();
  }
  return seen;
};
const twenty = Array.from({ length: 20 }, () => 200);
const tooMany = { code: 'too_many_sessions',
  message: 'Too many new chats have started from your network. Please try again in a few minutes.' };

caseTest('G-13', 0, async (app) => {
  // One trusted proxy: the address it added, on the right, is the visitor's. What is left of it gains nothing.
  const first = await newSession(app.origin, '198.51.100.1, 203.0.113.7');
  assert.equal(first.status, 200);
  const cookie = first.headers.get('Set-Cookie')!.split(';')[0];
  assert.deepEqual(await statuses(app.origin, 19, (index) => `192.0.2.${index}, 203.0.113.7`), twenty.slice(1));
  const refusedOne = await newSession(app.origin, '192.0.2.200, 203.0.113.7');
  assert.equal(refusedOne.status, 429);
  assert.equal(refusedOne.headers.get('Set-Cookie'), null);
  assert.deepEqual(await refusedOne.json(), tooMany);
  // A cookie the server did not give is no session.
  const madeUp = await newSession(app.origin, '203.0.113.7', 'quillfish_session=made-up');
  assert.equal(madeUp.status, 429);
  await madeUp.body?.cancel();
  // A session that already exists is confirmed, however often.
  for (let index = 0; index < 25; index += 1) {
    const again = await newSession(app.origin, '203.0.113.7', cookie);
    assert.equal(again.status, 200);
    await again.body?.cancel();
  }
  assert.deepEqual(await statuses(app.origin, 1, () => '203.0.113.8'), [200], 'another address');
  // Ten minutes after the first ones, the address may start new sessions again.
  app.advance(10 * 60_000 - 1);
  assert.deepEqual(await statuses(app.origin, 1, () => '203.0.113.7'), [429]);
  app.advance(1);
  assert.deepEqual(await statuses(app.origin, 1, () => '203.0.113.7'), [200]);
  // One IPv6 network of /64 is one visitor, however it is written. An IPv4 address written as IPv6 is IPv4.
  assert.deepEqual(await statuses(app.origin, 20, (index) => `2001:db8:1:2::${index + 1}`), twenty);
  assert.deepEqual(await statuses(app.origin, 3, (index) => ['2001:0DB8:0001:0002:ffff:0:0:1',
    '2001:db8:1:3::1', '::ffff:198.51.100.9'][index]), [429, 200, 200]);

  // The chat says why, in plain words.
  const late = new Visitor(app.origin);
  const forwarded: SiteFetch = (input, init = {}) => late.fetch(input, { ...init,
    headers: { ...init.headers as Record<string, string>, 'X-Forwarded-For': '2001:db8:1:2::99' } });
  const chat = chatWith(late, 0, forwarded);
  await chat.ask('Hello');
  assert.deepEqual(chat.last().notices, [tooMany.message]);
  assert.equal(chat.modelRequests.length, 0, 'no model is called, as the result file says');

  // Confirmations made before the limit is reached do not count towards it either.
  const own = await newSession(app.origin, '203.0.113.50');
  const ownCookie = own.headers.get('Set-Cookie')!.split(';')[0];
  for (let index = 0; index < 25; index += 1) {
    await (await newSession(app.origin, '203.0.113.50', ownCookie)).body?.cancel();
  }
  assert.deepEqual(await statuses(app.origin, 20, () => '203.0.113.50'), [...twenty.slice(1), 429]);

  // A refused request opens no session: after as many refusals as the server has places, there is still one.
  const refusals = await fixture({ trustedProxyHops: 1 });
  try {
    await statuses(refusals.origin, 20 + 256, () => '203.0.113.60');
    assert.deepEqual(await statuses(refusals.origin, 1, () => '203.0.113.61'), [200]);
  } finally {
    await refusals.close();
  }

  // The server's own limit is the bounded one. Its instance is taken from the one session it counts here.
  const counted = mock.method(SessionLimit.prototype, 'count');
  await statuses(app.origin, 1, () => '203.0.113.70');
  const wired = counted.mock.calls[0].this as SessionLimit;
  counted.mock.restore();
  for (let index = 0; index < 2_000; index += 1) {
    wired.count(`visitor ${index}`);
  }
  assert.equal(wired.size, 1_024);

  // What the limit does not do, as the README says: it slows one address, and does not cap what it holds.
  const held = await fixture({ trustedProxyHops: 1 });
  try {
    const cookies: string[] = [];
    // Twenty new ones in each ten minutes, and every one it has confirmed before it can go idle.
    for (let round = 0; round < 13; round += 1) {
      for (let index = 0; index < 20 && cookies.length < 256; index += 1) {
        const response = await newSession(held.origin, '203.0.113.80');
        assert.equal(response.status, 200);
        cookies.push(response.headers.get('Set-Cookie')!.split(';')[0]);
        await response.body?.cancel();
      }
      held.advance(10 * 60_000);
      for (const kept of cookies) {
        await (await newSession(held.origin, '203.0.113.80', kept)).body?.cancel();
      }
    }
    assert.equal(cookies.length, 256);
    const other = await newSession(held.origin, '203.0.113.81');
    assert.deepEqual([other.status, (await other.json()).code], [429, 'limit_reached']);
  } finally {
    await held.close();
  }
  assert.match(await source('README.md'), /one address that keeps its sessions alive can still hold all 256/i);

  // A header that is missing or shorter than the setting leaves the address of the connection.
  const two = await fixture({ trustedProxyHops: 2 });
  try {
    assert.deepEqual(await statuses(two.origin, 20, (index) => index % 2 ? `192.0.2.${index}` : undefined), twenty);
    assert.deepEqual(await statuses(two.origin, 1, () => 'not-an-address, 192.0.2.1'), [429]);
    assert.deepEqual(await statuses(two.origin, 1, () => '203.0.113.9, 192.0.2.1'), [200], 'two from the right');
  } finally {
    await two.close();
  }
  // With the setting off, the header is ignored.
  const none = await fixture({});
  try {
    assert.deepEqual(await statuses(none.origin, 21, (index) => `192.0.2.${index}`), [...twenty, 429]);
  } finally {
    await none.close();
  }

  // What the limit remembers is bounded, and old entries go.
  let now = 0;
  const limit = new SessionLimit(() => now, 3);
  for (const address of ['a', 'b', 'c', 'd', 'e']) {
    limit.count(address);
  }
  assert.equal(limit.size, 3);
  now = WINDOW_MS;
  limit.count('f');
  assert.equal(limit.size, 1);

  // The setting is a small whole number, or the server does not start.
  assert.deepEqual([undefined, '', '0', '1', '3'].map(trustedHops), [0, 0, 0, 1, 3]);
  for (const setting of ['-1', '1.5', 'one', 'true', '99']) {
    const server = spawn(process.execPath, ['server/main.ts'], { cwd: root,
      env: { ...process.env, PORT: '0', TRUSTED_PROXY_HOPS: setting }, stdio: ['ignore', 'ignore', 'pipe'] });
    let said = '';
    server.stderr.on('data', (chunk) => { said += chunk; });
    const timer = setTimeout(() => server.kill('SIGKILL'), 10_000);
    const [code] = await once(server, 'close') as [number | null];
    clearTimeout(timer);
    assert.equal(code, 1, setting);
    assert.match(said, /TRUSTED_PROXY_HOPS must be a whole number from 0 to 10/, setting);
  }
}, { trustedProxyHops: 1 });

// Input: a port, a method, a raw request target and a Host. Output: the status and where it sends the visitor.
function asked(port: number, method: string, path: string, host: string) {
  return new Promise<[number, string | undefined]>((done, failed) => {
    request({ port, host: '127.0.0.1', method, path, headers: { Host: host } }, (response) => {
      response.resume();
      response.on('end', () => done([response.statusCode!, response.headers.location]));
    }).on('error', failed).end();
  });
}

caseTest('G-14', 0, async (app) => {
  const port = Number(new URL(app.origin).port);
  const other = 'quillfish-123.us-central1.run.app';
  const keyed = 'https://quillfish.example';
  for (const [method, path, target] of [
    ['GET', '/', '/'], ['HEAD', '/', '/'], ['GET', '/menu?from=a%20b&x=1', '/menu?from=a%20b&x=1'],
    ['GET', '/nothing-here', '/nothing-here'], ['GET', '//evil.example/', '//evil.example/'],
    ['GET', '//evil.example/menu?x=//evil.example', '//evil.example/menu?x=//evil.example'],
    ['GET', '/\\evil.example', '//evil.example'], ['GET', 'http://evil.example/menu?x=1', '/menu?x=1'],
  ]) {
    const [status, location] = await asked(port, method, path, other);
    assert.equal(status, 302, path);
    assert.equal(location, keyed + target, path);
    assert.equal(new URL(location!).host, 'quillfish.example', path);
  }
  // The same host written another way: any case, the scheme's own port, or a trailing dot.
  for (const host of ['quillfish.example', 'QUILLFISH.example', 'quillfish.example:443', 'quillfish.example.',
    'Quillfish.Example.:443']) {
    assert.equal((await asked(port, 'GET', '/menu', host))[1], undefined, host);
  }
  // Anything but a plain host with an optional port is another address.
  for (const host of ['quillfish.example:80', 'quillfish.example:8443', 'quillfish.example..', 'other.example:443',
    'user@quillfish.example', 'other.example@quillfish.example', 'quillfish.example/other', 'quillfish.example?x=1',
    'quillfish.example#x', 'quillfish.example\\x', 'quillfish%2Eexample', 'quillfish.example:']) {
    assert.equal((await asked(port, 'GET', '/menu', host))[1], `${keyed}/menu`, host);
  }
  // fault 7, NM2: the port that may be left off is the one of the keyed address's own scheme.
  const bare = await fixture({ allowedOrigins: ['http://quillfish.example'] });
  try {
    const at = Number(new URL(bare.origin).port);
    assert.equal((await asked(at, 'GET', '/menu', 'quillfish.example:80'))[1], undefined);
    assert.equal((await asked(at, 'GET', '/menu', 'quillfish.example:443'))[1], 'http://quillfish.example/menu');
  } finally {
    await bare.close();
  }
  // An IPv6 address is written in brackets, and is the same host there too.
  const six = await fixture({ allowedOrigins: ['http://[::1]:3000'] });
  try {
    const at = Number(new URL(six.origin).port);
    assert.equal((await asked(at, 'GET', '/menu', '[::1]:3000'))[1], undefined);
    assert.equal((await asked(at, 'GET', '/menu', '[::2]:3000'))[1], 'http://[::1]:3000/menu');
  } finally {
    await six.close();
  }
  // Any IPv6 address, not only the loopback one, in either case.
  const far = await fixture({ allowedOrigins: ['http://[2001:db8::1]:3000'] });
  try {
    const at = Number(new URL(far.origin).port);
    assert.equal((await asked(at, 'GET', '/menu', '[2001:DB8::1]:3000'))[1], undefined);
    assert.equal((await asked(at, 'GET', '/menu', '[2001:db8::2]:3000'))[1], 'http://[2001:db8::1]:3000/menu');
  } finally {
    await far.close();
  }
  // One written with an IPv4 address inside has dots, and is read too.
  const mapped = await fixture({ allowedOrigins: ['http://[::ffff:127.0.0.1]:3000'] });
  try {
    const at = Number(new URL(mapped.origin).port);
    assert.equal((await asked(at, 'GET', '/menu', '[::ffff:127.0.0.1]:3000'))[1], undefined);
  } finally {
    await mapped.close();
  }
  // fault 6
  assert.match(await source('README.md'), /proxy that rewrites `Host`/);
  // A search engine is asked to leave the redirect out too.
  const moved = await new Promise((done, failed) => {
    request({ port, host: '127.0.0.1', path: '/menu', headers: { Host: other } }, (response) => {
      response.resume();
      done([response.statusCode, response.headers['x-robots-tag']]);
    }).on('error', failed).end();
  });
  assert.deepEqual(moved, [302, 'noindex']);
  // Files, the API and MCP answer where they are asked, and a POST is never sent elsewhere.
  for (const [method, path] of [
    ['GET', '/assets/x.js'], ['GET', '/quillfish.svg'], ['GET', '/x.png'], ['GET', '/api'],
    ['GET', '/api/requests'], ['GET', '/mcp'], ['POST', '/menu'],
  ]) {
    const [status, location] = await asked(port, method, path, other);
    assert.notEqual(status, 302, path);
    assert.equal(location, undefined, path);
  }
  // Without the setting, or with more than one origin in it, nothing is redirected.
  for (const allowedOrigins of [undefined, [keyed, 'https://second.example']]) {
    const open = await fixture({ allowedOrigins });
    try {
      assert.equal((await asked(Number(new URL(open.origin).port), 'GET', '/menu', other))[1], undefined);
    } finally {
      await open.close();
    }
  }
}, { allowedOrigins: ['https://quillfish.example'] });
