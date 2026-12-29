// A model that sends wrong details is told which one is wrong, and can correct its call in the same turn.
import assert from 'node:assert/strict';
import type { ChatRequest, ProviderSession } from '@tensorpass/aiconnect';
import { comingDays } from '../shared/restaurantTime.ts';
import { RESERVATION_TOOL } from '../shared/reservations.ts';
import { chatWith, deferred, DETAILS, refused, toolRefuses } from './fixture.ts';
import { caseTest } from './cases.ts';

const SATURDAY = { date: '2027-01-16', time: '18:00', partySize: 2 };
const TIME_UNREAD = 'The time could not be read. It has to be a 24-hour time written as HH:MM, so 6 PM is 18:00.';

// Input: the tables a model asks for, one a call, then its last words, and what they wait for. Output: a session that
// plays it.
function asksFor(calls: object[], last: string, ready?: Promise<void>): ProviderSession {
  let step = 0;
  return {
    providerId: 'stand-in', model: 'stand-in',
    async chat({ onText }: ChatRequest) {
      const given = calls[step];
      step += 1;
      if (given) {
        return {
          message: { role: 'assistant', content: '',
            toolCalls: [{ id: `call-${step}`, name: RESERVATION_TOOL, arguments: { ...given } }] },
          finishReason: 'toolCalls', model: 'stand-in',
        };
      }
      await ready;
      onText?.(last);
      return { message: { role: 'assistant', content: last }, finishReason: 'stop', model: 'stand-in' };
    },
  };
}

