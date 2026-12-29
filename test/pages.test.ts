// The separate pages: their addresses on the server, what each shows, how a link and the focus behave, the
// sentence the booking form sends, the model the live build names, the chat's step in the browser's history and
// the sign that a card waits.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from 'node:test';
import { catchOfDay, houseNotes, largestParty } from '../server/data.ts';
import { BODY_LIMIT, routes } from '../server/http.ts';
import { createMcp } from '../server/mcp.ts';
import { Store } from '../server/store.ts';
import { pageAt, pagePaths, pageTitle } from '../shared/pages.ts';
import { restaurantTime } from '../shared/restaurantTime.ts';
import { waitsUnseen } from '../src/chat/next.ts';
import { hear } from '../src/model/understand.ts';
import { bookableDays, tableRequest } from '../src/ui/serviceClock.ts';
import { caseTest } from './cases.ts';
import { chatWith, tableQuestion } from './fixture.ts';
import { withSource } from './panel.ts';

caseTest('G-1', 0, async () => {
  const dist = await mkdtemp(join(tmpdir(), 'quillfish-dist-'));
  await mkdir(join(dist, 'assets'));
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>app</title>');
  await writeFile(join(dist, 'assets', 'app.js'), 'export {};');
  const store = new Store(Date.now, 1_000);
  const server = createServer(routes(store, createMcp(store, {}, BODY_LIMIT), () => [], dist));
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const get = async (path: string, method = 'GET') => {
      const response = await fetch(origin + path, { method });
      const type = response.headers.get('content-type')?.split(';')[0];
      return [response.status, type, await response.text()] as const;
    };
    const app = '<!doctype html><title>app</title>';
    for (const path of ['/', '/menu', '/menu/', '/harbour', '/hours', '/book', '/book?code=abc']) {
      assert.deepEqual(await get(path), [200, 'text/html', app], path);
      assert.equal((await get(path, 'HEAD'))[0], 200, `HEAD ${path}`);
    }
    // An unknown address gets the app, which says so, with an honest status.
    for (const path of ['/nothing-here', '/menu/extra']) {
      assert.deepEqual(await get(path), [404, 'text/html', app], path);
    }
    // A missing file is still a missing file, and the API and MCP answer as before.
    for (const path of ['/favicon.ico', '/assets/gone.js', '/index.php', '/api/nothing']) {
      assert.deepEqual((await get(path)).slice(0, 2), [404, 'application/json'], path);
    }
    assert.deepEqual(await get('/api'), [404, 'application/json', '{"code":"not_found"}']);
    assert.deepEqual((await get('/assets/app.js')).slice(0, 2), [200, 'text/javascript']);
    assert.equal((await get('/mcp'))[0], 405);
    assert.equal((await get('/menu', 'POST'))[0], 405);
  } finally {
    server.close();
    store.close();
    await rm(dist, { recursive: true, force: true });
  }
});

caseTest('G-2', 0, async () => {
  const shown: Record<string, [heading: string, text: string]> = {
    '/': ['Today&#x27;s catch.', catchOfDay.description],
    '/menu': ['The menu', 'Salted cocoa pot'],
    '/harbour': ['By the water', houseNotes[2].text],
    '/hours': ['Hours', 'Weekly opening hours'],
    '/book': ['Book a table', 'Request this table'],
    '/nothing-here': ['Page not found', 'There is no page at this address.'],
  };
  assert.deepEqual(pagePaths, Object.keys(shown).slice(0, -1));
  await withSource(async ({ load, render }) => {
    const { Site } = await load<typeof import('../src/ui/Site.tsx')>('/src/ui/Site.tsx');
    const saved = globalThis.window;
    try {
      for (const [path, [heading, text]] of Object.entries(shown)) {
        globalThis.window = { location: { origin: 'http://quillfish.local', pathname: path } } as typeof window;
        const page = render(Site, {});
        const headings = [...page.matchAll(/<h1[^>]*>(.*?)<\/h1>/g)].map((found) => found[1].replace(/<[^>]+>/g, ''));
        assert.deepEqual(headings, [heading], path);
        assert.ok(page.includes(text), `${path} shows ${text}`);
        // No link jumps down the page it is on.
        assert.doesNotMatch(page, /href="[^"]*#/, path);
        const marked = [...page.matchAll(/<a href="([^"]+)"[^>]*aria-current="page"/g)].map((found) => found[1]);
        assert.ok(marked.every((href) => href === path), `${path} marks ${marked}`);
        assert.equal(marked.length > 0, pageAt(path) !== undefined, `${path} marks its own links`);
      }
    } finally {
      globalThis.window = saved;
    }
  });
  assert.equal(pageTitle('/menu/'), 'Menu | Quillfish Harbour Grill');
  assert.equal(pageTitle('/nothing-here'), 'Page not found | Quillfish Harbour Grill');
  assert.equal(new Set(pagePaths.map(pageTitle)).size, pagePaths.length);
});

