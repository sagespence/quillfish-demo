// Headless Chrome over its debugging protocol, and the built site on a loopback server, for the cases that need
// the mounted page. No package: Node has the WebSocket. Chrome cannot resolve any outside name.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { BODY_LIMIT, routes } from '../server/http.ts';
import { createMcp } from '../server/mcp.ts';
import { Store } from '../server/store.ts';

const root = fileURLToPath(new URL('../', import.meta.url));

// CHROME_PATH is taken at its word, so that a wrong one fails the cases instead of skipping them.
export const chromePath = process.env.CHROME_PATH || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find((path) => existsSync(path));
// False, or why the browser cases are skipped on this machine.
export const noChrome = chromePath ? false :
  'no Google Chrome or Chromium found; set CHROME_PATH to its program file to run this case';

// Input: a build mode, variables for it and any further build flags. Output: the built site, served with its server
// on one loopback port.
export async function builtSite(
  mode: 'demo' | 'production', env: Record<string, string> = {}, flags: string[] = [],
) {
  const dist = await mkdtemp(join(tmpdir(), 'quillfish-site-'));
  // A separate process, so that the build's settings do not leak into the other cases.
  await promisify(execFile)(process.execPath,
    [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--mode', mode, '--outDir', dist, '--emptyOutDir', ...flags],
    { cwd: root, env: { ...process.env, VITE_TENSORPASS_SITE_KEY: '', ...env } });
  const store = new Store(Date.now, 120_000);
  let origin = '';
  const server = createServer(routes(store, createMcp(store, {}, BODY_LIMIT), () => [origin], dist));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    // The folder the build wrote.
    dist,
    async close() {
      server.closeAllConnections();
      server.close();
      store.close();
      await rm(dist, { recursive: true, force: true });
    },
  };
}

type Message = {
  id?: number; method?: string; result?: Record<string, any>; error?: { message: string };
  params?: Record<string, any>;
};