caseTest('U-20', 1, async (app) => {
  const visitor = await app.visitor();
  // Each wrong detail, by the page's route and by the tool, with the words written out here.
  const start = 'Tables start every half hour from 12 PM to 9:30 PM.';
  for (const [wrong, message, correctable] of [
    [{ date: '2027-01-09' }, 'Sat, Jan 9, 2027 at 6 PM has already passed.', true],
    [{ date: '2026-01-16' }, 'Fri, Jan 16, 2026 at 6 PM has already passed.', true],
    [{ date: '2027-01-18' }, 'Quillfish is closed on Mon, Jan 18, 2027.', undefined],
    [{ date: 'Saturday' }, 'The date could not be read. It has to be a real date written as YYYY-MM-DD.', true],
    [{ time: '06:00' }, `6 AM is not a start time on Sat, Jan 16, 2027. ${start}`, true],
    [{ time: '22:00' }, `10 PM is not a start time on Sat, Jan 16, 2027. ${start}`, undefined],
    [{ time: '18:15' }, `6:15 PM is not a start time on Sat, Jan 16, 2027. ${start}`, undefined],
    [{ time: '6:00 PM' }, TIME_UNREAD, true],
    [{ partySize: '2' }, 'The party size has to be a whole number from 1 to 6.', true],
    [{ partySize: 2.5 }, 'The party size has to be a whole number from 1 to 6.', true],
    [{ partySize: 0 }, 'The party size has to be a whole number from 1 to 6.', undefined],
    [{ partySize: 8 }, 'The party size has to be a whole number from 1 to 6.', undefined],
    [{ time: '6pm', partySize: 7 }, `${TIME_UNREAD} The party size has to be a whole number from 1 to 6.`, undefined],
    [{ name: 'Sample' }, 'A request takes a date, a time and a party size, and nothing else.', true],
  ] as const) {
    const expected = { code: 'invalid_details', message, ...(correctable && { correctable }) };
    assert.deepEqual(await visitor.propose({ ...SATURDAY, ...wrong }), expected);
  }
  const unread = await toolRefuses(visitor.tool({ ...SATURDAY, time: '6:00 PM' }), 'invalid_details');
  assert.equal(unread.message, TIME_UNREAD);
  refused(await visitor.propose('Saturday'), 'invalid_details');
  // At commit, with another table approved.
  const approved = await visitor.approved();
  for (const [wrong, message] of [
    [{ time: '6:00 PM' }, TIME_UNREAD],
    [{ time: '22:00' }, `10 PM is not a start time on Sat, Jan 16, 2027. ${start}`],
  ] as const) {
    assert.equal((await toolRefuses(visitor.tool({ ...SATURDAY, ...wrong }, approved.id), 'invalid_details')).message, message);
  }

  // The model reads the dates of the days to come, and corrects its call. The line about its slip goes with the card.
  const last = 'Your request was recorded.';
  const chat = chatWith(visitor, 0, visitor.fetch, undefined, asksFor([{ ...SATURDAY, time: '6:00 PM' }, SATURDAY], last));
  const work = chat.ask('Can I get a table for 2 on Saturday at 6pm?');
  const proposal = await chat.card();
  assert.deepEqual(proposal.details, SATURDAY);
  assert.deepEqual(chat.last().notices, []);
  assert.ok(chat.published.some(({ turns }) => turns.at(-1)?.notices.includes(TIME_UNREAD)));
  assert.ok(String(chat.modelRequests[1].messages.at(-1)?.content).includes('so 6 PM is 18:00'));
  await chat.chat.decide(proposal.id, 'approve');
  await work;
  assert.equal(chat.last().cards.length, 1);
  assert.equal(chat.last().notices.length, 1);

  // A closed day is the visitor's own answer, so its line stays beside the card for another day.
  const two = chatWith(visitor, 0, visitor.fetch, undefined, asksFor([{ ...SATURDAY, date: '2027-01-18' }, DETAILS], 'Done.'));
  const both = two.ask('A table for 2 on Monday at 6pm, and one today at 6pm');
  await two.card();
  const twoShown = two.last().notices;
  await two.chat.stop();
  await both;
  assert.deepEqual(twoShown, ['Quillfish is closed on Mon, Jan 18, 2027.']);

  // A slip about one table is not corrected by a card for another.
  const other = chatWith(visitor, 0, visitor.fetch, undefined, asksFor([{ ...SATURDAY, time: '6:00 PM' }, DETAILS], 'Done.'));
  const others = other.ask('A table for 2 on Saturday at 6pm, and one today at 6pm');
  await other.card();
  const otherShown = other.last().notices;
  await other.chat.stop();
  await others;
  assert.deepEqual(otherShown, [TIME_UNREAD]);

  // Nor by Stop, which draws an earlier card again.
  const hold = deferred();
  const late = chatWith(visitor, 0, visitor.fetch, undefined,
    asksFor([DETAILS, { ...DETAILS, time: '6:00 PM' }], 'Done.', hold.promise));
  const stopping = late.ask('A table for 2 today at 6pm');
  await late.chat.decide((await late.card()).id, 'decline');
  await late.until(({ turns }) => Boolean(turns.at(-1)?.notices.includes(TIME_UNREAD)));
  await late.chat.stop();
  hold.resolve();
  await stopping;
  assert.ok(late.last().notices.includes(TIME_UNREAD));

  // The visitor's own party stays too, when it is more than the demo can take.
  const large = chatWith(visitor, 0, visitor.fetch, undefined, asksFor([{ ...SATURDAY, partySize: 8 }, DETAILS], 'Done.'));
  const pair = large.ask('A table for 8 on Saturday at 6pm, and one for 2 today at 6pm');
  await large.card();
  const largeShown = large.last().notices;
  await large.chat.stop();
  await pair;
  assert.deepEqual(largeShown, ['The party size has to be a whole number from 1 to 6.']);

  const [{ messages: [instructions], tools }] = chat.modelRequests;
  const fields = JSON.stringify(tools);
  for (const field of ['The day of the table as YYYY-MM-DD.', 'The start time as 24-hour HH:MM. 6 PM is 18:00.',
    'How many people, as a whole number from 1 to 6.']) {
    assert.ok(fields.includes(field), field);
  }
  for (const line of ['or that you wrote in the wrong form, correct it and call the tool again before you answer.',
    'For a weekday, take its first date in this list, unless the visitor means today or a later week.']) {
    assert.ok(String(instructions.content).includes(line), line);
  }
  const today = /Today is [^(]+\((\d{4}-\d\d-\d\d)\)/.exec(String(instructions.content))?.[1];
  assert.ok(today);
  assert.ok(String(instructions.content).includes(comingDays(today, 14).join(', ')));
  const days = comingDays('2026-12-27', 14);
  assert.deepEqual([days.length, days[0], days[5], days[13]],
    [14, 'Monday 2026-12-28', 'Saturday 2027-01-02', 'Sunday 2027-01-10']);
});
