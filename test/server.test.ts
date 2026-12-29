// Direct reservation, schema, origin, and isolation checks.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { dateLabel } from '../shared/restaurantTime.ts';
import { LOOKUP_TOOL, RESERVATION_TOOL } from '../shared/reservations.ts';
import { serviceTimes } from '../server/data.ts';
import { IDLE_MS } from '../server/store.ts';
import { caseTest } from './cases.ts';
import { renderPanel } from './panel.ts';
import { chatWith, DETAILS, NOW, ok, protocols, refused, SAID, tableQuestion, toolRefuses } from './fixture.ts';

caseTest('S9-1', 2, async (app) => {
  const visitor = await app.visitor();
  const receipts = [];
  for (const [index, protocol] of protocols.entries()) {
    const details = { ...DETAILS, time: index === 0 ? '18:00' : '18:30' };
    const proposal = await visitor.approved(details);
    const result = await visitor.tool(details, proposal.id, {}, protocol);
    assert.equal(result.isError, false);
    const receipt = ok(result.output);
    assert.deepEqual(receipt.details, details);
    assert.equal(receipt.proposalId, proposal.id);
    assert.equal(visitor.trace.at(-1)?.protocol, protocol);
    receipts.push(receipt);
  }
  assert.notEqual(receipts[0].id, receipts[1].id);
  assert.deepEqual((await visitor.requests()).requests, receipts);
});

caseTest('S9-2', 0, async (app) => {
  // It is still Tuesday night in New York after midnight UTC.
  app.advance(Date.parse('2027-01-13T00:29:59Z') - NOW);
  const visitor = await app.visitor();
  const details = { ...DETAILS, time: '19:30' };
  const proposal = await visitor.approved(details);
  for (const invalid of [
    { ...details, partySize: 0 }, { ...details, partySize: 7 }, { ...details, partySize: 2.5 },
    { ...details, partySize: '4' }, { ...details, date: '2027-02-30' }, { ...details, time: '25:00' },
    { ...details, date: '2027-01-09' }, { ...details, date: '2027-01-18' },
    { ...details, time: '06:00' }, { ...details, time: '19:00' },
  ]) {
    refused(await visitor.propose(invalid), 'invalid_details');
    await toolRefuses(visitor.tool(invalid, proposal.id), 'invalid_details');
  }
  app.advance(2_000);
  refused(await visitor.propose(details), 'invalid_details');
  await toolRefuses(visitor.tool(details, proposal.id), 'time_unavailable');
});

{
  let available = true;
  caseTest('S9-3', 0, async (app) => {
    const visitor = await app.visitor();
    const proposal = await visitor.approved();
    available = false;
    const error = await toolRefuses(visitor.tool(DETAILS, proposal.id), 'time_unavailable');
    assert.ok(error.alternatives);
    assert.ok(error.alternatives.some((slot) => slot.date === DETAILS.date && slot.time === '17:00'));
    assert.ok(error.alternatives.length <= 3);
    for (const slot of error.alternatives) {
      assert.ok(serviceTimes(slot.date).includes(slot.time), `Outside service hours: ${slot.date} ${slot.time}`);
      const details = { ...slot, partySize: DETAILS.partySize };
      assert.deepEqual(ok(await visitor.propose(details)).details, details);
    }
    refused(await visitor.propose(), 'time_unavailable');
  }, { availability: (_, time) => time === DETAILS.time && !available ? 0 : undefined });
}

caseTest('S9-4', 0, async (app) => {
  const visitor = await app.visitor();
  const pending = ok(await visitor.propose());
  for (const protocol of protocols) {
    await toolRefuses(visitor.tool(DETAILS, undefined, {}, protocol), 'not_approved');
    await toolRefuses(visitor.tool(DETAILS, pending.id, {}, protocol), 'not_approved');
    await toolRefuses(visitor.tool({ ...DETAILS, approved: true }, pending.id, {}, protocol), 'invalid_details');
    await toolRefuses(visitor.tool({ ...DETAILS, name: 'Sample' }, pending.id, {}, protocol), 'invalid_details');
    await toolRefuses(visitor.tool(DETAILS, pending.id, { approved: true }, protocol), 'not_approved');
    await toolRefuses(visitor.tool(DETAILS, 'made-up-id', { approved: true }, protocol), 'not_this_session');
  }
});

