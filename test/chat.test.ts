// Scripted chat coverage over the site's actual MCP and visitor routes.
import assert from 'node:assert/strict';
import { menu } from '../server/data.ts';
import { IDLE_MS } from '../server/store.ts';
import { refusal } from '../src/chat/words.ts';
import type { RecordedRequest } from '../shared/reservations.ts';
import { caseTest } from './cases.ts';
import {
  chatWith, DETAILS, ok, refused, rpcResult, SAID, tableQuestion, toolRefuses, toolResult,
} from './fixture.ts';

{
  let leeksPrice: number | undefined;
  caseTest('P6-1', 0, async (app) => {
  const visitor = await app.visitor();
  const chat = chatWith(visitor, 3);
  const work = chat.ask('Which dishes are vegan?');
  await chat.until(({ turns, busy }) => busy && Boolean(turns.at(-1)?.answer));
  const first = chat.last().answer;
  await chat.until(({ turns, busy }) => busy && (turns.at(-1)?.answer.length ?? 0) > first.length);
  const second = chat.last().answer;
  assert.ok(second.startsWith(first));
  await work;
  assert.ok(chat.last().answer.startsWith(second));
  assert.ok(chat.last().answer.length > second.length, 'Both streamed snapshots were partial answers');
  assert.match(chat.last().answer, /Ember leeks/);
  assert.match(chat.last().answer, /White bean cream/);
  assert.doesNotMatch(chat.last().answer, /Charred mackerel/);
  async function checkMenuAnswer() {
    const request = visitor.trace.findLast((trace) => trace.response);
    assert.equal(request?.payload?.method, 'tools/call');
    assert.ok(request?.response);
    const result = toolResult<{ items: { name: string; price: number; description: string; diet: string }[] }>(
      rpcResult(await request.response),
    );
    assert.ok(result.items.length > 0 && result.items.every((item) => item.diet === 'Vegan'));
    const expected = ['Here are the vegan dishes on the sample menu.',
      ...result.items.map((dish) => `- ${dish.name}, $${dish.price}. ${dish.description}.`)].join('\n');
    chat.onlyShowed({ answer: expected });
    return result.items.find((item) => item.name === 'Ember leeks')?.price;
  }
  const original = await checkMenuAnswer();
  assert.equal(original, 18);
  leeksPrice = 37;
  await chat.ask('Which dishes are vegan?');
  assert.equal(await checkMenuAnswer(), leeksPrice);
  }, { menuForLookup: () => menu.map((dish) =>
    dish.name === 'Ember leeks' && leeksPrice !== undefined ? { ...dish, price: leeksPrice } : dish) });
}

caseTest('P6-2', 0, async (app) => {
  const visitor = await app.visitor();
  const chat = chatWith(visitor);
  await chat.ask('Is there parking nearby?');
  chat.onlyShowed({ answer: SAID.unknown });
  assert.equal(visitor.trace.some((trace) => trace.payload?.method === 'tools/call'), false);
});

caseTest('P6-3', 1, async (app) => {
  const visitor = await app.visitor();
  // The model's local calendar still says December 31 when UTC has reached January 1.
  const chat = chatWith(visitor, 0, visitor.fetch, Date.parse('2027-01-01T02:00:00Z'));
  const question = 'A table for 2 on Tue, Jan 12 at 18:00';
  const work = chat.ask(question);
  const proposal = await chat.card();
  assert.equal(chat.last().question, question);
  assert.deepEqual(proposal.details, DETAILS);
  assert.equal((await visitor.requests()).count, 0);
  assert.equal(visitor.trace.some(({ path }) => path.endsWith('/approve')), false);
  await chat.chat.decide(proposal.id, 'approve');
  await work;
  const { requests } = await visitor.requests();
  assert.equal(requests[0].proposalId, proposal.id);
  assert.deepEqual(requests[0].details, proposal.details);
  assert.equal(visitor.trace.find(({ payload }) => payload?.method === 'tools/call')?.protocol, '2026-07-28');
  assert.equal(requests[0].message, SAID.recorded);
  chat.onlyShowed({ answer: SAID.recorded, notices: [SAID.recorded], cards: ['pending', 'sending', 'approved'] });
});

