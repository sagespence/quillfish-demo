// Repeat requests and both controlled orders of the Stop and commit race.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { APPROVAL_TOKEN_META } from '@tensorpass/aiconnect';
import type { ProviderSession } from '@tensorpass/aiconnect';
import { REFERENCE_HEADER, RESERVATION_TOOL } from '../shared/reservations.ts';
import type { Proposal } from '../shared/reservations.ts';
import { dateLabel } from '../shared/restaurantTime.ts';
import type { SiteFetch } from '../src/chat/siteApi.ts';
import { caseTest } from './cases.ts';
import {
  chatWith, deferred, DETAILS, NOW, ok, refused, rpcResult, SAID, tableQuestion, toolRefuses, toolResult, WAIT_MS,
} from './fixture.ts';

caseTest('S17-1', 1, async (app) => {
  const visitor = await app.visitor();
  const proposal = await visitor.approved();
  const initial = await visitor.tool(DETAILS, proposal.id);
  assert.equal(initial.isError, false);
  assert.deepEqual(await visitor.decide(proposal), { status: 'recorded', request: initial.output });
  assert.deepEqual(await visitor.tool(DETAILS, proposal.id), initial);
});

caseTest('S17-1b', 4, async (app) => {
  // A separate client in the same session approves and records the request while its card is still open.
  // The reply to the visitor's own decision then arrives, or is lost.
  for (const { action, lost } of [
    { action: 'approve', lost: false }, { action: 'decline', lost: false },
    { action: 'approve', lost: true }, { action: 'decline', lost: true },
  ] as const) {
    const visitor = await app.visitor();
    let deciding = false;
    const chat = chatWith(visitor, 0, async (input, init) => {
      const response = await visitor.fetch(input, init);
      if (deciding && lost && new URL(input, app.origin).pathname.endsWith(`/${action}`)) {
        await response.body?.cancel();
        throw new TypeError('The decision response was lost.');
      }
      return response;
    });
    const work = chat.ask(tableQuestion);
    const proposal = await chat.card();
    assert.deepEqual(await visitor.decide(proposal), { status: 'approved' });
    const receipt = ok((await visitor.tool(DETAILS, proposal.id)).output);
    const calls = visitor.reservationCalls();
    deciding = true;
    await chat.chat.decide(proposal.id, action);
    await work;
    chat.onlyShowed(lost ? {
      answer: SAID.choiceFailed, notices: [SAID.choiceFailed], cards: ['pending', 'sending', 'closed'],
    } : {
      answer: SAID.recorded, notices: [SAID.stands, SAID.recorded], cards: ['pending', 'sending', 'approved'],
    }, `${action}${lost ? ', reply lost' : ''}`);
    assert.equal(JSON.stringify(chat.modelRequests.at(-1)?.messages.at(-1)).includes(receipt.id), !lost);
    assert.equal(visitor.reservationCalls(), calls, 'No second reservation call leaves the page');
    assert.deepEqual((await visitor.requests()).requests, [receipt]);
  }
});

{
  const bothArrived = deferred();
  const release = deferred();
  const arrivals: string[] = [];
  caseTest('S17-2', 1, async (app) => {
    const visitor = await app.visitor();
    const proposal = ok(await visitor.propose());
    const actions = Promise.all([0, 1].map(async () => {
      assert.deepEqual(await visitor.decide(proposal), { status: 'approved' });
      return visitor.tool(DETAILS, proposal.id);
    }));
    try {
      await waitFor(bothArrived.promise);
      assert.deepEqual(arrivals, [proposal.id, proposal.id]);
      assert.equal((await visitor.requests()).count, 0);
    } finally {
      release.resolve();
      const [first, second] = await actions;
      assert.equal(first.isError, false);
      assert.equal(second.isError, false);
      assert.equal(ok(first.output).id, ok(second.output).id);
    }
  }, {
    hooks: {
      async beforeCommit(id) {
        arrivals.push(id);
        if (arrivals.length === 2) {
          bothArrived.resolve();
        }
        await release.promise;
      },
    },
  });
}