{
  let atCommit = () => {};
  caseTest('S9-5', 0, async (app) => {
    const visitor = await app.visitor();
    const control = await app.controlVisitor();
    const proposal = await visitor.approved();
    const racing = await visitor.approved();
    const inTime = await control.approved();
    app.advance(119_999);
    assert.equal((await control.tool(DETAILS, inTime.id)).isError, false);
    assert.equal((await control.requests()).count, 1);
    // The approval is still open when the call arrives and expires just before the commit.
    atCommit = () => app.advance(1);
    await toolRefuses(visitor.tool(DETAILS, racing.id), 'approval_expired');
    atCommit = () => {};
    await toolRefuses(visitor.tool(DETAILS, proposal.id), 'approval_expired');
    app.advance(1);
    await toolRefuses(visitor.tool(DETAILS, proposal.id), 'approval_expired');
    assert.equal((await visitor.requests()).count, 0);
  }, { hooks: { beforeCommit() { atCommit(); } } });
}

caseTest('S9-6', 1, async (app) => {
  const visitor = await app.visitor();
  const other = await app.visitor();
  const proposal = ok(await visitor.propose());
  refused(await other.decide(proposal), 'not_this_session');
  await toolRefuses(visitor.tool(DETAILS, proposal.id), 'not_approved');
  assert.deepEqual(await visitor.decide(proposal), { status: 'approved' });
  await toolRefuses(other.tool(DETAILS, proposal.id), 'not_this_session');
  refused(await other.decide(proposal), 'not_this_session');
  assert.equal((await visitor.requests()).count, 0);
  assert.equal((await other.requests()).count, 0);
  assert.equal((await visitor.tool(DETAILS, proposal.id)).isError, false);
  await toolRefuses(other.tool(DETAILS, proposal.id), 'not_this_session');
  refused(await other.decide(proposal), 'not_this_session');
  assert.equal((await visitor.requests()).count, 1);
  assert.equal((await other.requests()).count, 0);
});

caseTest('S9-7', 1, async (app) => {
  const visitor = await app.visitor();
  const proposal = await visitor.approved();
  const changes = [{ date: '2027-01-13' }, { time: '18:30' }, { partySize: 3 }];
  for (const protocol of protocols) {
    for (const changed of changes) {
      await toolRefuses(visitor.tool({ ...DETAILS, ...changed }, proposal.id, {}, protocol), 'details_changed');
      assert.equal((await visitor.requests()).count, 0);
    }
  }
  const receipt = await visitor.tool(DETAILS, proposal.id);
  assert.equal(receipt.isError, false);
  for (const protocol of protocols) {
    for (const changed of changes) {
      await toolRefuses(visitor.tool({ ...DETAILS, ...changed }, proposal.id, {}, protocol), 'details_changed');
      assert.deepEqual(await visitor.requests(), { count: 1, requests: [receipt.output] });
    }
    assert.deepEqual(await visitor.tool(DETAILS, proposal.id, {}, protocol), receipt);
  }
  assert.deepEqual((await visitor.requests()).requests, [receipt.output]);
});

for (const [id, origin, host] of [
  ['S9-8', undefined, undefined],
  ['S9-9', 'null', undefined],
  ['S9-10', 'http://outside.invalid', 'outside.invalid'],
] as const) {
  caseTest(id, 0, async (app) => {
    const visitor = await app.visitor();
    const approved = await visitor.approved();
    const pending = ok(await visitor.propose());
    const approvalPath = `/api/proposals/${pending.id}/approve`;
    for (const [path, proposalId] of [
      ['/mcp', approved.id], [approvalPath, undefined], ['/api/session', undefined], ['/api/proposals', undefined],
    ] as const) {
      const response = await visitor.postWithOrigin(path, origin, host, proposalId);
      assert.equal(response.status, 403);
      assert.deepEqual(JSON.parse(response.body), { code: 'origin_not_allowed' });
      assert.deepEqual(app.posts.at(-1), { path, origin, host: host ?? new URL(app.origin).host });
    }
    await toolRefuses(visitor.tool(DETAILS, pending.id), 'not_approved');
    assert.equal((await visitor.requests()).count, 0);

    const control = await app.controlVisitor();
    const controlProposal = ok(await control.propose());
    const allowedApproval = await control.postWithOrigin(
      `/api/proposals/${controlProposal.id}/approve`, app.origin, host,
    );
    assert.equal(allowedApproval.status, 200);
    assert.deepEqual(JSON.parse(allowedApproval.body), { status: 'approved' });
    const allowed = await control.postWithOrigin('/mcp', app.origin, host, controlProposal.id);
    assert.equal(allowed.status, 200);
    const { requests } = await control.requests();
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].details, DETAILS);
    assert.ok(allowed.body.includes(requests[0].id));

    const get = await fetch(app.origin + '/mcp');
    assert.equal(get.status, 405);
    assert.equal(get.headers.get('Allow'), 'POST');
    await get.body?.cancel();
  });
}