caseTest('P6-4', 0, async (app) => {
  const visitor = await app.visitor();
  const chat = chatWith(visitor);
  const work = chat.ask(tableQuestion);
  const proposal = await chat.card();
  await chat.chat.decide(proposal.id, 'decline');
  await work;
  assert.equal(app.posts.filter(({ path }) => path === `/api/proposals/${proposal.id}/decline`).length, 1);
  refused(await visitor.decide(proposal), 'declined');
  chat.onlyShowed({ answer: SAID.noRequest, notices: [SAID.declined], cards: ['pending', 'sending', 'declined'] });
  assert.equal(chat.state().busy, false);
  assert.equal(visitor.trace.some(({ payload }) => payload?.method === 'tools/call'), false);
  await toolRefuses(visitor.tool(DETAILS, proposal.id), 'declined');
  assert.equal((await visitor.requests()).count, 0);
  await chat.ask('What are the opening hours?');
  assert.match(chat.last().answer, /Tuesday: 5 PM to 9 PM/);

  const start = visitor.trace.length;
  const late = chat.ask(tableQuestion);
  const expired = await chat.card();
  app.advance(120_000);
  await chat.chat.decide(expired.id, 'approve');
  await late;
  chat.onlyShowed({ answer: SAID.expired, notices: [SAID.expired], cards: ['pending', 'sending', 'expired'] });
  assert.equal(visitor.trace.slice(start).some(({ payload }) => payload?.method === 'tools/call'), false);
});

caseTest('P6-5', 0, async (app) => {
  const visitor = await app.visitor();
  const chat = chatWith(visitor, 6);
  const work = chat.ask('What is on the menu?');
  await chat.until(({ turns }) => Boolean(turns.at(-1)?.answer));
  const partial = chat.last().answer;
  assert.doesNotMatch(partial, /Charred mackerel/);
  const beforeStop = chat.published.length;
  await chat.chat.stop();
  assert.equal((await visitor.requests()).count, 0);
  await work;
  assert.equal(chat.state().busy, false);
  assert.equal(chat.last().answer, partial);
  assert.deepEqual(chat.last().notices, [SAID.stopped]);
  const afterStop = chat.published.slice(beforeStop);
  assert.ok(afterStop.length > 0);
  assert.ok(afterStop.every(({ turns }) => turns.at(-1)?.answer === partial), 'Nothing is added to a stopped answer');
  await chat.ask('What are the opening hours?');
  assert.match(chat.last().answer, /Monday: Closed/);
  assert.equal(chat.state().turns[0].answer, partial);

  const listWork = chat.ask('What is on the menu?');
  await chat.until(({ turns }) => /\n- $/.test(turns.at(-1)?.answer ?? ''));
  const beforeListStop = chat.published.length;
  await chat.chat.stop();
  await listWork;
  assert.ok(chat.published.slice(beforeListStop).every(({ turns }) =>
    ['Here is the sample menu.\n- ', 'Here is the sample menu.'].includes(turns.at(-1)?.answer ?? '')));
  assert.equal(chat.last().answer, 'Here is the sample menu.', 'A stopped answer must not end in an empty list marker');

  for (const [marker, replace] of [
    ['CookieMarker', () => visitor.forgetCookie()],
    ['IdleMarker', () => app.advance(IDLE_MS)],
  ] as const) {
    await chat.ask(`${marker}: Is there parking nearby?`);
    const beforeKept = chat.modelRequests.length;
    await chat.ask('Is there parking nearby?');
    assert.ok(JSON.stringify(chat.modelRequests.slice(beforeKept)).includes(marker));

    assert.equal((await visitor.requests()).count, 0);
    replace();
    const beforeReplaced = chat.modelRequests.length;
    await chat.ask('What are the opening hours?');
    assert.match(chat.last().answer, /Monday: Closed/);
    assert.equal(chat.state().turns.length, 1);
    assert.deepEqual(chat.last().notices, [SAID.cleared]);
    assert.ok(!JSON.stringify(chat.modelRequests.slice(beforeReplaced)).includes(marker));
  }
});