export async function browser(width = 1280, height = 800) {
  assert.ok(chromePath, `This needs a browser: ${noChrome}.`);
  assert.ok(existsSync(chromePath) && statSync(chromePath).isFile(), `CHROME_PATH names no program: ${chromePath}`);
  const profile = await mkdtemp(join(tmpdir(), 'quillfish-chrome-'));
  const chrome = spawn(chromePath, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
    '--disable-extensions', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    'about:blank',
  ], { stdio: 'ignore' });
  let socket: WebSocket | undefined;
  async function close() {
    socket?.close();
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const gone = once(chrome, 'exit');
      chrome.kill();
      await gone;
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  try {
    let target: { webSocketDebuggerUrl: string } | undefined;
    for (let tries = 0; !target && tries < 120; tries += 1) {
      await wait(250);
      const port = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').then((text) => text.split('\n')[0])
        .catch(() => '');
      target = port ? await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())
        .then((list: { type: string; webSocketDebuggerUrl: string }[]) => list.find((item) => item.type === 'page'))
        .catch(() => undefined) : undefined;
    }
    assert.ok(target, 'Chrome did not start');
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await once(socket, 'open');
    let id = 0;
    const waiting = new Map<number, (message: Message) => void>();
    const listeners = new Map<string, (params: Record<string, any>) => void>();
    const errors: string[] = [];
    socket.addEventListener('message', ({ data }) => {
      const message: Message = JSON.parse(String(data));
      if (message.id) {
        waiting.get(message.id)?.(message);
        return;
      }
      if (message.method === 'Runtime.exceptionThrown') {
        errors.push(message.params?.exceptionDetails.exception?.description ?? message.params?.exceptionDetails.text);
      }
      listeners.get(message.method ?? '')?.(message.params ?? {});
    });
    const send = (method: string, params: object = {}) => new Promise<Record<string, any>>((resolve, reject) => {
      id += 1;
      const timer = setTimeout(() => reject(new Error(`Chrome did not answer ${method}`)), 20_000);
      waiting.set(id, (message) => {
        clearTimeout(timer);
        message.error ? reject(new Error(`${method}: ${message.error.message}`)) : resolve(message.result ?? {});
      });
      socket!.send(JSON.stringify({ id, method, params }));
    });
    const run = async <Value>(expression: string): Promise<Value> => {
      const { result, exceptionDetails } = await send('Runtime.evaluate',
        { expression, returnByValue: true, awaitPromise: true });
      assert.ok(!exceptionDetails, exceptionDetails?.exception?.description ?? exceptionDetails?.text);
      return result.value as Value;
    };
    // Wait for the page to satisfy an expression, so that no case depends on a fixed pause.
    const until = async (expression: string, label: string, ms = 15_000) => {
      const end = Date.now() + ms;
      while (!await run<boolean>(`Boolean(${expression})`).catch(() => false)) {
        if (Date.now() > end) {
          const seen = await run<string>('document.body.innerText.slice(-600)').catch(() => '');
          assert.fail(`The page never showed: ${label}. It ended with: ${seen}`);
        }
        await wait(50);
      }
    };
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Network.enable');
    await send('Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: width < 780 });
    return {
      send,
      run,
      until,
      errors,
      close,
      on: (method: string, listener: (params: Record<string, any>) => void) => listeners.set(method, listener),
      async open(url: string) {
        await send('Page.navigate', { url });
        await until('document.querySelector("h1") && document.readyState === "complete"', url);
      },
      // A real mouse press on the first visible, enabled control that matches.
      async click(selector: string, words = '') {
        const find = `[...document.querySelectorAll(${JSON.stringify(selector)})].find((element) =>
          element.getClientRects().length && !element.disabled && !element.closest('[inert]') &&
          (element.textContent || element.getAttribute('aria-label') || '').includes(${JSON.stringify(words)}))`;
        await until(find, `a control: ${selector} ${words}`);
        const spot = await run<{ x: number; y: number; hit: boolean }>(`(() => { const element = ${find};
          element.scrollIntoView({ block: 'center', behavior: 'instant' });
          const box = element.getBoundingClientRect();
          const x = box.x + box.width / 2, y = box.y + box.height / 2;
          return { x, y, hit: element.contains(document.elementFromPoint(x, y)) }; })()`);
        assert.ok(spot.hit, `${selector} ${words} is covered`);
        for (const type of ['mousePressed', 'mouseReleased']) {
          await send('Input.dispatchMouseEvent', { type, x: spot.x, y: spot.y, button: 'left', clickCount: 1 });
        }
      },
      // Pick an option as a choice from the list does: set it and tell the page it changed.
      async select(selector: string, value: string) {
        await run(`(() => { const element = document.querySelector(${JSON.stringify(selector)});
          element.value = ${JSON.stringify(value)};
          element.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      },
      // Type into the chat and press Enter.
      async say(text: string) {
        await until('document.querySelector("#question")', 'the chat box');
        await run('document.querySelector("#question").focus()');
        await send('Input.insertText', { text });
        for (const type of ['keyDown', 'keyUp']) {
          await send('Input.dispatchKeyEvent',
            { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' && { text: '\r' }) });
        }
      },
      // The browser's own Back (-1) and Forward (1).
      async history(step: number) {
        const { currentIndex, entries } = await send('Page.getNavigationHistory');
        await send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex + step].id });
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export type Browser = Awaited<ReturnType<typeof browser>>;

// TensorPass's gateway and OpenRouter, played here inside the browser. No request leaves it.
export function playGateway(page: Browser) {
  const asked: { path: string; body: string }[] = [];
  const play = { left: 3, busy: false };
  const base64 = (text: string) => Buffer.from(text).toString('base64');
  const cors = [
    { name: 'Access-Control-Allow-Origin', value: '*' },
    { name: 'Access-Control-Allow-Headers', value: '*' },
    { name: 'Access-Control-Expose-Headers', value: 'x-tensorpass-free-left, retry-after' },
  ];
  page.on('Fetch.requestPaused', ({ requestId, request }) => {
    const url = new URL(request.url);
    const reply = (status: number, body: string, type = 'application/json', extra: object[] = []) =>
      void page.send('Fetch.fulfillRequest', { requestId, responseCode: status, body: base64(body),
        responseHeaders: [...cors, { name: 'Content-Type', value: type }, ...extra] });
    if (request.method === 'OPTIONS') {
      return reply(204, '');
    }
    asked.push({ path: url.pathname, body: request.postData ?? '' });
    if (url.pathname === '/_plan/free/challenge') {
      return play.busy ? reply(429, '{"error":{"code":"plan_free_busy","message":"paused"}}') :
        reply(200, JSON.stringify({ algorithm: 'SHA-256', salt: 'salt', maxNumber: 4, signature: 'none',
          challenge: createHash('sha256').update('salt0').digest('hex') }));
    }
    if (url.pathname === '/_plan/free/pass') {
      return reply(200, JSON.stringify({ pass: 'a-test-pass', expiresAt: Date.now() + 900_000 }));
    }
    if (url.pathname === '/_plan/free/chat') {
      play.left -= 1;
      const chunk = { choices: [{ delta: { content: `Stand-in answer, ${play.left} to go.` }, finish_reason: 'stop' }] };
      return reply(200, `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, 'text/event-stream',
        [{ name: 'x-tensorpass-free-left', value: String(play.left) }]);
    }
    return reply(404, '{}');
  });
  return { asked, play };
}