caseTest('S9-11', 4, async (app) => {
  const first = await app.visitor();
  const second = await app.visitor();
  const receipts = [];
  for (const time of ['18:00', '18:30', '19:00']) {
    const details = { ...DETAILS, time };
    const proposal = await first.approved(details);
    const receipt = await first.tool(details, proposal.id);
    assert.equal(receipt.isError, false);
    receipts.push(ok(receipt.output));
  }
  refused(await first.propose(DETAILS), 'time_unavailable');
  const fourth = { ...DETAILS, time: '19:30' };
  const proposal = await first.approved(fourth);
  await toolRefuses(first.tool(fourth, proposal.id), 'limit_reached');
  const independent = await second.approved();
  assert.equal((await second.tool(DETAILS, independent.id)).isError, false);
  const closed = [];
  for (let index = 0; index < 66; index += 1) {
    const entry = ok(await first.propose(fourth));
    assert.deepEqual(await first.decide(entry, 'decline'), { status: 'declined' });
    closed.push(entry);
  }
  for (const discarded of closed.slice(0, 6)) {
    refused(await first.decide(discarded), 'not_this_session');
  }
  refused(await first.decide(closed[6]), 'declined');
  refused(await first.decide(closed[65]), 'declined');
  assert.deepEqual(await first.requests(), { count: 3, requests: receipts });
  for (const receipt of receipts) {
    assert.deepEqual(await first.tool(receipt.details, receipt.proposalId), { isError: false, output: receipt });
  }
  for (let index = 0; index < 9; index += 1) {
    ok(await first.propose(fourth));
  }
  refused(await first.propose(fourth), 'limit_reached');
  assert.equal((await first.requests()).count, 3);
  assert.equal((await second.requests()).count, 1);

  // References stay until the session ends. At the cap the known ones still work and new ones are refused.
  const { sessionTag } = await second.start();
  const early = randomUUID();
  assert.deepEqual(await second.stopReference(early, sessionTag), { status: 'stopped' });
  const known = randomUUID();
  const kept = ok(await second.propose(fourth, known));
  for (let index = 2; index < 64; index += 1) {
    assert.deepEqual(await second.stopReference(randomUUID(), sessionTag), { status: 'stopped' });
  }
  refused(await second.stopReference(randomUUID(), sessionTag), 'limit_reached');
  refused(await second.propose(fourth, randomUUID()), 'limit_reached');
  app.advance(120_000);
  await first.requests();
  refused(await second.stopReference(randomUUID(), sessionTag), 'limit_reached');
  refused(await second.propose(fourth, early), 'stopped');
  refused(await second.propose({ ...fourth, partySize: 5 }, early), 'stopped');
  assert.deepEqual(await second.propose(fourth, known), kept);
  assert.deepEqual(await second.stopReference(known, sessionTag), { status: 'stopped' });
  refused(await second.propose(fourth, known), 'stopped');
  refused(await second.propose({ ...fourth, partySize: 5 }, known), 'stopped');
  ok(await second.propose(fourth));
  assert.equal((await second.requests()).count, 1);

  // Each from its own address, as the trusted proxy would name it: one address may only open 20 in 10 minutes.
  let addresses = 0;
  const openSession = () => fetch(app.origin + '/api/session', { method: 'POST',
    headers: { Origin: app.origin, 'X-Forwarded-For': `10.0.${Math.floor(++addresses / 250)}.${addresses % 250}` } });
  async function checkEmptySession(response: Response) {
    assert.equal(response.status, 200);
    const cookie = response.headers.get('Set-Cookie')?.split(';')[0];
    assert.ok(cookie);
    await response.json();
    const ledger = await fetch(app.origin + '/api/requests', { headers: { Cookie: cookie } });
    assert.equal(ledger.status, 200);
    assert.deepEqual(await ledger.json(), { count: 0, requests: [] });
    return cookie;
  }
  let inactiveCookie: string | undefined;
  for (let offset = 0; offset < 254; offset += 16) {
    const batch = await Promise.all(Array.from({ length: Math.min(16, 254 - offset) }, openSession));
    const cookies = await Promise.all(batch.map(checkEmptySession));
    inactiveCookie ??= cookies[0];
  }
  assert.ok(inactiveCookie);
  const capped = await openSession();
  assert.equal(capped.status, 429);
  refused(await capped.json(), 'limit_reached');

  app.advance(IDLE_MS - 1_000);
  await Promise.all([first.requests(), second.requests()]);
  app.advance(1_000);
  const expired = await fetch(app.origin + '/api/requests', { headers: { Cookie: inactiveCookie } });
  assert.equal(expired.status, 404);
  refused(await expired.json(), 'not_this_session');
  await checkEmptySession(await openSession());
}, { trustedProxyHops: 1 });

