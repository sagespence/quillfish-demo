// The demo script's one rule, that it reads a whole message or nothing of it, and the rules that follow from it.
// Most of these ask the script itself, with no server, so that hundreds of chats take a moment. A tool call for a
// reservation is what would put a card on the page.
import assert from 'node:assert/strict';
import type { ChatMessage } from '@tensorpass/aiconnect';
import { LOOKUP_TOOL, RESERVATION_TOOL } from '../shared/reservations.ts';
import type { Details } from '../shared/reservations.ts';
import { scriptedSession } from '../src/model/scripted.ts';
import { caseTest } from './cases.ts';
import { chatWith, NOW, SAID } from './fixture.ts';

// What a message that is not a plain request is answered with, on the suite's clock.
const PLAIN = 'This demo script only reads plain requests. Please send the day, time and number of people together, ' +
  'like: Wednesday January 13, 7 PM, 4 people.';
const MONTH = 'Which month?';

type Reply = { say: string; card?: Details; replies: readonly string[] };
const STOPPED = '{"code":"stopped","message":"The reservation request was stopped."}';

// Input: the visitor's messages in order, the time, and what each card comes back with. Output: for each message, the
// words said back, the card it would bring and the short replies offered.
async function talk(messages: readonly string[], now = NOW, result = STOPPED): Promise<Reply[]> {
  const session = scriptedSession(0, () => now);
  const tools = [RESERVATION_TOOL, LOOKUP_TOOL].map((name) => ({ name, description: name, inputSchema: {} }));
  const history: ChatMessage[] = [];
  const replies: Reply[] = [];
  for (const words of messages) {
    history.push({ role: 'user', content: words });
    const { message } = await session.chat({ messages: history, tools } as Parameters<typeof session.chat>[0]);
    history.push(message);
    const call = message.role === 'assistant' ? message.toolCalls?.[0] : undefined;
    if (call) {
      // Every card is stopped, as the page would report it, unless the test says otherwise.
      history.push({ role: 'tool', name: call.name, toolCallId: call.id, content: result });
    }
    // With a card, what is said is what comes back about it, as the script words it.
    const after = call && result !== STOPPED ?
      (await session.chat({ messages: history, tools } as Parameters<typeof session.chat>[0])).message : undefined;
    if (after) {
      history.push(after);
    }
    const say = String((after ?? message).content);
    replies.push({ say, replies: session.replies?.(say) ?? [],
      ...(call?.name === RESERVATION_TOOL && { card: call.arguments as unknown as Details }) });
  }
  return replies;
}

const shown = (card?: Details) => card ? `${card.date} ${card.time} x${card.partySize}` : 'no card';
const on = (date: string, time: string, partySize: number): Details => ({ date, time, partySize });

// Twenty plain requests, written down before the script was rebuilt. " / " stands between messages.
const twenty: [string, Details][] = [
  ['Table for 2 tomorrow at 7pm', on('2027-01-13', '19:00', 2)],
  ["I'd like a table for 4 on Friday at 7:30 pm, please", on('2027-01-15', '19:30', 4)],
  ['Can I book a table for 3 on February 5 at 6pm?', on('2027-02-05', '18:00', 3)],
  ['Hi, party of 6 on Saturday at 8pm', on('2027-01-16', '20:00', 6)],
  ['Could we get a table for two tomorrow at 19:00?', on('2027-01-13', '19:00', 2)],
  ['Dinner for 4 on January 22 at 7pm', on('2027-01-22', '19:00', 4)],
  ['I want to reserve a table for 2 people on Sunday at 6pm', on('2027-01-17', '18:00', 2)],
  ['Do you have a table for 2 on Friday at 8pm?', on('2027-01-15', '20:00', 2)],
  ['Saturday January 23, 7 PM, 4 people', on('2027-01-23', '19:00', 4)],
  ['A table for five on Thursday at 7', on('2027-01-14', '19:00', 5)],
  ["Hello, I'd like to book dinner for 2 on March 6 at 7:30pm, thanks", on('2027-03-06', '19:30', 2)],
  ['4 people Friday 7pm', on('2027-01-15', '19:00', 4)],
  ['Just me, tomorrow at 7pm', on('2027-01-13', '19:00', 1)],
  ['Can we get a table on Friday at 7pm for 4 guests?', on('2027-01-15', '19:00', 4)],
  ["I'd like a table / Friday / 7pm / 2", on('2027-01-15', '19:00', 2)],
  ["I'd like a table / the 9th / February / 7pm / 4 people", on('2027-02-09', '19:00', 4)],
  ['Table for 2 at 7pm / tomorrow', on('2027-01-13', '19:00', 2)],
  ['Book a table for 4 on Friday / 7:30pm', on('2027-01-15', '19:30', 4)],
  ['Table for 4 on Friday at 7pm / 5 people', on('2027-01-15', '19:00', 5)],
  ["I'd like a table for 2 / January 22 / at 8", on('2027-01-22', '20:00', 2)],
];