caseTest('S17-3', 0, async (app) => {
  const visitor = await app.visitor();
  const proposal = ok(await visitor.propose());
  assert.deepEqual(await visitor.decide(proposal, 'stop'), { status: 'stopped' });
  refused(await visitor.decide(proposal), 'stopped');
  await toolRefuses(visitor.tool(DETAILS, proposal.id), 'stopped');

  // Stop from the page while its proposal is on the way, in each order the two can reach the server.
  for (const order of ['reply lost', 'reply after Stop', 'Stop first'] as const) {
    const visitor = await app.visitor();
    let reference = '';
    let created: Proposal | undefined;
    // The page catches anything thrown while it fetches, so results are checked out here.
    const late = Promise.withResolvers<object>();
    const chat = chatWith(visitor, 0, async (input, init) => {
      if (new URL(input, app.origin).pathname !== '/api/proposals') {
        return visitor.fetch(input, init);
      }
      reference = new Headers(init?.headers).get(REFERENCE_HEADER) ?? '';
      if (order === 'Stop first') {
        await chat.chat.stop();
        const response = await visitor.fetch(input, init);
        late.resolve(await response.clone().json());
        return response;
      }
      const response = await visitor.fetch(input, init);
      created = await response.clone().json() as Proposal;
      await chat.chat.stop();
      if (order === 'reply lost') {
        await response.body?.cancel();
        throw new TypeError('The proposal response was lost.');
      }
      return response;
    });
    await chat.ask(tableQuestion);
    chat.onlyShowed({ notices: [SAID.stopped] }, order);
    if (order === 'Stop first') {
      refused(await late.promise, 'stopped');
    } else {
      assert.ok(created);
      assert.deepEqual(created.details, DETAILS);
      refused(await visitor.decide(created), 'stopped');
      await toolRefuses(visitor.tool(DETAILS, created.id), 'stopped');
    }
    await toolRefuses(visitor.tool(DETAILS, reference), 'not_this_session');
    // A late copy of the proposal stays stopped, also after the approval lifetime and with no room for references.
    // Changed details do not free it either.
    const staysStopped = async () => {
      for (const details of [DETAILS, { ...DETAILS, partySize: 3 }, { ...DETAILS, time: '18:30' }]) {
        refused(await visitor.propose(details, reference), 'stopped');
      }
    };
    await staysStopped();
    app.advance(120_000);
    await staysStopped();
    const { sessionTag } = await visitor.start();
    for (let index = 1; index < 64; index += 1) {
      assert.deepEqual(await visitor.stopReference(randomUUID(), sessionTag), { status: 'stopped' });
    }
    refused(await visitor.stopReference(randomUUID(), sessionTag), 'limit_reached');
    await staysStopped();
    assert.equal((await visitor.requests()).count, 0);
  }

  // Stop on an open card. The card says so only once the server does, and never when nothing came back.
  for (const lost of [false, true]) {
    const visitor = await app.visitor();
    const chat = chatWith(visitor, 0, async (input, init) => {
      const response = await visitor.fetch(input, init);
      if (lost && /\/(stop|requests)$/.test(new URL(input, app.origin).pathname)) {
        await response.body?.cancel();
        throw new TypeError('The response was lost.');
      }
      return response;
    });
    const work = chat.ask(tableQuestion);
    const open = await chat.card();
    await chat.chat.stop();
    await work;
    chat.onlyShowed({
      notices: lost ? [SAID.checking, SAID.unconfirmed] : [SAID.stopped],
      cards: ['pending', 'sending', lost ? 'closed' : 'stopped'],
    });
    refused(await visitor.decide(open), 'stopped');
    await toolRefuses(visitor.tool(DETAILS, open.id), 'stopped');
  }

  // With no room for another reference the page gets no proposal, and cannot claim an early Stop was recorded.
  {
    const visitor = await app.visitor();
    const { sessionTag } = await visitor.start();
    for (let index = 0; index < 64; index += 1) {
      assert.deepEqual(await visitor.stopReference(randomUUID(), sessionTag), { status: 'stopped' });
    }
    let stopFirst = false;
    const late = Promise.withResolvers<object>();
    const chat = chatWith(visitor, 0, async (input, init) => {
      if (stopFirst && new URL(input, app.origin).pathname === '/api/proposals') {
        await chat.chat.stop();
        const response = await visitor.fetch(input, init);
        late.resolve(await response.clone().json());
        return response;
      }
      return visitor.fetch(input, init);
    });
    await chat.ask(tableQuestion);
    chat.onlyShowed({ answer: SAID.limit, notices: [SAID.limit] });
    stopFirst = true;
    await chat.ask(`${tableQuestion}, please`);
    refused(await late.promise, 'limit_reached');
    chat.onlyShowed({ notices: [SAID.checking, SAID.unconfirmed] });
    assert.equal((await visitor.requests()).count, 0);
  }

  // Reusing a reference never makes a second proposal, moves a deadline or reaches another session.
  const { sessionTag } = await visitor.start();
  const other = await app.visitor();
  const reference = randomUUID();
  const original = ok(await visitor.propose(DETAILS, reference));
  app.advance(60_000);
  assert.deepEqual(await visitor.propose(DETAILS, reference), original);
  refused(await visitor.propose({ ...DETAILS, partySize: 3 }, reference), 'details_changed');
  refused(await visitor.stopReference(reference), 'not_this_session');
  refused(await visitor.stopReference(reference, (await other.start()).sessionTag), 'not_this_session');
  assert.deepEqual(await other.stopReference(reference, (await other.start()).sessionTag), { status: 'stopped' });
  assert.deepEqual(await visitor.decide(original), { status: 'approved' });
  await toolRefuses(visitor.tool(DETAILS, reference), 'not_this_session');
  assert.deepEqual(await visitor.stopReference(reference, sessionTag), { status: 'stopped' });
  await toolRefuses(visitor.tool(DETAILS, original.id), 'stopped');
  const lapsed = randomUUID();
  const lapsing = ok(await visitor.propose(DETAILS, lapsed));
  app.advance(120_000);
  assert.deepEqual(await visitor.propose(DETAILS, lapsed), lapsing);
  refused(await visitor.decide(lapsing), 'approval_expired');

  // The new route follows the Origin rule, and a malformed reference is refused.
  for (const origin of [undefined, 'null', 'http://outside.invalid']) {
    const response = await visitor.postWithOrigin(`/api/references/${randomUUID()}/stop`, origin);
    assert.equal(response.status, 403);
  }
  assert.deepEqual(await visitor.propose(DETAILS, 'short'), { code: 'invalid_reference' });
});