caseTest('S9-12', 1, async (app) => {
  const visitor = await app.visitor();
  const { tools } = await visitor.rpc('tools/list');
  assert.deepEqual(tools?.map((tool) => [tool.name, tool.annotations?.readOnlyHint]).sort(), [
    [LOOKUP_TOOL, true], [RESERVATION_TOOL, false],
  ]);
  const reservation = tools?.find((tool) => tool.name === RESERVATION_TOOL);
  assert.equal(reservation?.inputSchema.additionalProperties, false);
  assert.deepEqual(Object.keys(reservation?.inputSchema.properties ?? {}).sort(), ['date', 'partySize', 'time']);
  const chat = chatWith(visitor);
  const work = chat.ask(tableQuestion);
  const proposal = await chat.card();
  const card = chat.last().cards[0];
  assert.equal(card.status, 'pending');
  assert.deepEqual(card.proposal.details, DETAILS);
  assert.equal(card.disclosure, SAID.demonstration);
  const pending = await renderPanel(chat.chat, chat.state());
  const [, section] = /<section class="approval-card"[^>]*>([\s\S]*?)<\/section>/.exec(pending) ?? [];
  assert.ok(section, 'The panel shows the card');
  assert.ok(section.includes(`<p>${SAID.demonstration}</p>`), 'The card itself carries the demonstration wording');
  const { date, time, partySize } = proposal.details;
  assert.equal(time, '18:00');
  assert.deepEqual([...section.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map(([, name, value]) => [name, value]), [
    ['Date', `<time dateTime="${date}">${dateLabel(date)}</time>`], ['Local time', '6 PM'], ['Party size', String(partySize)],
  ]);
  assert.equal(dateLabel(date), 'Tue, Jan 12, 2027');
  assert.match(section, /<button type="button">Approve<\/button><button type="button">Decline<\/button>/);
  await chat.chat.decide(proposal.id, 'approve');
  await work;
  const answered = await renderPanel(chat.chat, chat.state());
  assert.match(answered, /<p class="card-status">Approved<\/p>/);
  const [, answer] = /<div class="answer">([\s\S]*?)<\/div>/.exec(answered) ?? [];
  assert.ok(answer, 'The panel shows the receipt apart from the card');
  assert.ok(answer.includes(`<p>${SAID.recorded}</p>`), 'The displayed receipt carries the demonstration wording');
  chat.onlyShowed({ answer: SAID.recorded, notices: [SAID.recorded], cards: ['pending', 'sending', 'approved'] });
  assert.equal((await visitor.requests()).requests[0].message, SAID.recorded);
});

caseTest('S9-14', 3, async (app) => {
  // Four requests, each with its own reference as the page sends them, all approved before any is committed.
  const visitor = await app.visitor();
  const approved = [];
  for (const time of ['17:00', '17:30', '18:00', '18:30']) {
    const details = { ...DETAILS, time };
    const proposal = ok(await visitor.propose(details, randomUUID()));
    assert.deepEqual(await visitor.decide(proposal), { status: 'approved' });
    approved.push({ details, id: proposal.id });
  }
  for (const [index, { details, id }] of approved.entries()) {
    if (index < 3) {
      assert.equal((await visitor.tool(details, id)).isError, false);
    } else {
      await toolRefuses(visitor.tool(details, id), 'limit_reached');
    }
  }
  assert.equal((await visitor.requests()).count, 3);
});