caseTest('U-15', 0, async (app) => {
  // Through the page's conversation and the server, each reaches its card.
  let visitor = await app.visitor();
  for (const [index, [line, details]] of twenty.entries()) {
    if (index === 10) {
      visitor = await app.visitor();
    }
    const chat = chatWith(visitor);
    const messages = line.split(' / ');
    for (const [turn, words] of messages.entries()) {
      const work = chat.ask(words);
      await chat.until(({ turns, busy }) => !busy || turns.at(-1)?.cards.at(-1)?.status === 'pending');
      const card = chat.last().cards.at(-1)?.proposal.details;
      if (turn === messages.length - 1) {
        assert.deepEqual(card, details, `${line}: ${chat.last().answer}`);
      }
      if (card) {
        await chat.chat.stop();
      }
      await work;
    }
  }

  // An unknown word in any place of any message: that message brings no card, and nothing later brings one that
  // the later messages would not bring by themselves. In one request they do bring one by themselves: after its
  // first message the day, time and count are all still to come.
  const wrong: string[] = [];
  const later = new Set<string>();
  let chats = 0;
  for (const [line] of twenty) {
    const messages = line.split(' / ');
    for (const [turn, message] of messages.entries()) {
      const words = message.split(' ');
      const alone = (await talk(messages.slice(turn + 1))).map(({ card }) => shown(card));
      for (let place = 0; place <= words.length; place += 1) {
        for (const unknown of ['maybe', 'Kwanzaa', 'sister', 'not', 'or']) {
          const changed = words.toSpliced(place, 0, unknown).join(' ');
          const got = (await talk(messages.toSpliced(turn, 1, changed))).slice(turn).map(({ card }) => shown(card));
          chats += 1;
          if (got.slice(1).some((card) => card !== 'no card')) {
            later.add(`${line} | ${turn}`);
          }
          if (got.some((card, after) => card !== 'no card' && (after === 0 || card !== alone[after - 1]))) {
            wrong.push(`${line}: "${changed}" gave ${got.join(', ')}`);
          }
        }
      }
    }
  }
  assert.ok(chats > 800, `${chats} chats`);
  assert.deepEqual(wrong, []);
  assert.deepEqual([...later], ["I'd like a table / the 9th / February / 7pm / 4 people | 0"]);
});