caseTest('S17-4', 0, async (app) => {
  const visitor = await app.visitor();
  const proposal = ok(await visitor.propose());
  const inTime = ok(await visitor.propose());
  app.advance(119_999);
  assert.deepEqual(await visitor.decide(inTime), { status: 'approved' });
  for (let step = 0; step < 2; step += 1) {
    // First exactly at the deadline, then after it.
    app.advance(1);
    refused(await visitor.decide(proposal), 'approval_expired');
    await toolRefuses(visitor.tool(DETAILS, proposal.id), 'not_approved');
    await toolRefuses(visitor.tool(DETAILS, inTime.id), 'approval_expired');
  }
});

async function waitFor(promise: Promise<void>) {
  const timeout = AbortSignal.timeout(WAIT_MS);
  const expired = () => Promise.reject(new Error('The server hook was not reached.'));
  const { promise: deadline, resolve } = Promise.withResolvers<void>();
  const elapse = () => resolve();
  timeout.addEventListener('abort', elapse, { once: true });
  try {
    await Promise.race([promise, deadline.then(expired)]);
  } finally {
    timeout.removeEventListener('abort', elapse);
  }
}

{
  const entered = deferred();
  const release = deferred();
  caseTest('S17-5', 0, async (app) => {
    const visitor = await app.visitor();
    const chat = chatWith(visitor);
    const work = chat.ask(tableQuestion);
    try {
      const proposal = await chat.card();
      await chat.chat.decide(proposal.id, 'approve');
      await waitFor(entered.promise);
      assert.equal((await visitor.requests()).count, 0);
      await chat.chat.stop();
      release.resolve();
      await toolRefuses(visitor.tool(DETAILS, proposal.id), 'stopped');
      await work;
      chat.onlyShowed({ notices: [SAID.stopped], cards: ['pending', 'sending', 'approved', 'stopped'] });
      assert.equal(chat.state().busy, false);
      await chat.ask('What are the hours?');
      assert.match(chat.last().answer, /Tuesday: 5 PM to 9 PM/);
    } finally {
      release.resolve();
    }
  }, { hooks: { async beforeCommit() { entered.resolve(); await release.promise; } } });
}