caseTest('S9-13', 1, async (app) => {
  for (const scenario of ['other tab', 'lost reply'] as const) {
    const visitor = await app.visitor();
    const original = await visitor.start();
    let loseReply = false;
    const chat = chatWith(visitor, 0, async (input, init) => {
      const response = await visitor.fetch(input, init);
      if (loseReply && new URL(input, app.origin).pathname === '/api/session') {
        loseReply = false;
        assert.equal(response.status, 200);
        assert.ok(response.headers.get('Set-Cookie'));
        await response.body?.cancel();
        throw new TypeError('The session response body was lost after the cookie was set.');
      }
      return response;
    });
    const earlier = 'OldVisitorMarker asks about parking.';
    const unsent = 'UnsentVisitorMarker asks about parking.';
    const next = 'Is there parking nearby?';
    await chat.ask(earlier);
    assert.equal(chat.last().question, earlier);
    assert.ok(JSON.stringify(chat.modelRequests).includes(earlier));
    assert.equal((await visitor.requests()).count, 0);
    visitor.forgetCookie();

    if (scenario === 'other tab') {
      // A second tab makes the session call with the same browser cookie jar.
      assert.notEqual((await visitor.start()).sessionTag, original.sessionTag);
    } else {
      loseReply = true;
      const count = chat.modelRequests.length;
      await chat.ask(unsent);
      assert.equal(chat.modelRequests.length, count);
      assert.equal(loseReply, false);
    }
    const before = chat.modelRequests.length;
    await chat.ask(next);
    const requests = chat.modelRequests.slice(before);
    assert.ok(requests.length);
    assert.ok(JSON.stringify(requests).includes(next));
    assert.doesNotMatch(JSON.stringify(requests), /OldVisitorMarker|UnsentVisitorMarker/);
    assert.deepEqual(chat.state().turns.map((turn) => turn.question), [next]);
    assert.deepEqual(chat.last().notices, [SAID.cleared]);

    const replacement = await visitor.start();
    assert.notEqual(replacement.sessionTag, original.sessionTag);
    assert.deepEqual(await visitor.start(), replacement);
    const tagAsCookie = await fetch(app.origin + '/api/requests', {
      headers: { Cookie: `quillfish_session=${replacement.sessionTag}` },
    });
    assert.equal(tagAsCookie.status, 404);
    refused(await tagAsCookie.json(), 'not_this_session');
  }

  for (const replaceCookie of [false, true]) {
    const visitor = await app.visitor();
    let proposalStatus: number | undefined;
    const chat = chatWith(visitor, 0, async (input, init) => {
      if (new URL(input, app.origin).pathname !== '/api/proposals') {
        return visitor.fetch(input, init);
      }
      assert.equal((await visitor.requests()).count, 0);
      visitor.forgetCookie();
      if (replaceCookie) {
        await visitor.start();
      }
      const response = await visitor.fetch(input, init);
      proposalStatus = response.status;
      return response;
    });
    const midTurn = `Could we get ${tableQuestion}.`;
    await chat.ask(midTurn);
    assert.equal(proposalStatus, 404);
    assert.equal(chat.modelRequests.length, 1);
    assert.ok(JSON.stringify(chat.modelRequests[0]).includes(midTurn));
    assert.deepEqual(chat.state().turns, []);
    assert.equal(chat.state().notice, SAID.cleared);
    assert.equal(visitor.trace.some(({ path }) => path.endsWith('/approve')), false);
    assert.equal(visitor.trace.some(({ payload }) => payload?.method === 'tools/call'), false);
    await chat.ask('Is there parking nearby?');
    assert.equal(chat.modelRequests.length, 2);
    assert.doesNotMatch(JSON.stringify(chat.modelRequests[1]), /Could we get/);
    assert.equal(chat.state().turns.length, 1);
  }

  // Another tab replaces the session as a named request leaves the page. Its reply may be lost as well, or the session
  // route may stop answering, so that only the refusal itself tells the page. A lost request may never have left the
  // page, or the server may have handled it in the earlier session or refused it in the new one.
  const earlier = 'OldVisitorMarker asks about parking.';
  const next = 'Is there parking nearby?';
  async function checkNext(chat: ReturnType<typeof chatWith>) {
    const before = chat.modelRequests.length;
    await chat.ask(next);
    assert.equal(chat.modelRequests.length, before + 1);
    assert.doesNotMatch(JSON.stringify(chat.modelRequests[before]), /OldVisitorMarker/);
    assert.deepEqual(chat.state().turns.map((turn) => turn.question), [next]);
  }
  for (const { at, question, choice, lost, down, later } of [
    { at: 'tools/list', question: 'What is on the menu?' },
    { at: 'tools/call', question: 'What is on the menu?' },
    { at: 'tools/list', question: 'What is on the menu?', lost: 'handled', later: true },
    { at: 'tools/call', question: 'What is on the menu?', lost: 'handled' },
    { at: '/api/proposals', question: tableQuestion, lost: 'not sent' },
    { at: '/api/proposals', question: tableQuestion, lost: 'handled' },
    { at: '/api/proposals', question: tableQuestion, lost: 'refused' },
    { at: '/api/proposals', question: tableQuestion, down: true },
    { at: '/approve', question: tableQuestion, choice: 'approve' },
    { at: '/approve', question: tableQuestion, choice: 'approve', lost: 'not sent' },
    { at: '/approve', question: tableQuestion, choice: 'approve', lost: 'handled' },
    { at: '/approve', question: tableQuestion, choice: 'approve', lost: 'refused' },
    { at: '/decline', question: tableQuestion, choice: 'decline', lost: 'handled' },
    { at: 'tools/call', question: tableQuestion, choice: 'approve' },
    { at: 'tools/call', question: tableQuestion, choice: 'approve', down: true },
    { at: '/stop', question: tableQuestion, choice: 'stop' },
    { at: '/stop', question: tableQuestion, choice: 'stop', lost: 'not sent' },
    { at: '/stop', question: tableQuestion, choice: 'stop', lost: 'handled' },
    { at: '/stop', question: tableQuestion, choice: 'stop', lost: 'refused' },
  ] as {
    at: string; question: string; choice?: 'approve' | 'decline' | 'stop';
    lost?: 'not sent' | 'handled' | 'refused'; down?: boolean; later?: boolean;
  }[]) {
    const label = `${at} ${question} ${lost ? `lost, ${lost}` : 'answered'}${down ? ', session route down' : ''}`;
    const visitor = await app.visitor();
    let armed = false;
    let routeDown = false;
    let sentBefore: number | undefined;
    const chat = chatWith(visitor, 0, async (input, init) => {
      const { pathname } = new URL(input, app.origin);
      const name = pathname === '/mcp' && typeof init?.body === 'string' ? JSON.parse(init.body).method : pathname;
      if (armed && name.endsWith(at)) {
        armed = false;
        if (lost === 'handled') {
          const response = await visitor.fetch(input, init);
          assert.ok(response.ok, `The server handled it: ${label}`);
          await response.body?.cancel();
        }
        assert.equal((await visitor.requests()).count, 0);
        visitor.forgetCookie();
        // Stop then asks for the recorded requests, so leave one of those lookups with no session at all.
        if (!(lost === 'not sent' && choice === 'stop')) {
          await visitor.start();
        }
        sentBefore = chat.modelRequests.length;
        routeDown = Boolean(down);
        if (lost === 'refused') {
          const response = await visitor.fetch(input, init);
          assert.equal(response.status, 404, `The new session refused it: ${label}`);
          await response.body?.cancel();
        }
        if (lost) {
          throw new TypeError('The response was lost.');
        }
      }
      if (routeDown && pathname === '/api/session') {
        throw new TypeError('The session route did not answer.');
      }
      return visitor.fetch(input, init);
    });
    await chat.ask(earlier);
    armed = true;
    const work = chat.ask(question);
    if (choice) {
      const proposal = await chat.card();
      await (choice === 'stop' ? chat.chat.stop() : chat.chat.decide(proposal.id, choice));
    }
    await work;
    routeDown = false;
    assert.equal(chat.modelRequests.length, sentBefore, `Nothing goes to the model after: ${label}`);
    if (later) {
      // Nothing after this loss asks the server again, so the next question finds the change.
      assert.deepEqual(chat.last().notices, [SAID.answerFailed], label);
    } else {
      assert.deepEqual(chat.state().turns, [], label);
      assert.equal(chat.state().notice, SAID.cleared, label);
    }
    await checkNext(chat);
  }

  // A reply that confirms the earlier session arrives after another tab has opened a new one. It must not put the
  // earlier cookie back. The reply can belong to another tab (0), the turn's first check (1) or the check before a
  // model call (2). In the last case the page cannot know yet, so one model call may start with the earlier chat.
  for (const call of [0, 1, 2]) {
    for (const bodyLost of [false, true]) {
      const label = `delayed confirmation ${call}${bodyLost ? ', body lost' : ''}`;
      const visitor = await app.visitor();
      let calls = Infinity;
      // The page catches anything thrown while it fetches, so these are checked after the question.
      let cookieSent: string | null | undefined;
      let replacement: object | undefined;
      let active: object | undefined;
      async function delayed(input: URL | string, init?: RequestInit) {
        const response = await visitor.send(input, init);
        cookieSent = response.headers.get('Set-Cookie');
        visitor.forgetCookie();
        replacement = await visitor.start();
        visitor.keepCookie(response);
        active = await visitor.start();
        if (bodyLost) {
          await response.body?.cancel();
          throw new TypeError('The session response body was lost.');
        }
        return response;
      }
      const chat = chatWith(visitor, 0, (input, init) =>
        new URL(input, app.origin).pathname === '/api/session' && --calls === 0
          ? delayed(input, init) : visitor.fetch(input, init));
      await chat.ask(earlier);
      const before = chat.modelRequests.length;
      if (call === 0) {
        await delayed('/api/session', { method: 'POST' }).catch((error) => assert.ok(bodyLost, error));
      } else {
        calls = call;
        await chat.ask('Is there parking nearby?');
        assert.equal(chat.modelRequests.length - before, call === 2 && !bodyLost ? 1 : 0, label);
      }
      assert.equal(cookieSent, null, `A confirmed session sets no cookie: ${label}`);
      assert.ok(replacement);
      assert.deepEqual(active, replacement, `The new session stays: ${label}`);
      await checkNext(chat);
    }
  }

  // The request is recorded and its receipt is on the way when the session is replaced. The receipt stays out of the
  // next model call and of the new session.
  {
    const visitor = await app.visitor();
    let recorded: Promise<string> | undefined;
    const chat = chatWith(visitor, 0, async (input, init) => {
      const response = await visitor.fetch(input, init);
      if (!recorded && visitor.reservationCalls() === 1) {
        recorded = response.clone().text();
        await visitor.requests();
        visitor.forgetCookie();
        await visitor.start();
      }
      return response;
    });
    await chat.ask(earlier);
    const before = chat.modelRequests.length;
    const work = chat.ask(tableQuestion);
    await chat.chat.decide((await chat.card()).id, 'approve');
    await work;
    assert.equal(ok(toolResult<RecordedRequest>(rpcResult(await recorded ?? ''))).message, SAID.recorded);
    assert.equal(chat.modelRequests.length, before + 1, 'Only the call that led to the card');
    assert.deepEqual(chat.state().turns, []);
    assert.equal(chat.state().notice, SAID.cleared);
    assert.equal((await visitor.requests()).count, 0);
    await checkNext(chat);
  }

  // The first session call opens the turn. The second one confirms it just before the model call.
  for (const call of [1, 2]) {
    for (const sessionTag of [undefined, '', 7, null, 'request never sent']) {
      const visitor = await app.visitor();
      let calls = Infinity;
      const chat = chatWith(visitor, 0, async (input, init) => {
        if (new URL(input, app.origin).pathname !== '/api/session' || --calls !== 0) {
          return visitor.fetch(input, init);
        }
        visitor.forgetCookie();
        if (sessionTag === 'request never sent') {
          throw new TypeError('The session request did not leave the page.');
        }
        return Response.json({ approvalTtlMs: 120_000, sessionTag });
      });
      await chat.ask(earlier);
      const before = chat.modelRequests.length;
      calls = call;
      await chat.ask('UnsentVisitorMarker asks about parking.');
      assert.equal(chat.modelRequests.length, before, 'An unidentified session sends nothing to the model');
      assert.deepEqual(chat.last().notices, [SAID.answerFailed]);
      await checkNext(chat);
      assert.deepEqual(chat.last().notices, [SAID.cleared]);
    }
  }

  // The earlier session has gone and the server has no room for another.
  const visitor = await app.visitor();
  let full = false;
  const chat = chatWith(visitor, 0, async (input, init) =>
    full && new URL(input, app.origin).pathname === '/api/session'
      ? Response.json(refusal('limit_reached'), { status: 429 }) : visitor.fetch(input, init));
  await chat.ask(earlier);
  const before = chat.modelRequests.length;
  full = true;
  await chat.ask(next);
  assert.equal(chat.modelRequests.length, before);
  assert.deepEqual(chat.state().turns.map((turn) => turn.question), [next]);
  assert.deepEqual(chat.last().notices, [SAID.cleared, SAID.limit]);
// One browser opens many sessions here, so each scenario's visitor comes from its own address.
}, { trustedProxyHops: 1 });