// Chats in which a day the script does not know comes before a bare day number. An outside check of an earlier
// version found such chats ending on a card in the wrong month.
const firsts = [
  'table for 2 Mardi Gras 7pm', 'Can we book for Cinco de Mayo? 4 people, 7pm',
  "Table for 2 at 7pm, it's for Rosh Hashanah", 'table for 4 at 6pm, Kwanzaa',
  'Looking for a table for 2 at 7 the night of the Super Bowl', 'A table for 2 at 8pm the evening of prom',
  'Table for 2 at 7pm this Mardi Gras', 'table for 4 at 7 in time for Purim', 'Table for 2, 7pm, Cinco de Mayo',
  "table for two at seven, St Paddy's", 'Table for 2 at 7pm on the solstice',
  'Table for 2 at 7pm on the night of the Oscars', 'Table for 2 at 7pm next Mardi Gras',
  'Could you do a table for 2 at 7pm Mardi Gras night?', "Table for 2 at 7pm, we're celebrating Holi",
  'A table for 2 at 7 to celebrate Nowruz', 'Table for 2 at 7pm when the cherry blossoms are out',
  'We want to come for Oktoberfest, table for 4 at 7pm', 'table for 2 at 7pm, Yom Kippur',
  'Is there a table for 2 at 7pm at Carnival?', 'Table for 2 at 7pm, date to be confirmed, probably Mardi Gras',
  'I need a table for 4 at 6pm, graduation', 'Table for 2 at 7pm before Lent starts',
  'table for 2 at 7pm after the Marathon', 'Table for 2 at 7pm Tet',
];
const replies = [
  'Mardi Gras', 'on Cinco de Mayo', 'Yom Kippur', 'my birthday', 'our anniversary', 'Kwanzaa', 'Rosh Hashanah',
  'the day of the marathon', 'prom night', 'Purim', 'Oktoberfest', 'for Mardi Gras', 'Mardi Gras please',
  "it's for Cinco de Mayo", 'Super Bowl Sunday', "St. Patrick's Day", 'the long weekend', 'Fat Tuesday',
  'Mardi Gras, 2 people', 'Carnival', 'graduation', 'in the spring', 'next Mardi Gras',
  'sometime around Mardi Gras', 'Lent',
];
const together = [
  'Cinco de Mayo, the 5th', 'the 5th, Cinco de Mayo', 'Yom Kippur the 11th', 'the 9th (Mardi Gras)',
  'Mardi Gras - the 9th', 'the 5th, for Cinco de Mayo', 'on the 5th, it is Cinco de Mayo', 'Kwanzaa, the 26th',
  'the 21st, graduation', 'Purim the 23rd',
];

caseTest('U-16', 0, async () => {
  const chats = [
    ...firsts.map((first) => [first, 'the 9th']),
    ...replies.map((reply) => ['Table for 2 at 7pm', reply, 'the 9th']),
    ...replies.slice(0, 8).map((reply) => ["I'd like a table", reply, 'the 9th']),
    ...together.map((reply) => ['Table for 2 at 7pm', reply, /the \d+\w+/.exec(reply)![0]]),
  ];
  assert.equal(chats.length, 68);
  for (const messages of chats) {
    const got = await talk([...messages, '7pm', '2', '2']);
    assert.deepEqual(got.filter(({ card }) => card), [], messages.join(' / '));
  }
});