{
  let unavailable = (_date: string, _time: string) => false;
  let changeAtCommit: (id: string) => void;
  caseTest('S17-6', 0, async (app) => {
    app.advance(Date.parse('2027-01-12T22:59:59Z') - NOW);
    const visitor = await app.visitor();
    const chat = chatWith(visitor);
    async function loseSlot(question: string, change: () => void) {
      const work = chat.ask(question);
      const proposal = await chat.card();
      changeAtCommit = (id) => {
        assert.equal(id, proposal.id);
        change();
      };
      await chat.chat.decide(proposal.id, 'approve');
      await work;
      assert.equal(chat.last().cards.at(-1)?.status, 'approved');
      assert.equal((await visitor.requests()).count, 0);
      return chat.last().answer;
    }

    const taken = await loseSlot(tableQuestion, () => {
      unavailable = (date, time) => date === DETAILS.date && time === DETAILS.time;
    });
    assert.match(taken, /no table left/);
    assert.ok(taken.includes(`on ${dateLabel(DETAILS.date)} at 6:30 PM, 7 PM, 7:30 PM`));
    assert.match(chat.last().notices.join(' '), /6:30 PM/);

    const sunday = '2027-01-17';
    unavailable = (date, time) => date === sunday && time !== DETAILS.time;
    const lastOfDay = await loseSlot(`A table for 2 on ${dateLabel(sunday)} at ${DETAILS.time}`, () => {
      unavailable = (date) => date === sunday;
    });
    assert.match(lastOfDay, /no table left/);
    assert.ok(lastOfDay.includes('on Tue, Jan 19, 2027 at 5 PM, 5:30 PM, 6 PM'));

    unavailable = () => false;
    const elapsed = await loseSlot(tableQuestion, () => app.advance(2_000));
    assert.match(elapsed, /reservation time has already passed/);
    assert.ok(elapsed.includes(`on ${dateLabel(DETAILS.date)} at 6:30 PM, 7 PM, 7:30 PM`));
    refused(await visitor.propose(), 'invalid_details');
  }, {
    availability: (date, time) => unavailable(date, time) ? 0 : undefined,
    hooks: { beforeCommit(id) { changeAtCommit(id); } },
  });
}

caseTest('S17-6b', 0, async (app) => {
  const visitor = await app.visitor();
  let loseProposalReply = false;
  const chat = chatWith(visitor, 0, async (input, init) => {
    const response = await visitor.fetch(input, init);
    if (loseProposalReply && new URL(input, visitor.origin).pathname === '/api/proposals') {
      await response.body?.cancel();
      throw new TypeError('The proposal response was lost.');
    }
    return response;
  });

  await chat.ask(tableQuestion);
  assert.deepEqual(chat.last().cards, []);
  assert.match(chat.last().answer, /There is no table left at that time/);
  const offer = 'There is no table left at that time. Other free times are on Tue, Jan 12, 2027 at 5 PM, 5:30 PM, 6:30 PM.';
  chat.onlyShowed({ answer: offer, notices: [offer] });
  const refusedResult = chat.modelRequests.at(-1)?.messages.at(-1);
  assert.equal(refusedResult?.role, 'tool');
  assert.match(String(refusedResult?.content), /"code":"time_unavailable"/);
  assert.ok(String(refusedResult?.content).includes(JSON.stringify({
    alternatives: ['17:00', '17:30', '18:30'].map((time) => ({ date: DETAILS.date, time })),
  }).slice(1, -1)));

  loseProposalReply = true;
  await chat.ask(tableQuestion);
  assert.deepEqual(chat.last().cards, []);
  assert.equal(chat.last().answer, SAID.proposalFailed);
  assert.deepEqual(chat.last().notices, [SAID.proposalFailed]);
  const failedResult = chat.modelRequests.at(-1)?.messages.at(-1);
  assert.equal(failedResult?.role, 'tool');
  assert.match(String(failedResult?.content), /"code":"proposal_check_failed"/);

  assert.doesNotMatch(JSON.stringify(chat.state().turns), /declined/i);
  assert.equal(app.posts.filter(({ path }) => path === '/api/proposals').length, 2);
  assert.equal(app.posts.some(({ path }) => path?.endsWith('/approve')), false);
  assert.equal(visitor.trace.some(({ payload }) => payload?.method === 'tools/call'), false);
}, { availability: (_, time) => time === DETAILS.time ? 0 : undefined });