caseTest('G-3', 0, async () => {
  await withSource(async ({ load }) => {
    const router = await load<typeof import('../src/ui/router.tsx')>('/src/ui/router.tsx');
    const saved = { window: globalThis.window, document: globalThis.document };
    const browser = Object.assign(new EventTarget(), {
      location: { pathname: '/' },
      scrolled: 0,
      pushed: [] as string[],
      history: {
        pushState(_state: unknown, _title: string, path: string) {
          browser.pushed.push(path);
          browser.location.pathname = path;
        },
      },
      scrollTo() { browser.scrolled += 1; },
    });
    const click = (changes: object = {}) => ({
      button: 0, defaultPrevented: false, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false,
      prevented: false, preventDefault() { this.prevented = true; }, ...changes,
    });
    try {
      globalThis.window = browser as unknown as typeof window;
      let told = 0;
      const stop = router.subscribe(() => { told += 1; });
      const link = router.Link({ to: '/menu', here: '/', children: 'Menu' });
      assert.equal(link.props.href, '/menu');
      assert.equal(link.props['aria-current'], undefined);
      assert.equal(router.Link({ to: '/menu', here: '/menu', children: 'Menu' }).props['aria-current'], 'page');
      // A new tab, a new window or a download stays the browser's business.
      for (const changes of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true },
        { altKey: true }, { defaultPrevented: true }]) {
        const event = click(changes);
        link.props.onClick(event);
        assert.equal(event.prevented, false, JSON.stringify(changes));
      }
      assert.deepEqual([browser.pushed, told], [[], 0]);
      const plain = click();
      link.props.onClick(plain);
      assert.deepEqual([plain.prevented, browser.pushed, told, router.currentPath()], [true, ['/menu'], 1, '/menu']);
      // The open page's own link only returns to the top.
      link.props.onClick(click());
      assert.deepEqual([browser.pushed, told, browser.scrolled], [['/menu'], 1, 1]);
      // Back and forward.
      browser.dispatchEvent(new Event('popstate'));
      assert.equal(told, 2);
      stop();
      browser.dispatchEvent(new Event('popstate'));
      assert.equal(told, 2);

      // A new page: its name on the tab, the top, and focus on its heading.
      let inChat = false;
      const focused: string[] = [];
      const part = (name: string) => ({ focus() { focused.push(name); } });
      const page = {
        title: '',
        activeElement: { closest: () => inChat ? {} : null },
        querySelector: (selector: string) => selector === 'main h1' ? part('heading') : null,
        getElementById: (id: string) => id === 'main' ? part('main') : null,
      };
      globalThis.document = page as unknown as Document;
      browser.scrolled = 0;
      router.showPage('First', false);
      assert.deepEqual([page.title, browser.scrolled, focused], ['First', 0, []], 'the first page is left alone');
      router.showPage('Second', true);
      assert.deepEqual([page.title, browser.scrolled, focused], ['Second', 1, ['heading']]);
      inChat = true;
      router.showPage('Third', true);
      assert.deepEqual([page.title, focused], ['Third', ['heading']], 'an open chat keeps the focus');

      // Closing the chat: back to its button, or to the page when the button has gone or is hidden.
      const asked: unknown[] = [];
      const button = (isConnected: boolean, boxes: number) => ({
        isConnected,
        getClientRects: () => ({ length: boxes }),
        focus(options: unknown) { focused.push('button'); asked.push(options); },
      }) as unknown as HTMLElement;
      focused.length = 0;
      router.returnFocus(button(true, 1));
      router.returnFocus(button(false, 0));
      router.returnFocus(button(true, 0));
      router.returnFocus(null);
      assert.deepEqual(focused, ['button', 'main', 'main', 'main']);
      assert.deepEqual(asked, [{ preventScroll: true }], 'closing the chat does not move the page');
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});

caseTest('G-4', 0, async () => {
  let sentences = 0;
  // Late in December, so that the two weeks run into the next year; a weekend lunch; and over a clock change.
  for (const at of ['2026-12-23T20:00:00Z', '2027-01-16T16:00:00Z', '2027-03-08T01:00:00Z']) {
    const instant = new Date(at);
    const today = restaurantTime(instant).date;
    for (const day of bookableDays(instant)) {
      for (const time of day.times) {
        for (let party = 1; party <= largestParty; party += 1) {
          const sentence = tableRequest(party, day.date, time);
          assert.deepEqual(hear(sentence, today), { date: day.date, time, partySize: party }, sentence);
          sentences += 1;
        }
      }
    }
  }
  assert.ok(sentences > 1_000, `${sentences} sentences`);
  // The sentence names the calendar date, so a wait past midnight cannot move it. The clock is set to the day
  // before, so that a sentence worded "tomorrow" would show on whatever day this runs.
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-23T20:00:00Z') });
  const sentence = tableRequest(2, '2026-12-24', '19:00');
  mock.timers.reset();
  assert.equal(sentence, 'I\'d like a table for 2 on Thu, Dec 24, 2026 at 7 PM');
  for (const readOn of ['2026-12-23', '2026-12-24', '2026-12-25', '2027-01-02']) {
    assert.equal(hear(sentence, readOn).date, '2026-12-24', `read on ${readOn}`);
  }
});

caseTest('G-5', 0, async () => {
  await withSource(async ({ load }) => {
    const { liveClient } = await load<typeof import('../src/model/live.ts')>('/src/model/live.ts');
    // The SDK keeps its sign-in accounts on the client and does not publish them, so this reads them there.
    const client = liveClient() as unknown as { web: { accounts: Map<string, { model: string }> } };
    assert.equal(client.web.accounts.get('openrouter')?.model, 'anthropic/claude-haiku-5.5');
  });
});

caseTest('G-6', 0, async () => {
  await withSource(async ({ load }) => {
    const router = await load<typeof import('../src/ui/router.tsx')>('/src/ui/router.tsx');
    const saved = globalThis.window;
    // A browser's history: going back takes effect later, when it says so with popstate.
    const browser = Object.assign(new EventTarget(), {
      pushed: [] as unknown[],
      backs: 0,
      history: {
        state: null as unknown,
        pushState(state: unknown, _title: string, path?: string) {
          assert.equal(path, undefined, 'the chat has no address of its own');
          browser.pushed.push(state);
          browser.history.state = state;
        },
        back() { browser.backs += 1; },
      },
    });
    const arrive = (state: unknown) => {
      browser.history.state = state;
      browser.dispatchEvent(new Event('popstate'));
    };
    try {
      globalThis.window = browser as unknown as typeof window;
      let told = 0;
      const stop = router.subscribe(() => { told += 1; });
      assert.equal(router.chatShown(), false);
      router.hideChat();
      assert.equal(browser.backs, 0, 'a closed chat has no step to go back over');
      router.showChat();
      router.showChat();
      assert.deepEqual([browser.pushed, told, router.chatShown()], [[{ chat: true }], 1, true]);
      // The browser's Back.
      arrive(null);
      assert.deepEqual([told, router.chatShown()], [2, false]);
      // Forward brings it back.
      arrive({ chat: true });
      assert.equal(router.chatShown(), true);
      // Closing from inside goes back once, however fast the second press comes.
      router.hideChat();
      router.hideChat();
      assert.equal(browser.backs, 1);
      arrive(null);
      assert.equal(router.chatShown(), false);
      router.showChat();
      router.hideChat();
      assert.equal(browser.backs, 2, 'the chat can be closed again');
      stop();
    } finally {
      globalThis.window = saved;
    }
  });
});

caseTest('G-7', 1, async (app) => {
  await withSource(async ({ load, render }) => {
    const { WaitingSign } = await load<typeof import('../src/ui/WaitingSign.tsx')>('/src/ui/WaitingSign.tsx');
    const sign = (waiting: boolean) => render(WaitingSign, { waiting, button: { current: null }, openChat() {} });
    // The region is there before the sign is, so that its arrival is heard.
    assert.equal(sign(false), '<div class="waiting-sign" role="status"></div>');
    const shown = sign(true);
    assert.match(shown, /^<div class="waiting-sign" role="status"><button type="button" aria-haspopup="dialog">/);
    assert.equal(shown.replace(/<[^>]+>/g, ''), 'Your table request is waiting. Review it');
  });

  const visitor = await app.visitor();
  const chat = chatWith(visitor);
  const endings: [string, string, (id: string) => unknown][] = [
    ['declined', 'Decline', (id) => chat.chat.decide(id, 'decline')],
    ['stopped', 'Stop', () => chat.chat.stop()],
    ['expired', 'two minutes pass, cut short here', () => undefined],
    ['approved', 'Approve', (id) => chat.chat.decide(id, 'approve')],
  ];
  assert.equal(waitsUnseen(chat.state(), false), false);
  for (const [status, how, end] of endings) {
    const work = chat.ask(tableQuestion);
    const proposal = await chat.card();
    assert.equal(waitsUnseen(chat.state(), false), true, how);
    assert.equal(waitsUnseen(chat.state(), true), false, 'no sign beside the open chat');
    const from = chat.published.length;
    await end(proposal.id);
    await work;
    assert.equal(chat.last().cards.at(-1)?.status, status, how);
    assert.equal(waitsUnseen(chat.state(), false), false, how);
    // Nothing after the choice brings the sign back, also while the choice is on its way.
    assert.ok(chat.published.slice(from).every((state) => !waitsUnseen(state, false)), how);
  }
}, { approvalTtlMs: 1_500 });