caseTest('U-17', 1, async (app) => {
  // Each chat, and what its last message brings: a card, or these words.
  const dayQuestion = 'What day would you like? We are closed on Mondays.';
  const byName = (day: string) => `What month and day do you mean by ${day}?`;
  const noDate = 'I couldn\'t find that date on the calendar. What month and day would you like?';
  const held = 'A table for 2 at 7 PM. What day would you like?';
  for (const [messages, expected] of [
    // A day number is never given a month, whatever was said before. A month or a full date answers.
    [['Table for 2 at 7pm', 'the 22nd'], MONTH],
    [['Table for 2 on January 22 at 7pm', 'the 23rd'], MONTH],
    [["I'd like a table", '22'], MONTH],
    [['Table for 2 at 7pm', 'the 22nd', 'January'], on('2027-01-22', '19:00', 2)],
    [['Table for 2 at 7pm', 'the 23rd', 'in February'], on('2027-02-23', '19:00', 2)],
    [['Table for 2 at 7pm', 'the 22nd', 'Feb 5'], on('2027-02-05', '19:00', 2)],
    [['Table for 2 at 7pm', 'February'], PLAIN],
    // A date the calendar does not have is said to be wrong.
    [['Table for 2 at 7pm on February 30'], noDate],
    [['Table for 2 at 7pm', 'the 30th', 'February'], noDate],
    [['Table for 2 at 7pm', 'the 30th', 'February', 'March 2'], on('2027-03-02', '19:00', 2)],
    // A day number no month has is said to be wrong at once. Alone, a number out of 1 to 31 is no answer to the day.
    [['Table for 2 at 7pm', 'the 0th'], noDate],
    [['Table for 2 at 7pm', 'the 32nd'], noDate],
    [['Table for 2 at 7pm on the 99th'], noDate],
    [['Table for 2 at 7pm', 'the 32nd', 'the 31st', 'March'], on('2027-03-31', '19:00', 2)],
    [['Table for 2 at 7pm', '31'], MONTH],
    [['Table for 2 at 7pm', '1'], MONTH],
    [['Table for 2 at 7pm', '32'], PLAIN],
    [['Table for 2 at 7pm', '0'], PLAIN],
    // A weekday alone is the coming one only as the first word about a day.
    [['Table for 2 on Friday at 7pm'], on('2027-01-15', '19:00', 2)],
    [['Table for 2 on Tuesday at 7pm'], byName('Tuesday')],
    [['Mardi Gras', 'Table for 2 on Friday at 7pm'], byName('Friday')],
    [['Table for 2 on Monday at 7pm', 'Wednesday'], byName('Wednesday')],
    [['Table for 2 on January 22 at 7pm', 'Friday'], byName('Friday')],
    [['are you open Saturday?', 'Table for 2 on Friday at 7pm'], byName('Friday')],
    [['Table for 2 on Friday, January 16 at 7pm'],
      'Sat, Jan 16, 2027 is not a Friday. What month and day would you like?'],
    // What was held goes with a message that is not read, and with a question that holds more than the question.
    [['Table for 4 at 7pm', 'actually five if my sister comes', 'tomorrow'],
      'A table tomorrow. What time? We can take that day\'s requests from 5 PM to 8:30 PM.'],
    [['Table for 2 at 7pm', 'how much are the mussels?', 'tomorrow'], on('2027-01-13', '19:00', 2)],
    [['Table for 2 at 7pm', 'do you have vegan dishes for 5 people', 'tomorrow'],
      'A table tomorrow. What time? We can take that day\'s requests from 5 PM to 8:30 PM.'],
    [['Table for 2 at 7pm', 'my sister likes fish, what is on the menu?', 'tomorrow'],
      'A table tomorrow. What time? We can take that day\'s requests from 5 PM to 8:30 PM.'],
    // "Tonight" is never booked before dinner.
    [['Table for 2 tonight at 1'],
      'A table for 2 today. What time? We can take today\'s requests from 5 PM to 8:30 PM.'],
    // One thing is asked for at a time, and a bare number answers only that.
    [["I'd like a table"], `Happy to. ${dayQuestion}`],
    [['2'], PLAIN],
    [['Table for 2', 'tomorrow', '7'], on('2027-01-13', '19:00', 2)],
    [['Table tomorrow', '7pm', 'two'], on('2027-01-13', '19:00', 2)],
    [['Table for 2 at 7pm'], held],
    // Signs that are not on the list leave a message unread, also when stuck to the end of a form.
    [['Table for 2 tomorrow at 7pm+'], PLAIN],
    [['Table for 2 tomorrow at 7pm~'], PLAIN],
    [['Table for 2 tomorrow;at 7pm'], PLAIN],
    [['Table for 2 on 1/8 at 7pm'], PLAIN],
    [['Table for 2 tomorrow at 7.30'], PLAIN],
    [['Table for 2 tomorrow at 7 pm, 6-8 people'], PLAIN],
    [['Table for 2 tomorrow and Friday at 7pm'], PLAIN],
    // After a card, a new day, time or count replaces the one held. Asking for a table again asks for the time.
    [['Table for 4 on Friday at 7pm', '5 people'], on('2027-01-15', '19:00', 5)],
    [['Table for 4 on Friday at 7pm', '8 PM'], on('2027-01-15', '20:00', 4)],
    [['Table for 4 on Friday at 7pm', 'tomorrow'], on('2027-01-13', '19:00', 4)],
    [['Table for 4 on Friday at 7pm', 'a table for 2 tomorrow'],
      'A table for 2 tomorrow. What time? We can take that day\'s requests from 5 PM to 8:30 PM.'],
    // "2 please" does not answer how many.
    [['Table tomorrow', '7pm', '2 please'], PLAIN],
    // No party of none is sent to the server.
    [['Table for 0 tomorrow at 7pm'], 'This demo takes requests for 1 to 6 people. How many should I put down?'],
    // An hour no table is taken at is said to be one, before any day is named.
    [['Table for 2 at 7am'], 'We don\'t take tables at 7 AM. The earliest is 12 PM, on weekends, and the latest is ' +
      '9:30 PM. What day would you like?'],
    // And that hour is not kept, so the day alone does not bring it back.
    [['Table for 2 at 7am', 'tomorrow'],
      'A table for 2 tomorrow. What time? We can take that day\'s requests from 5 PM to 8:30 PM.'],
    // With a table under way, a question about something else is answered before the one sentence. It is known by one
    // of the script's words for other things, or by its question mark.
    [['Table for 2 at 7pm', 'where do I park?'], `${SAID.unknown}\n\n${PLAIN}`],
    [['Table for 2 at 7pm', 'how big is the room?'],
      `A small dining room by the water, with tables for one to six.\n\n${PLAIN}`],
    [['Table for 2 at 7pm', 'parking'], `${SAID.unknown}\n\n${PLAIN}`],
  ] as [string[], Details | string][]) {
    const { say, card } = (await talk(messages)).at(-1)!;
    if (typeof expected === 'string') {
      assert.deepEqual([shown(card), say], ['no card', expected], messages.join(' / '));
    } else {
      assert.deepEqual(card, expected, `${messages.join(' / ')}: ${say}`);
    }
  }

  // A month alone answers "Which month?" and nothing else: not a card, however it ended, not a closed day, and not a
  // date that does not exist. Then the message is not read, and what was held is dropped with it.
  const taken = JSON.stringify({ code: 'time_unavailable', message: 'There is no table left at that time.' });
  const declined = JSON.stringify({ code: 'declined', message: 'You declined the reservation request.' });
  const expiredCard = JSON.stringify({ code: 'approval_expired', message: 'The approval window has expired.' });
  for (const result of [STOPPED, declined, expiredCard, taken]) {
    for (const [asked, card] of [
      [['Table for 2 at 7pm', 'the 9th', 'February'], on('2027-02-09', '19:00', 2)],
      [['Table for 2 on February 9 at 7pm'], on('2027-02-09', '19:00', 2)],
    ] as const) {
      for (const month of ['March', 'in March', 'February']) {
        const got = await talk([...asked, month, '8pm'], NOW, result);
        assert.deepEqual(got.at(-3)!.card, card);
        assert.deepEqual(got.slice(-2).map(({ card: next, say }) => [shown(next), say]),
          [['no card', PLAIN], ['no card', 'A table at 8 PM. What day would you like?']], `${result} ${month}`);
      }
    }
  }
  // A card the server let expire keeps its time, as one that was turned down does.
  for (const result of [STOPPED, declined, expiredCard]) {
    assert.deepEqual((await talk(['Table for 2 on February 9 at 7pm', '5 people'], NOW, result)).at(-1)!.card,
      on('2027-02-09', '19:00', 5), result);
  }
  const shutDay = 'We\'re closed on Mondays. Open near then: Sun, Feb 21 and Tue, Feb 23. What month and day would you like?';
  for (const [number, month, says, other] of [['the 22nd', 'February', shutDay, 'March'],
    ['the 30th', 'February', noDate, 'March'], ['the 31st', 'April', noDate, 'in May']]) {
    const got = await talk(['Table for 2 at 7pm', number, month, other, '8pm']);
    assert.deepEqual(got.slice(2).map(({ card, say }) => [shown(card), say]),
      [['no card', says], ['no card', PLAIN], ['no card', 'A table at 8 PM. What day would you like?']], month);
  }
  // The question can be asked again in its short form, and a month answers that.
  for (const aside of ['hello', 'thanks', 'any nuts?']) {
    assert.deepEqual((await talk(['Table for 2 at 7pm', 'the 9th', aside, 'February'])).at(-1)!.card,
      on('2027-02-09', '19:00', 2), aside);
  }

  // Every line the script asks with, whole, and what a bare 2 is taken for after it: one kind of thing each time.
  const evening = Date.parse('2027-01-12T23:00:00Z');
  const late = Date.parse('2027-01-13T01:15:00Z');
  const over = Date.parse('2027-01-13T03:00:00Z');
  const twoPm = (when: string, hours: string) =>
    `We aren't serving at 2 PM ${when}. Tables run ${hours}. What time would suit you?`;
  for (const [messages, line, two, now] of [
    [["I'd like a table"], `Happy to. ${dayQuestion}`, MONTH],
    [['Table for 2'], 'A table for 2. What day would you like?', MONTH],
    [['Table for 2 at 7am'], 'We don\'t take tables at 7 AM. The earliest is 12 PM, on weekends, and the latest is ' +
      '9:30 PM. What day would you like?', MONTH],
    [['Table for 2 on January 6, 2026'], 'Tue, Jan 6, 2026 has passed. Which day would you like?', MONTH],
    [['Table for 2 on Monday'],
      'We\'re closed on Mondays. Open near then: Sun, Jan 17 and Tue, Jan 19. What month and day would you like?', MONTH],
    [['Table for 2 today'], 'Today\'s last table time has passed. What month and day would you like?', MONTH, over],
    [['Table for 2 on February 30'], noDate, MONTH],
    [['Table for 2 on Friday, January 16'], 'Sat, Jan 16, 2027 is not a Friday. What month and day would you like?', MONTH],
    [['Table for 2 on Tuesday'], byName('Tuesday'), MONTH],
    [['Table for 2', 'hello'], 'Hello. I can show the menu or opening hours, or request a demonstration table.\n\n' +
      'For your table: what day would you like?', MONTH],
    [['Table for 2 tomorrow'],
      'A table for 2 tomorrow. What time? We can take that day\'s requests from 5 PM to 8:30 PM.',
      twoPm('tomorrow', 'from 5 PM to 8:30 PM')],
    [['Table for 2 tomorrow at 7am'], 'We aren\'t serving at 7 AM tomorrow. Tables run from 5 PM to 8:30 PM. ' +
      'What time would suit you?', twoPm('tomorrow', 'from 5 PM to 8:30 PM')],
    [['Table for 2 tomorrow at 7:10pm'], 'Tables start on the hour or half hour. 7 PM or 7:30 PM?',
      twoPm('tomorrow', 'from 5 PM to 8:30 PM')],
    [['Table for 2 today at 8:10pm'], 'Tables start on the hour or half hour. The only time left today is 8:30 PM. ' +
      'What time would you like?', twoPm('today', 'from 5 PM to 8:30 PM'), late],
    [['Table for 2 today at 5pm'], '5 PM has already passed today. What later time would you like?',
      twoPm('today', 'from 5 PM to 8:30 PM'), evening],
    [['Table for 2 tomorrow', 'thanks'], 'You\'re welcome.\n\nFor your table: what time would you like?',
      twoPm('tomorrow', 'from 5 PM to 8:30 PM')],
    [['Table tomorrow at 7pm'], 'Tomorrow at 7 PM. How many people?', on('2027-01-13', '19:00', 2)],
    [['Table for 9 tomorrow at 7pm'], 'This demo takes requests for 1 to 6 people. How many should I put down?',
      on('2027-01-13', '19:00', 2)],
    [['Table tomorrow at 7pm', 'thanks'], 'You\'re welcome.\n\nFor your table: how many people?',
      on('2027-01-13', '19:00', 2)],
    [['Table for 2 on the 9th'], MONTH, PLAIN],
    [['Table for 2 on the 9th', 'thanks'], 'You\'re welcome.\n\nFor your table: which month?', PLAIN],
  ] as [string[], string, Details | string, number?][]) {
    const got = (await talk([...messages, '2'], now)).slice(-2);
    assert.deepEqual([shown(got[0].card), got[0].say], ['no card', line], messages.join(' / '));
    assert.deepEqual(got[1].card ?? got[1].say, two, `${messages.join(' / ')} / 2`);
  }

  // "No" or "not" in a sentence about a table does not make it a question about the menu, so what was held is dropped.
  for (const said of ['no, 4 people', 'not tomorrow', 'no, the 14th', 'no, 7pm please', 'not at 7pm', 'no table for me',
    'not Friday, Saturday', 'no, we need a table for 5', 'not a table for 2, a table for 3', 'no, make it 8pm',
    'not 2, 3 people', 'no rush, 7pm is fine', 'no', 'not yet']) {
    const got = await talk(['Table for 2 tomorrow', said, '7pm']);
    assert.deepEqual(got.slice(1).map(({ card, say }) => [shown(card), say]),
      [['no card', PLAIN], ['no card', 'A table at 7 PM. What day would you like?']], said);
  }
  // Nor does it keep the table when the sentence holds a menu word as well.
  for (const said of ['no, can we eat early?', 'not 2, 4 people, no fish', 'no meat eaters, 4 people', 'not tomorrow, and no meat']) {
    const { card, say } = (await talk(['Table for 2 tomorrow', said, '7pm'])).at(-1)!;
    assert.deepEqual([shown(card), say], ['no card', 'A table at 7 PM. What day would you like?'], said);
  }

  // The line that stands for a message nobody read. Wherever it comes, the script takes it as a message it cannot read:
  // it brings no card and no lookup, and what follows it goes as if nothing had been said before.
  const receipt = JSON.stringify({ id: 'r1', proposalId: 'p1', details: on('2027-01-15', '19:00', 4), message: 'Yes.' });
  const line = '(The visitor sent a message here that was not read. It may have changed what they want, so ask again ' +
    'before requesting anything.)';
  for (const [before, result] of [
    [[]], [['hello']], [["I'd like a table"]], [['Table for 2']], [['Table for 2 at 7pm']], [['Table for 2 at 7am']],
    [['Table for 2 tomorrow']], [['Table tomorrow', '7pm']], [['Table for 2 tomorrow', '7:10 pm']],
    [['Table for 2 at 7pm', 'the 9th']], [['Table for 2 at 7pm', 'February 30']], [['Table for 9 tomorrow at 7pm']],
    [['Table for 2 on Monday at 7pm']], [['Table for 2 at 7pm', 'What is on the menu?']],
    [['Table for 2 at 7pm', 'any nuts?']], [['Table for 2 at 7pm', 'never mind']], [['Table for 2 at 7pm', line]],
    [['Table for 4 on Friday at 7pm']], [['Table for 4 on Friday at 7pm'], receipt],
  ] as [string[], string?][]) {
    for (const after of [['7pm'], ['5 people'], ['tomorrow'], ['Friday'], ['7'], ['2'], ['February'],
      ['7pm', 'tomorrow', '2']]) {
      const label = [...before, 'the line', ...after].join(' / ');
      const got = (await talk([...before, line, ...after], NOW, result)).slice(before.length);
      assert.equal(shown(got[0].card), 'no card', label);
      assert.ok(!['', 'Yes.'].includes(got[0].say), `${label}: a tool was called`);
      // The words the script would answer the line with are never shown, so only what comes after it is compared.
      assert.deepEqual(got.slice(1), (await talk(['a week on Friday', ...after], NOW, result)).slice(1), label);
    }
  }

  // The example in the sentence, sent back as it is written, reaches its card, on any day of a fortnight and late
  // at night.
  for (let day = 0; day < 14; day += 1) {
    for (const hours of [0, 20]) {
      const now = NOW + (day * 24 + hours) * 60 * 60_000;
      const example = /like: (.*)\.$/.exec((await talk(['a week on Friday'], now)).at(-1)!.say)![1];
      const card = (await talk([example], now))[0].card;
      assert.deepEqual([card?.time, card?.partySize], ['19:00', 4], `${day} ${hours} ${example}`);
    }
  }

  // On a Saturday, when the tables start at noon, "tonight" still brings no card for an early hour.
  const saturday = NOW + 4 * 24 * 60 * 60_000;
  for (const messages of [['Table for 2 tonight at 12'], ['Table for 2 tonight at 1'], ['Table for 2 tonight at noon'],
    ['Table for 2 at 12', 'tonight']]) {
    assert.equal(shown((await talk(messages, saturday)).at(-1)!.card), 'no card', messages.join(' / '));
  }
  assert.deepEqual((await talk(['Table for 2 tonight at 7'], saturday))[0].card, on('2027-01-16', '19:00', 2));

  // What the server says about a request, and what is kept after it. It answers for Friday, January 15.
  const full = (...alternatives: { date: string; time: string }[]) => JSON.stringify({ code: 'time_unavailable',
    message: 'There is no table left at that time.', ...(alternatives.length && { alternatives }) });
  const afterRefusal = async (messages: string[], result: string) => {
    const got = await talk(messages, NOW, result);
    return { offered: got[0].replies, say: got.at(-1)!.say, card: got.at(-1)!.card };
  };
  const friday = 'Table for 4 on Friday at 7pm';
  // A time the server refused is not asked for again.
  const again = await afterRefusal([friday, '5 people'], full());
  assert.deepEqual([shown(again.card), again.say], ['no card',
    'A table for 5 on Fri, Jan 15. What time? We can take that day\'s requests from 5 PM to 9:30 PM.']);
  // Other times on the same day keep the day, so a time alone takes one.
  const sameDay = await afterRefusal([friday, '6 PM'], full({ date: '2027-01-15', time: '18:00' }));
  assert.deepEqual(sameDay.offered, ['6 PM']);
  assert.deepEqual(sameDay.card, on('2027-01-15', '18:00', 4));
  // Other times only on another day drop the day, so a time alone brings no card for a day the visitor did not name.
  const later = full({ date: '2027-01-16', time: '17:00' });
  const bare = await afterRefusal([friday, '7pm'], later);
  assert.deepEqual(bare.offered, ['Sat, Jan 16 at 5 PM']);
  assert.deepEqual([shown(bare.card), bare.say], ['no card', 'A table for 4 at 7 PM. What day would you like?']);
  assert.deepEqual((await afterRefusal([friday, 'Sat, Jan 16 at 5 PM'], later)).card, on('2027-01-16', '17:00', 4));
  // An offered day of another year says the year, and sent back as written it is that day.
  const next = full({ date: '2028-02-06', time: '12:00' });
  const chip = 'Sun, Feb 6, 2028 at 12 PM';
  const year = await afterRefusal(['Table for 2 on February 5, 2028 at 7pm', chip], next);
  assert.deepEqual(year.offered, [chip]);
  assert.deepEqual(year.card, on('2028-02-06', '12:00', 2));

  // A recorded request does not bring back the first reading of a weekday.
  const chat = chatWith(await app.visitor());
  const work = chat.ask('Table for 2 on Friday at 7pm');
  await chat.chat.decide((await chat.card()).id, 'approve');
  await work;
  assert.equal(chat.last().answer, SAID.recorded);
  // Nothing of it is kept: a time alone asks for the day.
  const alone = chat.ask('8pm');
  await chat.until(({ turns, busy }) => !busy || turns.at(-1)?.cards.at(-1)?.status === 'pending');
  assert.deepEqual([chat.last().cards, chat.last().answer], [[], 'A table at 8 PM. What day would you like?']);
  await alone;
  await chat.ask('Table for 2 on Friday at 7pm');
  assert.deepEqual([chat.last().cards, chat.last().answer], [[], byName('Friday')]);
});