{
  const replies: string[] = [];
  caseTest('S17-7', 1, async (app) => {
    const visitor = await app.visitor();
    const chat = chatWith(visitor);
    const work = chat.ask(tableQuestion);
    const proposal = await chat.card();
    await chat.chat.decide(proposal.id, 'approve');
    await work;
    const { requests } = await visitor.requests();
    assert.equal(requests[0].proposalId, proposal.id);
    assert.equal(replies.length, 2);
    const receipts = replies.map((wire) => {
      const result = rpcResult(wire);
      assert.notEqual(result.isError, true);
      return toolResult(result);
    });
    assert.deepEqual(receipts, [requests[0], requests[0]]);
    const calls = visitor.trace.filter(({ payload }) => payload?.method === 'tools/call');
    assert.equal(calls.length, 2);
    for (const { payload } of calls) {
      const params = payload?.params as { name: string; _meta: Record<string, string> };
      assert.equal(params.name, RESERVATION_TOOL);
      assert.equal(params._meta[APPROVAL_TOKEN_META], proposal.id);
    }
    chat.onlyShowed({ answer: SAID.recorded, notices: [SAID.recorded], cards: ['pending', 'sending', 'approved'] });
  }, {
    hooks: {
      async afterCommit(_id, response) {
        replies.push(await response.clone().text());
        if (replies.length === 1) {
          return false;
        }
      },
    },
  });
}

{
  const entered = deferred();
  const release = deferred();
  caseTest('S17-8', 1, async (app) => {
    const visitor = await app.visitor();
    const chat = chatWith(visitor);
    const work = chat.ask(tableQuestion);
    try {
      const proposal = await chat.card();
      await chat.chat.decide(proposal.id, 'approve');
      await waitFor(entered.promise);
      const { requests } = await visitor.requests();
      assert.equal(requests[0].proposalId, proposal.id);
      await chat.chat.stop();
      release.resolve();
      await work;
      chat.onlyShowed({ notices: [SAID.stands, SAID.stopped], cards: ['pending', 'sending', 'approved'] });
      assert.equal(chat.state().busy, false);
      assert.deepEqual((await visitor.requests()).requests, requests);
      await chat.ask('What are the hours?');
      assert.match(chat.last().answer, /Tuesday: 5 PM to 9 PM/);
    } finally {
      release.resolve();
    }
  }, { hooks: { async afterCommit() { entered.resolve(); await release.promise; } } });
}

caseTest('S17-8b', 9, async (app) => {
  // Answer every named request, then lose its reply. The names are the ends of the paths.
  function losing(visitor: Awaited<ReturnType<typeof app.visitor>>, lost: string[], seen: string[] = []): SiteFetch {
    return async (input, init) => {
      const response = await visitor.fetch(input, init);
      const { pathname } = new URL(input, app.origin);
      seen.push(pathname);
      if (lost.some((name) => pathname.endsWith(name))) {
        await response.body?.cancel();
        throw new TypeError('The response was lost.');
      }
      return response;
    };
  }

  // The page already holds the receipt when Stop is pressed. It needs no lookup, even if the Stop reply is lost.
  // If the session is replaced instead, the page clears and leaves the receipt out.
  for (const { stopLost, replaced } of [{ stopLost: false }, { stopLost: true }, { stopLost: false, replaced: true }]) {
    const visitor = await app.visitor();
    const seen: string[] = [];
    const chat = chatWith(visitor, 6, losing(visitor, stopLost ? ['/stop'] : [], seen));
    const work = chat.ask(tableQuestion);
    await chat.chat.decide((await chat.card()).id, 'approve');
    await chat.until(({ turns }) => Boolean(turns.at(-1)?.answer));
    const { requests } = await visitor.requests();
    assert.equal(requests.length, 1);
    if (replaced) {
      visitor.forgetCookie();
      await visitor.start();
      const before = chat.published.length;
      await chat.chat.stop();
      await work;
      assert.deepEqual(chat.state().turns, []);
      assert.equal(chat.state().notice, SAID.cleared);
      assert.doesNotMatch(JSON.stringify(chat.published.slice(before)), /already recorded/);
      assert.equal((await visitor.requests()).count, 0);
      continue;
    }
    await chat.chat.stop();
    await work;
    assert.ok(SAID.recorded.startsWith(chat.last().answer));
    chat.onlyShowed({
      answer: chat.last().answer, notices: [SAID.recorded, SAID.stands, SAID.stopped], cards: ['pending', 'sending', 'approved'],
    });
    assert.equal(seen.filter((path) => path.endsWith('/stop')).length, 1);
    assert.equal(seen.includes('/api/requests'), false, 'A known receipt needs no lookup');
    assert.deepEqual((await visitor.requests()).requests, requests);
  }

  // The request is recorded but its reply has not reached the page when Stop is pressed.
  for (const { lost, replaced } of [
    { lost: ['/stop'] }, { lost: ['/stop', '/api/requests'] }, { lost: [], replaced: true },
    { lost: ['/stop'], replaced: true },
  ] as { lost: string[]; replaced?: boolean }[]) {
    const label = `lost: ${lost.join(' ')}${replaced ? ', session replaced' : ''}`;
    const visitor = await app.visitor();
    const seen: string[] = [];
    const fetcher = losing(visitor, lost, seen);
    const chat = chatWith(visitor, 0, async (input, init) => {
      const response = await fetcher(input, init);
      if (new URL(input, app.origin).pathname === '/mcp' && visitor.reservationCalls() === 1) {
        assert.equal((await visitor.requests()).count, 1, label);
        if (replaced) {
          visitor.forgetCookie();
          await visitor.start();
        }
        await chat.chat.stop();
      }
      return response;
    });
    const work = chat.ask(tableQuestion);
    await chat.chat.decide((await chat.card()).id, 'approve');
    await work;
    assert.equal(seen.includes('/api/requests'), lost.length > 0, label);
    if (replaced) {
      assert.deepEqual(chat.state().turns, [], label);
      assert.equal(chat.state().notice, SAID.cleared, label);
      assert.doesNotMatch(JSON.stringify(chat.published), /already recorded|could not confirm the reservation/, label);
      assert.equal((await visitor.requests()).count, 0, label);
    } else {
      const found = lost.length === 1;
      chat.onlyShowed({
        notices: found ? [SAID.checking, SAID.stands, SAID.stopped] : [SAID.checking, SAID.unconfirmed],
        cards: ['pending', 'sending', 'approved', ...(found ? [] : ['closed'])],
      }, label);
      assert.equal((await visitor.requests()).count, 1, label);
    }
  }

  // The page lost the proposal reply, so it knows only its own reference. Another client in the session repeats that
  // proposal, approves it and records it. Stop loses its reply too, and the lookup still finds the request.
  {
    const visitor = await app.visitor();
    const seen: string[] = [];
    let reference = '';
    const fetcher = losing(visitor, ['/api/proposals', '/stop'], seen);
    const chat = chatWith(visitor, 6, (input, init) => {
      reference ||= new Headers(init?.headers).get(REFERENCE_HEADER) ?? '';
      return fetcher(input, init);
    });
    const work = chat.ask(tableQuestion);
    await chat.until(({ turns }) => Boolean(turns.at(-1)?.answer));
    const proposal = ok(await visitor.propose(DETAILS, reference));
    assert.deepEqual(await visitor.decide(proposal), { status: 'approved' });
    const receipt = ok((await visitor.tool(DETAILS, proposal.id)).output);
    await chat.chat.stop();
    await work;
    assert.ok(seen.includes('/api/requests'));
    assert.ok(SAID.proposalFailed.startsWith(chat.last().answer));
    chat.onlyShowed({
      answer: chat.last().answer, notices: [SAID.proposalFailed, SAID.checking, SAID.stands, SAID.stopped],
    });
    assert.deepEqual((await visitor.requests()).requests, [receipt]);
  }

  // Two requests in one turn. The first is recorded and its receipt is known. Stop meets the second card, and both
  // the Stop replies and the lookup are lost. The first stays recorded and only the second is unconfirmed.
  {
    const visitor = await app.visitor();
    const seen: string[] = [];
    const model: ProviderSession = {
      providerId: 'two-requests',
      model: 'Two requests',
      chat: async () => ({
        model: 'Two requests',
        finishReason: 'toolCalls',
        message: {
          role: 'assistant',
          content: '',
          toolCalls: ['18:00', '18:30'].map((time) => ({
            id: `two-${time}`, name: RESERVATION_TOOL, arguments: { ...DETAILS, time },
          })),
        },
      }),
    };
    const chat = chatWith(visitor, 0, losing(visitor, ['/stop', '/api/requests'], seen), NOW, model);
    const work = chat.ask('Two tables');
    await chat.chat.decide((await chat.card()).id, 'approve');
    await chat.until(({ turns }) => turns.at(-1)?.cards.at(-1)?.status === 'pending' && turns.at(-1)?.cards.length === 2);
    await chat.chat.stop();
    await work;
    assert.ok(seen.includes('/api/requests'));
    chat.onlyShowed({
      notices: [SAID.recorded, SAID.checking, SAID.stands, SAID.unconfirmed],
      cards: ['pending', 'sending', 'approved', 'approved pending', 'approved sending', 'approved closed'],
    });
    const { requests } = await visitor.requests();
    assert.deepEqual(requests.map(({ details }) => details.time), ['18:00']);
  }
});
