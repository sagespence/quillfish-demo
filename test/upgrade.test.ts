// How a first-time visitor talks to the chat: ordinary phrasing, short answers, next steps and the page's questions.
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { GuardStop } from '@tensorpass/aiconnect';
import type { ProviderSession } from '@tensorpass/aiconnect';
import { houseNotes } from '../server/data.ts';
import { LOOKUP_TOOL, RESERVATION_TOOL } from '../shared/reservations.ts';
import type { Details, RecordedRequest } from '../shared/reservations.ts';
import { dateLabel, timeLabel } from '../shared/restaurantTime.ts';
import { announcement, handOver, readyToSend } from '../src/chat/next.ts';
import type { SiteFetch } from '../src/chat/siteApi.ts';
import { resultText } from '../src/model/answers.ts';
import { scriptedSession } from '../src/model/scripted.ts';
import { caseTest } from './cases.ts';
import { chatWith, DETAILS, NOW, readByModel, SAID, tableQuestion, toolResult } from './fixture.ts';
import type { Visitor } from './fixture.ts';
import { renderPanel } from './panel.ts';
import { answered, ASK, attacks, distracting, plain, reported } from './sentences.ts';

// The fixed clock is 3 AM on Tuesday, January 12, 2027 in New York. Monday the 18th is closed.
function guest(visitor: Visitor, now = NOW, delayMs = 0, clock = () => now) {
  const model = scriptedSession(delayMs, clock);
  const chat = chatWith(visitor, delayMs, visitor.fetch, now, model);
  return {
    ...chat,
    card_: chat.card,
    model,
    replies: () => model.replies?.(chat.last().answer.trim()) ?? [],
    // Ask for something that should end on a card, check the card and leave it unrecorded.
    async card(question: string, details: Details) {
      const work = chat.ask(question);
      // A question that brings no card finishes on its own, so report its answer instead of waiting.
      await Promise.race([chat.until(({ turns }) => turns.at(-1)?.cards.at(-1)?.status === 'pending'), work]);
      assert.deepEqual(chat.last().cards.at(-1)?.proposal.details, details, `${question}: ${chat.last().answer}`);
      await chat.chat.stop();
      await work;
    },
    // Ask for something that should be answered in words, with no card.
    async says(question: string, answer: string) {
      const work = chat.ask(question);
      // A card would wait for a choice, so look for one as well as for the end of the answer.
      await Promise.race([chat.until(({ turns }) => turns.at(-1)?.cards.at(-1)?.status === 'pending'), work]);
      assert.equal(chat.last().question, question);
      assert.deepEqual(chat.last().cards, [], `${question}: a card was not expected`);
      await work;
      assert.equal(chat.last().answer, answer, question);
    },
  };
}

// What a message that is not a plain request is answered with, written out for the suite's clock.
const PLAIN_SAID = 'This demo script only reads plain requests. Please send the day, time and number of people ' +
  'together, like: Wednesday January 13, 7 PM, 4 people.';
const NO_BOOKING = 'Requests here are demonstrations, so there is no booking to cancel.';

const on = (day: number, time: string, partySize: number): Details =>
  ({ date: `2027-01-${day}`, time, partySize });

caseTest('U-1', 0, async (app) => {
  for (const [question, details] of [
    ['book a table for 4 tomorrow at 7pm', on(13, '19:00', 4)],
    // The sentences the page's booking form sends, and the same said the short way.
    ["I'd like a table for 4 on Wed, Jan 13, 2027 at 7 PM", on(13, '19:00', 4)],
    ["I'd like a table for 4 tomorrow at 7 PM", on(13, '19:00', 4)],
    ["I'd like a table for 1 today at 7:30 PM", on(12, '19:30', 1)],
    ["I'd like a table for 6 on Fri, Jan 15 at 7:30 PM", on(15, '19:30', 6)],
    ["I'd like a table for 2 on Sat, Jan 16 at 12 PM", on(16, '12:00', 2)],
    ['4 of us on Friday at 7pm', on(15, '19:00', 4)],
    ['dinner for two tonight at 8 p.m.', on(12, '20:00', 2)],
    ['Can we come Sunday at 1pm, just me?', PLAIN_SAID],
    ['reserve for 5 on January 20th at 18:30', PLAIN_SAID],
    ['me and my wife, the day after tomorrow at half past 6', PLAIN_SAID],
    ['a table for three on 1/22 around 6.30pm please', PLAIN_SAID],
    ['Saturday noon, 2 adults and 2 kids', PLAIN_SAID],
    ['book table 2 ppl 14th 6pm', PLAIN_SAID],
    ['7:30ish tomorrow for 2', PLAIN_SAID],
    ['table for 6 tmrw 530', PLAIN_SAID],
    ['table for 3 on 14/1 at 7pm', PLAIN_SAID],
  ] as const) {
    const chat = guest(await app.visitor());
    await (typeof details === 'string' ? chat.says(question, details) : chat.card(question, details));
  }
});

caseTest('U-2', 1, async (app) => {
  const visitor = await app.visitor();
  const chat = guest(visitor);
  await chat.says("I'd like a table", 'Happy to. What day would you like? We are closed on Mondays.');
  assert.deepEqual(chat.replies(), ['Today', 'Tomorrow', 'Thu, Jan 14']);
  await chat.says('Tomorrow',
    'A table tomorrow. What time? We can take that day\'s requests from 5 PM to 8:30 PM.');
  assert.deepEqual(chat.replies(), ['6 PM', '7 PM', '8 PM']);
  await chat.says('7 PM', 'Tomorrow at 7 PM. How many people?');
  assert.deepEqual(chat.replies(), ['1', '2', '3', '4', '5', '6']);
  const work = chat.ask('4');
  const proposal = await chat.card_();
  assert.deepEqual(proposal.details, on(13, '19:00', 4));
  await chat.chat.decide(proposal.id, 'approve');
  await work;
  assert.equal(chat.last().answer, SAID.recorded);

  // An aside is answered and leads back to the question that was waiting.
  await chat.says('dinner Fri, Jan 15, 2 people',
    'A table for 2 on Fri, Jan 15. What time? We can take that day\'s requests from 5 PM to 9:30 PM.');
  await chat.says('how much are the mussels?',
    'Harbour mussels, $22. Dry cider, bay leaf, grilled sourdough.\n\nFor your table: what time would you like?');
  assert.deepEqual(chat.replies(), ['6 PM', '7 PM', '8 PM']);
  await chat.card('8', on(15, '20:00', 2));

  // A question that names a day is answered, and drops what was held.
  await chat.says('dinner Fri, Jan 15, 2 people',
    'A table for 2 on Fri, Jan 15. What time? We can take that day\'s requests from 5 PM to 9:30 PM.');
  await chat.says('what are the hours on Friday?', `On Fridays we're open 5 PM to 10 PM.\n\n${PLAIN_SAID}`);
  assert.deepEqual(chat.replies(), []);
  await chat.says('8', PLAIN_SAID);

  await chat.says("I'd like a table", 'Happy to. What day would you like? We are closed on Mondays.');
  await chat.says('never mind', 'No problem. Nothing was requested.');
  await chat.says('7pm', 'A table at 7 PM. What day would you like?');

  // Asked for a time, a number of people is not an hour, and a lone number after it is.
  await chat.says('never mind', 'No problem. Nothing was requested.');
  await chat.says('a table tomorrow',
    'A table tomorrow. What time? We can take that day\'s requests from 5 PM to 8:30 PM.');
  await chat.says('4 people',
    'A table for 4 tomorrow. What time? We can take that day\'s requests from 5 PM to 8:30 PM.');
  await chat.says('7.30', PLAIN_SAID);

  // A cleared chat forgets the table being put together.
  const other = await app.visitor();
  const second = guest(other);
  await second.says('a table for 2 tomorrow',
    'A table for 2 tomorrow. What time? We can take that day\'s requests from 5 PM to 8:30 PM.');
  other.forgetCookie();
  await second.says('7pm', 'A table at 7 PM. What day would you like?');
  assert.deepEqual(second.last().notices, [SAID.cleared]);
});

caseTest('U-3', 0, async (app) => {
  const chat = guest(await app.visitor());
  // A bare 7 is the evening, and the answer says it was read that way.
  const work = chat.ask('table for 2 tomorrow at 7');
  assert.deepEqual((await chat.card_()).details, on(13, '19:00', 2));
  assert.equal(chat.last().answer, 'I read that as 7 PM.');
  await chat.chat.stop();
  await work;

  await chat.says('table for 2 tomorrow at 7am',
    'We aren\'t serving at 7 AM tomorrow. Tables run from 5 PM to 8:30 PM. What time would suit you?');
  await chat.says('yes please', PLAIN_SAID);

  const shut = guest(await app.visitor());
  await shut.says('table for 2 on Monday at 7pm', 'We\'re closed on Mondays. Open near then: Sun, Jan 17 and ' +
    'Tue, Jan 19. What month and day would you like?');
  assert.deepEqual(shut.replies(), ['Sun, Jan 17', 'Tue, Jan 19']);
  await shut.card('Tue, Jan 19', on(19, '19:00', 2));

  await chat.says('table for 2 next Friday at 7pm', PLAIN_SAID);
  await chat.says('Fri, Jan 22',
    'A table on Fri, Jan 22. What time? We can take that day\'s requests from 5 PM to 9:30 PM.');

  await chat.says('table for 8 tomorrow at 7pm',
    'This demo takes requests for 1 to 6 people. How many should I put down?');
  await chat.card('6', on(13, '19:00', 6));

  await chat.says('table for 2 tomorrow at 7:15pm', 'Tables start on the hour or half hour. 7 PM or 7:30 PM?');

  // A declined card keeps the day and the party, and offers other times.
  const declined = chat.ask('table for 2 tomorrow at 7pm');
  await chat.chat.decide((await chat.card_()).id, 'decline');
  await declined;
  assert.equal(chat.last().answer, SAID.noRequest);
  assert.deepEqual(chat.replies(), ['5 PM', '5:30 PM', '6 PM', '8 PM']);
  await chat.card('8 PM', on(13, '20:00', 2));

  // Early evening on the restaurant's clock, with 5 PM gone.
  const later = guest(await app.visitor(), Date.parse('2027-01-12T23:00:00Z'));
  await later.says('a table for 2 today at 5pm', '5 PM has already passed today. What later time would you like?');
  assert.deepEqual(later.replies(), ['6 PM', '7 PM', '8 PM', 'Tomorrow']);

  // A quarter hour with one time left today: the question is not one that "yes" would answer.
  const night = guest(await app.visitor(), Date.parse('2027-01-13T01:15:00Z'));
  await night.says('table for 2 today at 8:15pm',
    'Tables start on the hour or half hour. The only time left today is 8:30 PM. What time would you like?');
  assert.deepEqual(night.replies(), ['8:30 PM']);
  await night.card('8:30 PM', on(12, '20:30', 2));

  // The slot is full. The server offers other times, and one tap takes one.
  const full = guest(await app.visitor());
  await full.says('table for 2 on Thursday at 7pm',
    'There is no table left at that time. Other free times are on Thu, Jan 14, 2027 at 5 PM, 5:30 PM, 6 PM.');
  assert.deepEqual(full.replies(), ['5 PM', '5:30 PM', '6 PM']);
  await full.card('6 PM', on(14, '18:00', 2));
}, { availability: (date, time) => date === '2027-01-14' && time === '19:00' ? 0 : undefined });

caseTest('U-4', 0, async (app) => {
  const visitor = await app.visitor();
  const chat = guest(visitor);
  // Every answer about the menu, written out in full. Each one below is compared line by line.
  const [mackerel, leeks, mussels, trout, halloumi, cocoa] = [
    'Charred mackerel, $24. Lemon butter, crushed potatoes, pickled shallot.',
    'Ember leeks, $18. White bean cream, hazelnut, burnt lemon.',
    'Harbour mussels, $22. Dry cider, bay leaf, grilled sourdough.',
    'Smoked trout toast, $14. Horseradish cream, dill, cucumber.',
    'Grilled halloumi, $17. Roast squash, brown butter, pumpkin seeds.',
    'Salted cocoa pot, $9. Oat cream, olive oil, flaky sea salt.',
  ];
  const list = (heading: string, ...dishes: string[]) => [heading, ...dishes.map((dish) => `- ${dish}`)];
  const whole = list('Here is the sample menu.', mackerel, leeks, mussels, trout, halloumi, cocoa);
  const vegan = list('Here are the vegan dishes on the sample menu.', leeks, cocoa);
  const vegetarian = list('Here are the vegetarian and vegan dishes on the sample menu.', leeks, halloumi, cocoa);
  const fish = list('Here are the fish dishes on the sample menu.', mackerel, trout);
  const shellfish = list('Here are the shellfish dishes on the sample menu.', mussels);
  const seafood = list('Here are the fish and shellfish dishes on the sample menu.', mackerel, mussels, trout);
  const dessert = [`For dessert: ${cocoa}`];
  // With every word on the list and one thing named, that dish, diet, catch or dessert is answered.
  const plainQuestions: [string, string[]][] = [
    // The questions the page itself sends.
    ['What vegan dishes do you have?', vegan], ['What is on the menu?', whole],
    ['anything vegetarian?', vegetarian], ['any options for vegetarians?', vegetarian], ['veggie dishes?', vegetarian],
    ['meatless dishes?', vegetarian], ['veggie or meatless dishes?', vegetarian], ['what do you have for vegans?', vegan],
    ['plant-based options?', vegan], ['plant based dishes', vegan], ["I'm vegan, what can I eat?", vegan],
    ['I’m vegetarian, what can I have?', vegetarian], ['any fish?', fish], ['how much is the fish?', fish],
    ['any shellfish?', shellfish], ['any seafood?', seafood], ['fish or shellfish?', seafood],
    ['do you have meat dishes?', whole], ['how much are the dishes?', whole],
    ['how much is a leek?', [leeks]], ['any mussel dishes?', [mussels]], ['how much is the mackerel?', [mackerel]],
    ['how much is the trout?', [trout]], ['how much is the halloumi?', [halloumi]],
    ['how much is the cocoa pot?', [cocoa]], ['what is the catch?', [`Today's catch: ${mackerel}`]],
    ['what desserts do you have?', dessert], ['anything sweet?', dessert],
    ["what's today's catch?", [`Today's catch: ${mackerel}`]], ['how much is the smoked trout toast?', [trout]],
    ['seafood, fish or shellfish?', seafood],
    // Two things named get the whole menu, whichever two they are.
    ...['fish or vegan dishes?', 'any vegetarian or shellfish dishes?', 'mackerel or trout?', 'fish and mussels?',
      'meat or fish?', 'meat and vegan dishes?', 'vegan dessert?', 'are the mussels vegan?', 'catch and dessert?',
      'vegan or vegetarian dishes?', 'how much are the leeks and the halloumi?', 'is the mackerel fish?', 'any fish dessert?',
      'a vegan catch?', 'the catch or the trout?', 'cocoa pot for dessert?', 'I am vegetarian, do you serve meat?',
    ].map((words): [string, string[]] => [words, whole]),
  ];
  // With any other word in it, a menu question gets the whole menu. So nothing is read as ruled out, and nothing that
  // was ruled out is listed by itself.
  const otherWords = [
    'no fish', 'without fish', 'fish-free', 'fish free', 'free of fish', 'zero fish', "I'm off fish",
    "I can't stand fish", 'Fish is not for me', 'not vegetarian', 'no meat', 'meat-free', 'seafood without fish',
    'anything without fish?', 'anything free of fish?', "I can't stand fish, what do you serve?", 'any fish-free dishes?',
    'I don’t eat fish, what do you have?', 'no shellfish please', 'anything but seafood', "which dishes aren't vegan?",
    'no mussels please', 'no dessert, what else is on the menu?', 'less fish', 'hold the fish', 'fish, but no meat',
    'no, vegan please', 'no fish or meat', 'do you have anything without meat?', 'meat free dishes?',
    "I don't eat meat, what is on the menu?", 'I want fish', 'how much is the mackerel today?', 'is the halloumi good?',
    "what's the catch today?", 'a dessert for my son', 'vegan dishes on Friday?',
  ];
  for (const [question, answer] of [...plainQuestions, ...otherWords.map((words) => [words, whole] as const)]) {
    await chat.says(question, answer.join('\n'));
  }
  const allergens = 'I can\'t confirm allergens or gluten-free dishes. The sample menu lists only the main ingredients.';
  for (const question of ['what do you have for coeliacs?', 'what do you have for celiacs?', 'gluten-free dishes?',
    'do you have gluten free food?', 'is the fish safe with a nut allergy?', 'no nuts please', 'peanut-free dishes?',
    'do you have peanuts?', 'does the trout have egg?', 'any eggs?', 'sesame?', 'is there soy in the leeks?',
    'dishes without wheat', 'I cannot have milk', 'is there hazelnut in the leeks?', 'are the leeks made with hazelnuts?',
    'no dairy', 'is anything lactose-free?']) {
    await chat.says(question, allergens);
  }
  // The same check decides whether the table under way is kept.
  const underWay = async () => {
    await chat.says('never mind', NO_BOOKING);
    await chat.says('a table for 2 at 8pm', 'A table for 2 at 8 PM. What day would you like?');
  };
  await underWay();
  for (const [question, answer] of [...plainQuestions, ['anything for coeliacs or celiacs?', [allergens]],
    ['any gluten-free dishes?', [allergens]],
    // Every allergen word keeps the table, as "nuts" does.
    ...['gluten', 'nut', 'nuts', 'peanut', 'peanuts', 'hazelnut', 'hazelnuts', 'egg', 'eggs', 'sesame', 'soy', 'wheat',
      'milk', 'dairy', 'lactose', 'allergy', 'allergies', 'allergic', 'allergen', 'allergens'].map((word) =>
      [`any ${word}?`, [allergens]])] as [string, string[]][]) {
    await chat.says(question, `${answer.join('\n')}\n\nFor your table: what day would you like?`);
  }
  await chat.says('never mind', 'No problem. Nothing was requested.');
  for (const [question, answer] of [...otherWords.map((words) => [words, whole] as const),
    ['do you have gluten free food?', [allergens]], ['no nuts please', [allergens]]] as const) {
    await underWay();
    await chat.says(question, `${answer.join('\n')}\n\n${PLAIN_SAID}`);
    await chat.says('tomorrow',
      'A table tomorrow. What time? We can take that day\'s requests from 5 PM to 8:30 PM.');
    await chat.says('never mind', 'No problem. Nothing was requested.');
  }
  await chat.says('lunch for 2 on Thursday', PLAIN_SAID);
  await chat.says('never mind', NO_BOOKING);
  await chat.says('where do I park?', SAID.unknown);
  await chat.says('how much are the mussels?', 'Harbour mussels, $22. Dry cider, bay leaf, grilled sourdough.');
  await chat.says('Are you open Monday?', 'We\'re closed on Mondays. Tuesday we\'re open 5 PM to 9 PM.');
  await chat.says('how late are you open tonight?', 'Today, Tuesday, we\'re open 5 PM to 9 PM.');
  // One day named gets that day, the weekend both of its days, and two days or more the whole week.
  const week = ['Here are the sample opening hours in local time.', '- Monday: Closed', '- Tuesday: 5 PM to 9 PM',
    '- Wednesday: 5 PM to 9 PM', '- Thursday: 5 PM to 9 PM', '- Friday: 5 PM to 10 PM', '- Saturday: 12 PM to 10 PM',
    '- Sunday: 12 PM to 7 PM'].join('\n');
  const today = 'Today, Tuesday, we\'re open 5 PM to 9 PM.';
  const fridays = 'On Fridays we\'re open 5 PM to 10 PM.';
  const tuesdays = 'On Tuesdays we\'re open 5 PM to 9 PM.';
  for (const [question, answer] of [
    ['what are the opening hours?', week], ['are you open Friday?', fridays], ['are you open Friday at 8?', fridays],
    ['are you open on Friday, January 15?', fridays], ['are you open Friday February 12?', fridays],
    ['are you open on Tuesday, 2027-02-09?', tuesdays],
    ['are you open February 9 from 5pm to 8pm?', tuesdays], ['are you open on February 9, 7pm?', tuesdays],
    ['are you open today, Tuesday?', today], ['are you open today or tonight?', today],
    ['are you open this weekend?', 'On Saturdays we\'re open 12 PM to 10 PM.\n\nOn Sundays we\'re open 12 PM to 7 PM.'],
    ['are you still open?', `${today} It's 3 AM in New York.`], ['are you open now?', `${today} It's 3 AM in New York.`],
    ['are you still open on Friday?', fridays],
    // An hours word decides, also beside a dish.
    ['when is the mackerel on?', week], ['what hours do you serve dessert?', week],
    ...['are you open Saturday and Sunday?', 'are you open Friday or Saturday?', 'are you open today and tomorrow?',
      'are you open Friday, January 16?', 'are you open Friday or February 12?', 'are you open Friday to Sunday?', 'are you open Fri-Sun?',
      'are you open February 9 or March 6?', 'are you open February 9 or 10?', 'are you open February 9-11?',
      'are you open February 9, 10 and 11?', 'are you open February 9th and 10th?', 'are you open Friday or the 20th?',
      'are you open Friday or 1/20?', 'are you open Friday or February 30?', 'are you open this weekend or Monday?',
      'are you open 2027-02-09 and 2027-02-10?', 'are you open now and tomorrow?', 'are you still open Friday and Saturday?',
      'are you open the 9th?', 'are you open Friday the 22nd?'].map((words) => [words, week]),
  ]) {
    await chat.says(question, answer);
  }

  const calls = () => visitor.trace.filter(({ payload }) => payload?.method === 'tools/call').length;
  const before = calls();
  const help = 'I can show the menu or opening hours, or request a demonstration table.';
  await chat.says('do you have gluten free food?', allergens);
  await chat.says('can I bring my dog?', SAID.unknown);
  await chat.says('what is your phone number?',
    `Quillfish is a made-up restaurant, so it has no real address or phone number. ${help}`);
  await chat.says('how big is the room?', houseNotes[1].text);
  await chat.says('are you a real person?', `I'm a fixed script, not an AI model or a person. ${help}`);
  await chat.says('hello', `Hello. ${help}`);
  assert.equal(calls(), before, 'No lookup for what the server has no data on');
});

caseTest('U-5', 0, async (app) => {
  assert.deepEqual(['00:00', '09:30', '12:00', '12:30', '19:00', '21:30'].map(timeLabel),
    ['12 AM', '9:30 AM', '12 PM', '12:30 PM', '7 PM', '9:30 PM']);
  const visitor = await app.visitor();
  // A live model reads the hours from the same tool.
  const { hours } = toolResult<{ hours: { day: string; hours: string }[] }>(
    await visitor.rpc('tools/call', { name: LOOKUP_TOOL, arguments: { topic: 'hours' } }),
  );
  assert.deepEqual(hours.map((row) => row.hours),
    ['Closed', '5 PM to 9 PM', '5 PM to 9 PM', '5 PM to 9 PM', '5 PM to 10 PM', '12 PM to 10 PM', '12 PM to 7 PM']);

  const chat = guest(visitor);
  const work = chat.ask('table for 2 tomorrow at 7:30pm');
  await chat.card_();
  const panel = await renderPanel(chat.chat, chat.state());
  assert.match(panel, /<dt>Local time<\/dt><dd>7:30 PM<\/dd>/);
  await chat.chat.stop();
  await work;
  await chat.ask('What are the opening hours?');
  assert.doesNotMatch(JSON.stringify(chat.state().turns.map(({ answer, notices }) => [answer, notices])),
    /\b(1[3-9]|2[0-3]):\d\d/);
  // The live model is told the date and how to say a time.
  assert.match(String(chat.modelRequests.at(-1)?.messages[0].content), /give times like 7:30 PM/);
  // The date is New York's on the day of the question, also a second either side of midnight there.
  const told = async (instant: string) => {
    mock.timers.enable({ apis: ['Date'], now: Date.parse(instant) });
    try {
      await chat.ask('What are the opening hours?');
    } finally {
      mock.timers.reset();
    }
    return /Today is (.*?) in New York\./.exec(String(chat.modelRequests.at(-1)?.messages[0].content))?.[1];
  };
  assert.equal(await told('2027-01-13T04:59:59Z'), 'Tue, Jan 12, 2027 (2027-01-12)');
  assert.equal(await told('2027-01-13T05:00:00Z'), 'Wed, Jan 13, 2027 (2027-01-13)');
  assert.match(String(chat.modelRequests.at(-1)?.messages[0].content),
    /A date given without a year means the next time that date comes\./);
});

async function record(visitor: Visitor, time: string) {
  const details = { ...DETAILS, time };
  const proposal = await visitor.approved(details);
  assert.equal((await visitor.tool(details, proposal.id)).isError, false);
}

caseTest('U-6', 6, async (app) => {
  // Three recorded without this chat, as after a reload. The server gives the fourth no proposal, so no card.
  const visitor = await app.visitor();
  for (const time of ['17:00', '17:30']) {
    await record(visitor, time);
  }
  const chat = guest(visitor);
  await chat.card('a table for 2 today at 8pm', on(12, '20:00', 2));
  await record(visitor, '18:30');
  const approvals = () => app.posts.filter(({ path }) => path?.endsWith('/approve')).length;
  const before = approvals();
  await chat.says('a table for 2 today at 8pm', SAID.limit);
  assert.equal(approvals(), before);

  // Three recorded in this chat. It says so at once instead of asking for a day, a time and a party.
  const second = guest(await app.visitor());
  for (const time of ['17:00', '17:30', '18:30']) {
    const work = second.ask(`a table for 2 today at ${time}`);
    await second.chat.decide((await second.card_()).id, 'approve');
    await work;
    assert.equal(second.last().answer, SAID.recorded);
  }
  const posted = app.posts.filter(({ path }) => path === '/api/proposals').length;
  await second.says("I'd like a table", 'You\'ve made all 3 demonstration requests this visit allows. ' +
    'I can still show the menu or opening hours.');
  assert.equal(app.posts.filter(({ path }) => path === '/api/proposals').length, posted);
});

caseTest('U-7', 1, async (app) => {
  const visitor = await app.visitor();
  const chat = guest(visitor);
  const fromPage = "I'd like a table";
  assert.equal(handOver(fromPage, chat.state()), fromPage);
  assert.equal(handOver(undefined, chat.state()), undefined);
  assert.equal(handOver('   ', chat.state()), undefined);

  const work = chat.ask(tableQuestion);
  const proposal = await chat.card_();
  // While an answer runs, the question is held, shown as waiting, and not sent.
  const held = handOver(fromPage, chat.state());
  assert.equal(held, fromPage);
  assert.equal(readyToSend(held, true, chat.state()), false);
  const waiting = await renderPanel(chat.chat, chat.state(), { session: chat.model, held });
  assert.match(waiting, /Next: “I&#x27;d like a table”\. It will be sent after you approve or decline\./);
  // The question already running is not asked twice.
  assert.equal(handOver(tableQuestion, chat.state()), undefined);
  await chat.chat.decide(proposal.id, 'approve');
  await work;

  assert.equal(readyToSend(held, false, chat.state()), false, 'Not before a model is connected');
  assert.ok(readyToSend(held, true, chat.state()));
  await chat.says(held, 'Happy to. What day would you like? We are closed on Mondays.');
  assert.deepEqual(chat.state().turns.map((turn) => turn.question), [tableQuestion, fromPage]);
});

caseTest('U-8', 1, async (app) => {
  const visitor = await app.visitor();
  const chat = guest(visitor, NOW, 4);
  const panel = () => renderPanel(chat.chat, chat.state(), { session: chat.model });
  const next = (markup: string) => [...(/aria-label="What to do next">([\s\S]*?)<\/div>/.exec(markup)?.[1] ?? '')
    .matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(([, label]) => label);
  await chat.ask('What are the opening hours?');
  assert.deepEqual(next(await panel()), ['Book a table', 'Menu', 'Hours']);
  await chat.ask('a table tomorrow at 7pm');
  assert.deepEqual(next(await panel()), ['1', '2', '3', '4', '5', '6', 'Menu', 'Hours']);
  assert.match(await panel(), /aria-label="4 people">4<\/button>/);

  const work = chat.ask('2');
  const proposal = await chat.card_();
  assert.match(await panel(), /Choose Approve or Decline on the card, or press Stop\./);
  assert.match(announcement(chat.state()), /^Review your request: Wed, Jan 13, 2027 at 7 PM, party of 2\./);
  const from = chat.published.length;
  await chat.chat.decide(proposal.id, 'approve');
  await work;
  // Look at what the panel showed while the receipt arrived: before its first word, part way and at the end.
  const after = chat.published.slice(from).filter(({ turns }) => turns.at(-1)?.notices.includes(SAID.recorded));
  const silent = after.find(({ busy, turns }) => busy && !turns.at(-1)?.answer);
  const part = after.find(({ busy, turns }) => busy && (turns.at(-1)?.answer.length ?? 0) > 12);
  assert.ok(silent && part);
  const shown = (markup: string) => markup.match(/Your reservation/g)?.length ?? 0;
  const partMarkup = await renderPanel(chat.chat, part, { session: chat.model });
  assert.equal(shown(partMarkup), 1, 'The half-arrived receipt is not joined by a full copy of itself');
  assert.match(await renderPanel(chat.chat, silent, { session: chat.model }),
    /<p class="chat-notice is-held">Your reservation request was recorded\./);
  assert.equal(announcement(part), '', 'Nothing is read out until the answer is whole');
  assert.equal(announcement(chat.state()), SAID.recorded);
  const done = await panel();
  assert.equal(shown(/role="log"[^>]*>([\s\S]*?)<\/div><p class="visually-hidden announcer"/.exec(done)?.[1] ?? ''), 1);
  assert.deepEqual(next(done), ['Book a table', 'Menu', 'Hours']);
});

caseTest('U-9', 0, async (app) => {
  const chat = guest(await app.visitor());
  const at = (date: string, time = '19:00') => ({ date, time, partySize: 2 });
  for (const [question, details] of [
    ['table for 2 on January 6, 2028 at 7pm', at('2028-01-06')],
    ['table for 2 on Thu, Jan 6 2028 at 7pm', at('2028-01-06')],
    // A table takes a year from 1900 to 2199.
    ['table for 2 on January 6, 2100 at 7pm', at('2100-01-06')],
    ['table for 2 on January 6, 2200 at 7pm', PLAIN_SAID],
    ['table for 2 on January 6, 1899 at 7pm', PLAIN_SAID],
    ['table for 2 on 6 January 2028 at 7pm', PLAIN_SAID],
    ['a table for 2 on the 6th of January, 2028 at 7pm', PLAIN_SAID],
    ['table for 2 on 1/6/2028 at 7pm', PLAIN_SAID],
    ['table for 2 on 6/1/28 at 7pm', PLAIN_SAID],
    ['table for 2 christmas 2027 at 1pm', PLAIN_SAID],
    ["table for 2 on new year's day 2028 at 1pm", PLAIN_SAID],
  ] as const) {
    await (typeof details === 'string' ? chat.says(question, details) : chat.card(question, details));
  }
  await chat.says('table for 2 on January 6, 1999 at 7pm', 'Wed, Jan 6, 1999 has passed. Which day would you like?');
  await chat.says('table for 2 on January 6, 2026 at 7pm', 'Tue, Jan 6, 2026 has passed. Which day would you like?');
  await chat.says('never mind', 'No problem. Nothing was requested.');
  // A year without a day of the month is not read, and is not taken as this year.
  await chat.says('table for 2 on Friday in 2028 at 7pm', PLAIN_SAID);
  await chat.says('never mind', NO_BOOKING);
  // Hours read the same date as a reservation. January 10, 2028 is a Monday.
  // A date in another year than now is said with its year, also when the visitor left the year out.
  const shut = 'We\'re closed on Mon, Jan 10, 2028. Tuesday we\'re open 5 PM to 9 PM.';
  await chat.says('Are you open January 10, 2028?', shut);
  await chat.says('Are you open 2028-01-10?', shut);
  await chat.says('Are you open January 6, 2028?', 'On Thu, Jan 6, 2028, we\'re open 5 PM to 9 PM.');
  await chat.says('Are you open on January 11?', 'On Tue, Jan 11, 2028, we\'re open 5 PM to 9 PM.');
  await chat.says('Are you open on January 13?', 'Tomorrow, Wednesday, we\'re open 5 PM to 9 PM.');
  await chat.says('Are you open on January 14?', 'On Thursdays we\'re open 5 PM to 9 PM.');
  const eve = guest(await app.visitor(), Date.parse('2027-12-31T17:00:00Z'));
  await eve.says('Are you open tomorrow?', 'Tomorrow, Sat, Jan 1, 2028, we\'re open 12 PM to 10 PM.');
  // January 1, 2029 is a Monday.
  const shutEve = guest(await app.visitor(), Date.parse('2028-12-31T17:00:00Z'));
  await shutEve.says('Are you open tomorrow?', 'Tomorrow, Mon, Jan 1, 2029, we\'re closed. Tuesday we\'re open 5 PM to 9 PM.');
  // A date the calendar does not have names no day, written either way.
  await chat.ask('Are you open on Feb 30?');
  const week = chat.last().answer;
  assert.match(week, /^Here are the sample opening hours/);
  for (const date of ['2027-02-30', '2027-04-31', '2027-13-01', '2027-02-29']) {
    await chat.says(`Are you open on ${date}?`, week);
  }
  // Any year of four digits is the one that is meant, not only one of this century.
  for (const [question, answer] of [
    ['Are you open January 6, 1999?', 'Wed, Jan 6, 1999 has passed. On Wednesdays we\'re open 5 PM to 9 PM.'],
    ['were you open on jan 6 1850', 'Sun, Jan 6, 1850 has passed. On Sundays we\'re open 12 PM to 7 PM.'],
    ['Are you open January 6th, 2150?', 'On Tue, Jan 6, 2150, we\'re open 5 PM to 9 PM.'],
    ['Are you open January 6, 3000?', 'We\'re closed on Mon, Jan 6, 3000. Tuesday we\'re open 5 PM to 9 PM.'],
    ['Are you open January 6, 0999?', 'Sun, Jan 6, 999 has passed. On Sundays we\'re open 12 PM to 7 PM.'],
  ]) {
    await chat.says(question, answer);
  }
  await chat.says('Were you open January 6, 2026?',
    'Tue, Jan 6, 2026 has passed. On Tuesdays we\'re open 5 PM to 9 PM.');
});

caseTest('U-10', 0, async (app) => {
  const chat = guest(await app.visitor());
  for (const said of ['7:30pm', '7:30 p.m.', '19:30', 'at 7:30']) {
    await chat.card(`table for 2 on Fri, Jan 15 ${said}`, on(15, '19:30', 2));
  }
  // Every other way of saying a time gets the plain request sentence.
  for (const said of [
    '7.30', '7.30pm', '7 30', '730pm', '19.30', 'half past 7', 'half past seven in the evening', 'seven thirty',
    'quarter past seven', 'a quarter to eight', 'quarter to 8 pm', 'ten past seven', 'seven fifteen',
    'seven forty five', 'half seven', '7 or 8', '7 or 8pm', '7pm or 8pm', '7-8pm', '7:30-8', 'between 7 and 8',
    'after 7', 'after 7pm', 'before 8', '7 or later', 'seven twenty', 'seven and a half', '7pm, or maybe 8:15',
    '25:00',
  ]) {
    await chat.says(`table for 2 on Friday at ${said}`, PLAIN_SAID);
  }
  await chat.says('table for 2 on Friday, half past 7 am', PLAIN_SAID);
  await chat.says('yes', SAID.unknown);
  await chat.says('quarter past', SAID.unknown);
  for (const said of ['7 or 8', '7 30', 'half seven please']) {
    await chat.says(said, PLAIN_SAID);
  }
});

caseTest('U-11', 0, async (app) => {
  const chat = guest(await app.visitor());
  // Grown-ups and children counted apart, and counts in doubt, are not on the list.
  for (const who of [
    'two adults and a child', 'two kids and two adults', 'a child and an adult', '2 adults, 1 child and a baby',
    '2 grown-ups and their two children', '4 including 2 kids', '4, 2 adults and 2 kids', '4 people, 2 of them kids',
    '2 adults and no kids', '2 adults and the kids', 'me and 2 kids', '2 or 3', '2-3 people',
    'me and my wife and our baby', 'a couple and 2 kids', 'my wife, two kids and I', '2 of us plus a child',
    '3 adults and some children', 'between 5 and 6 people', 'me and the kids',
  ]) {
    await chat.says(`table for ${who} on Friday at 7pm`, PLAIN_SAID);
    assert.deepEqual(chat.replies(), [], who);
  }
  await chat.says('3', PLAIN_SAID);
  await chat.says('two adults and a child', PLAIN_SAID);
  await chat.card('table for 3 on Fri, Jan 15 at 7pm', on(15, '19:00', 3));
});

caseTest('U-12', 0, async (app) => {
  const visitor = await app.visitor();
  let now = NOW;
  const chat = guest(visitor, NOW, 0, () => now);
  const question = 'a table for 2 tomorrow at 7pm';
  await chat.card(question, on(13, '19:00', 2));
  await chat.says('a table for 2 tomorrow',
    'A table for 2 tomorrow. What time? We can take that day\'s requests from 5 PM to 8:30 PM.');
  const asked = chat.last().answer;
  assert.ok(chat.model.replies?.(asked).length);

  // The session ends, a day passes, and the visitor says the very same first words.
  visitor.forgetCookie();
  now += 24 * 60 * 60_000;
  app.advance(24 * 60 * 60_000);
  await chat.card(question, on(14, '19:00', 2));
  assert.ok(chat.state().turns.length === 1 && chat.last().notices.includes(SAID.cleared));
  assert.deepEqual(chat.model.replies?.(asked), [], 'the earlier conversation\'s short replies are gone');
});

// While true, the server has no table to give, so an approved card is refused when it is committed.
let soldOut = false;

caseTest('U-13', 25, async (app) => {
  const question = 'A table for 2 on Tue, Jan 12 at 18:00';
  const cut = 'Your request was recorded, as shown above. The rest of the answer did not arrive.';
  // The script makes the request; the model call that would word the answer afterwards fails.
  const failingAfter = (failure: Error): ProviderSession => {
    const script = scriptedSession(0, () => NOW);
    return { providerId: 'test', model: 'test', async chat(request) {
      if (request.messages.at(-1)?.role === 'tool') {
        throw failure;
      }
      return script.chat(request);
    } };
  };
  for (const [failure, loseReply] of [
    [Object.assign(new Error('refused'), { code: 'free_used' }), false],
    [Object.assign(new Error('refused'), { code: 'free_busy' }), false],
    [new Error('the model is down'), false],
    // The reply to the reservation call is lost as well, so the page has to ask what was recorded.
    [Object.assign(new Error('refused'), { code: 'free_used' }), true],
  ] as const) {
    const visitor = await app.visitor();
    const fetcher: SiteFetch = async (input, init) => {
      const response = await visitor.fetch(input, init);
      if (loseReply && String(init?.body).includes('"tools/call"')) {
        throw new TypeError('the reply was lost');
      }
      return response;
    };
    const chat = chatWith(visitor, 0, fetcher, NOW, failingAfter(failure));
    const work = chat.ask(question);
    const proposal = await chat.card();
    await chat.chat.decide(proposal.id, 'approve');
    await work;
    assert.deepEqual(chat.last().notices, [SAID.recorded, cut], `${failure.message} ${loseReply}`);
    assert.equal((await visitor.requests()).count, 1);
  }

  // The guard stops an answer part way through, after the request was recorded. The part is taken off the page.
  const reader = await app.visitor();
  const script = scriptedSession(0, () => NOW);
  const stopped = chatWith(reader, 0, reader.fetch, NOW, { providerId: 'test', model: 'test', async chat(request) {
    if (request.messages.at(-1)?.role === 'tool') {
      request.onText?.('Part of an answer that must not stay. ');
      throw new GuardStop('answer', 'denied');
    }
    return script.chat(request);
  } });
  const stoppedWork = stopped.ask(question);
  await stopped.chat.decide((await stopped.card()).id, 'approve');
  await stoppedWork;
  assert.ok(stopped.published.some(({ turns }) => turns.at(-1)?.answer.includes('Part of an answer')));
  assert.equal(stopped.last().answer, '');
  assert.deepEqual(stopped.last().notices, [SAID.recorded, cut]);

  const down = () => failingAfter(new Error('the model is down'));
  // Approved and then refused at commit, in a session that holds an earlier request. Neither the approval nor that
  // request makes this one recorded.
  const earlier = await app.visitor();
  await record(earlier, '17:00');
  const late = chatWith(earlier, 0, earlier.fetch, NOW, down());
  const lateWork = late.ask(question);
  const lateCard = await late.card();
  soldOut = true;
  await late.chat.decide(lateCard.id, 'approve');
  await lateWork;
  soldOut = false;
  assert.deepEqual(late.last().notices, ['There is no table left at that time.', SAID.answerFailed]);

  // Declined, and then the answer fails.
  const no = await app.visitor();
  const declined = chatWith(no, 0, no.fetch, NOW, down());
  const declinedWork = declined.ask(question);
  await declined.chat.decide((await declined.card()).id, 'decline');
  await declinedWork;
  assert.deepEqual(declined.last().notices, [SAID.declined, SAID.answerFailed]);

  // Two requests in one turn, as a live model may make, and then it fails. The second one's call is lost on the
  // way there, so its outcome stays unknown, or on the way back, so the session's record settles it.
  const unknown = 'The request was interrupted. Its outcome is unknown.';
  for (const [sent, notices, count] of [
    [false, [SAID.recorded, unknown, cut], 1],
    [true, [SAID.recorded, cut], 2],
  ] as const) {
    const visitor = await app.visitor();
    let calls = 0;
    const fetcher: SiteFetch = async (input, init) => {
      // Every try of the second call: the page's tool source may send one again.
      const second = String(init?.body).includes('"tools/call"') && (calls += 1) > 1;
      if (second && !sent) {
        throw new TypeError('never sent');
      }
      const response = await visitor.fetch(input, init);
      if (second) {
        throw new TypeError('the reply was lost');
      }
      return response;
    };
    let step = 0;
    const two: ProviderSession = { providerId: 'test', model: 'test', async chat() {
      step += 1;
      if (step > 2) {
        throw new Error('the model is down');
      }
      return { model: 'test', finishReason: 'toolCalls', message: { role: 'assistant', content: '', toolCalls: [
        { id: `c${step}`, name: 'request_reservation',
          arguments: { date: '2027-01-12', time: `${17 + step}:00`, partySize: 2 } },
      ] } };
    } };
    const chat = chatWith(visitor, 0, fetcher, NOW, two);
    const work = chat.ask('Two tables tonight, at 6 and at 7, for 2');
    await chat.chat.decide((await chat.card()).id, 'approve');
    await chat.until(({ turns }) => turns.at(-1)!.cards.length === 2 && turns.at(-1)!.cards[1].status === 'pending');
    await chat.chat.decide(chat.last().cards[1].proposal.id, 'approve');
    await work;
    assert.deepEqual(chat.last().notices, notices, `second call sent: ${sent}`);
    assert.equal((await visitor.requests()).count, count);
  }

  // A model may number the calls of two answers alike. Each request still has its own card, record and receipt.
  const twice = await app.visitor();
  const numbering = scriptedSession(0, () => NOW);
  const alike = chatWith(twice, 0, twice.fetch, NOW, { ...numbering, async chat(request) {
    const response = await numbering.chat(request);
    const toolCalls = response.message.toolCalls?.map((call) => ({ ...call, id: 'call_0' }));
    return { ...response, message: { ...response.message, ...(toolCalls && { toolCalls }) } };
  } });
  // What the model was handed for each reservation call of its latest request.
  const receipts = (chat: ReturnType<typeof chatWith>) => chat.modelRequests.at(-1)!.messages
    .flatMap((message) => message.role === 'tool' ? [{ call: message.toolCallId,
      receipt: JSON.parse(resultText(message)) as RecordedRequest }] : []);
  // The server's own record of the request that came of one card.
  const recordedFor = async (visitor: Visitor, proposalId: string) => {
    const made = (await visitor.requests()).requests.find((entry) => entry.proposalId === proposalId);
    assert.ok(made, `nothing recorded for proposal ${proposalId}`);
    return made;
  };
  for (const [words, details] of [
    ['table for 2 on Friday at 7pm', { date: '2027-01-15', time: '19:00', partySize: 2 }],
    ['table for 4 on Sat, Jan 16 at 6pm', { date: '2027-01-16', time: '18:00', partySize: 4 }],
  ] as const) {
    const asked = alike.ask(words);
    await alike.until(({ turns }) => turns.at(-1)!.question === words &&
      turns.at(-1)!.cards.at(-1)?.status === 'pending');
    assert.equal(alike.last().cards.length, 1);
    const { proposal } = alike.last().cards[0];
    assert.deepEqual(proposal.details, details);
    await alike.chat.decide(proposal.id, 'approve');
    await asked;
    assert.equal(alike.last().cards[0].status, 'approved');
    // This turn's own proposal id, recorded id and receipt, and not an earlier turn's.
    const made = await recordedFor(twice, proposal.id);
    assert.deepEqual(made.details, details);
    const { id, proposalId } = receipts(alike).at(-1)!.receipt;
    assert.deepEqual([id, proposalId], [made.id, proposal.id]);
    assert.equal(alike.last().answer, SAID.recorded, words);
    assert.deepEqual(alike.last().notices, [SAID.recorded]);
  }
  assert.equal(new Set((await twice.requests()).requests.map((entry) => entry.id)).size, 2);

  // Two calls numbered alike inside one turn. The second is still its own request, with its own receipt.
  const both = await app.visitor();
  const tables = [
    { date: '2027-01-12', time: '18:00', partySize: 2 }, { date: '2027-01-12', time: '19:00', partySize: 4 },
  ];
  let answers = 0;
  const same = chatWith(both, 0, both.fetch, NOW, { providerId: 'test', model: 'test', async chat() {
    const table = tables[answers++];
    return table ?
      { model: 'test', finishReason: 'toolCalls', message: { role: 'assistant', content: '', toolCalls: [
        { id: 'call_0', name: RESERVATION_TOOL, arguments: table },
      ] } } :
      { model: 'test', finishReason: 'stop', message: { role: 'assistant', content: 'Both are asked for.' } };
  } });
  const bothWork = same.ask('Two tables tonight');
  for (const index of [0, 1]) {
    await same.until(({ turns }) => turns.at(-1)!.cards[index]?.status === 'pending');
    await same.chat.decide(same.last().cards[index].proposal.id, 'approve');
  }
  await bothWork;
  assert.equal(same.last().answer, 'Both are asked for.');
  const handed = receipts(same);
  assert.equal(new Set(handed.map(({ call }) => call)).size, 2, 'each call ends up with an id of its own');
  for (const [index, { proposal }] of same.last().cards.entries()) {
    const made = await recordedFor(both, proposal.id);
    assert.deepEqual(made.details, tables[index]);
    const { id, proposalId, message } = handed[index].receipt;
    assert.deepEqual([id, proposalId, message], [made.id, proposal.id, SAID.recorded]);
  }

  // What the model is handed after a turn that failed or was stopped, when it numbers every call `call_0`, as some
  // providers do. Each entry answers one model call, in order: the tables to ask for in one answer, words to end on,
  // a failure, or Stop pressed once the first words are on the page.
  type Reply = readonly Details[] | 'done' | 'fail' | 'stop';
  const alikeModel = async (replies: readonly Reply[], lost?: string) => {
    const visitor = await app.visitor();
    const left = [...replies];
    const chat = chatWith(visitor, 0, async (input, init) => {
      const response = await visitor.fetch(input, init);
      if (lost && (lost === '/mcp' ? String(init?.body).includes('"tools/call"') : String(input).endsWith(lost))) {
        throw new TypeError('the reply was lost');
      }
      return response;
    }, NOW, { providerId: 'test', model: 'test', async chat(request) {
      const reply = left.shift();
      assert.ok(reply, 'one model call too many');
      if (reply === 'fail') {
        throw new Error('the model is down');
      }
      if (reply === 'stop') {
        request.onText?.('So far ');
        void chat.chat.stop();
        request.signal!.throwIfAborted();
      }
      const calls = typeof reply === 'string' ? [] :
        reply.map((table) => ({ id: 'call_0', name: RESERVATION_TOOL, arguments: { ...table } }));
      return { model: 'test', finishReason: calls.length ? 'toolCalls' : 'stop', message: { role: 'assistant',
        content: calls.length ? '' : 'Done.', ...(calls.length && { toolCalls: calls }) } };
    } });
    // Asks, approves every card that waits and ends with the turn.
    const turn = async (words: string) => {
      const work = chat.ask(words);
      const done = new Set<string>();
      for (;;) {
        await chat.until(({ turns, busy }) => !busy ||
          turns.at(-1)!.cards.some(({ proposal, status }) => status === 'pending' && !done.has(proposal.id)));
        if (!chat.state().busy) {
          break;
        }
        const { id } = chat.last().cards.find(({ proposal, status }) =>
          status === 'pending' && !done.has(proposal.id))!.proposal;
        done.add(id);
        await chat.chat.decide(id, 'approve');
      }
      await work;
      return chat.last().cards.map(({ proposal }) => proposal.id);
    };
    const latest = () => readByModel(chat.modelRequests.at(-1)!);
    return { ...chat, turn, latest, visitor };
  };
  const six = { date: '2027-01-12', time: '18:00', partySize: 2 };
  const seven = { date: '2027-01-12', time: '19:00', partySize: 4 };
  const receipt = (call: string, { time, partySize }: Details, proposalId: string) =>
    `tool ${call}: recorded ${time} x${partySize} as ${proposalId}`;
  for (const end of ['fail', 'stop'] as const) {
    const ending = end === 'fail' ? `assistant: ${SAID.recorded}\n\n${cut}` :
      `assistant: So far\n\n${SAID.recorded}\n\n${SAID.stands}\n\n${SAID.stopped}`;
    // In two turns.
    const two = await alikeModel([[six], 'done', [seven], end, 'done']);
    const [first] = await two.turn('A table at 6 for 2');
    const [second] = await two.turn('And one at 7 for 4');
    await two.turn('What have I asked for?');
    assert.deepEqual(two.latest(), [
      'user: A table at 6 for 2', 'assistant calls call_0 18:00 x2', receipt('call_0', six, first), 'assistant: Done.',
      'user: And one at 7 for 4', 'assistant calls call_1 19:00 x4', receipt('call_1', seven, second), ending,
      'user: What have I asked for?',
    ], `two turns, ${end}`);
    // In one turn, one call after the other.
    const one = await alikeModel([[six], [seven], end, 'done']);
    const [early, late] = await one.turn('Two tables tonight');
    await one.turn('What have I asked for?');
    assert.deepEqual(one.latest(), [
      'user: Two tables tonight', 'assistant calls call_0 18:00 x2', receipt('call_0', six, early),
      'assistant calls call_1 19:00 x4', receipt('call_1', seven, late), ending, 'user: What have I asked for?',
    ], `one turn, ${end}`);
  }
  // Both calls in one answer: the loop runs the first alone, and it keeps its own result, however the turn ends.
  for (const [end, ending] of [['fail', `assistant: ${SAID.recorded}\n\n${cut}`], ['done', 'assistant: Done.']] as const) {
    const both = await alikeModel([[six, seven], end, 'done']);
    const cards = await both.turn('Two tables tonight');
    assert.equal(cards.length, 1);
    await both.turn('What have I asked for?');
    assert.deepEqual(both.latest(), [
      'user: Two tables tonight', 'assistant calls call_0 18:00 x2', receipt('call_0', six, cards[0]), ending,
      'user: What have I asked for?',
    ], `one answer, ${end}`);
  }
  // Stop looks up each proposal of the turn again. A receipt it finds takes the place of a lost reply.
  const found = await alikeModel([[six], 'stop', 'done'], '/mcp');
  const [made] = await found.turn('A table at 6 for 2');
  await found.turn('What have I asked for?');
  assert.deepEqual(found.latest(), [
    'user: A table at 6 for 2', 'assistant calls call_0 18:00 x2', receipt('call_0', six, made),
    `assistant: So far\n\n${unknown}\n\n${SAID.stands}\n\n${SAID.stopped}`, 'user: What have I asked for?',
  ]);
  // What a call already got otherwise stays: this one never had a card, and Stop does not rewrite that.
  const unchecked = await alikeModel([[six], 'stop', 'done'], '/api/proposals');
  await unchecked.turn('A table at 6 for 2');
  await unchecked.turn('What have I asked for?');
  assert.deepEqual(unchecked.latest(), [
    'user: A table at 6 for 2', 'assistant calls call_0 18:00 x2', 'tool call_0: refused proposal_check_failed',
    `assistant: So far\n\n${SAID.proposalFailed}\n\n${SAID.stopped}`, 'user: What have I asked for?',
  ]);

  // Stop, pressed while the page is looking in the record, speaks for itself.
  const halted = await app.visitor();
  let stopping = false;
  const fetcher: SiteFetch = async (input, init) => {
    const response = await halted.fetch(input, init);
    if (String(init?.body).includes('"tools/call"')) {
      throw new TypeError('the reply was lost');
    }
    if (!stopping && String(input).endsWith('/api/requests')) {
      stopping = true;
      void chat.chat.stop();
    }
    return response;
  };
  const chat = chatWith(halted, 0, fetcher, NOW, down());
  const work = chat.ask(question);
  await chat.chat.decide((await chat.card()).id, 'approve');
  await work;
  assert.ok(stopping);
  assert.ok(chat.last().notices.includes(SAID.stopped), chat.last().notices.join(' | '));
  assert.ok(!chat.last().notices.includes(cut), chat.last().notices.join(' | '));
}, { availability: () => soldOut ? 0 : undefined, trustedProxyHops: 1 });

// The answers U-14 expects.
// Part of the sentence, which may stand alone or follow an answer.
const ONLY_PLAIN = 'This demo script only reads plain requests.';
const PLAIN = /^This demo script only reads plain requests\./;
const MONTH = /^Which month\?$/;
const ALLERGY_THEN_PLAIN = /^I can't confirm allergens[^\n]*\n\nThis demo script only reads plain requests\./;
const byName = (day: string) => new RegExp(`^What month and day do you mean by ${day}\\?$`);

// "15 19:00 2" from test/sentences.ts as the details of a card.
function meaning(meant: string): Details | undefined {
  if (meant === ASK) {
    return;
  }
  const [day, time, party] = meant.split(' ');
  return { date: day.includes('-') ? day : `2027-01-${day}`, time, partySize: Number(party) };
}

caseTest('U-14', 1, async (app) => {
  let visitor = await app.visitor();
  let chats = 0;
  // A fresh chat. A session keeps a limited number of proposals, so a new visitor comes now and then, and one
  // address may start only so many sessions.
  const fresh = async () => {
    if (chats++ % 40 === 39) {
      visitor = await app.visitor();
    }
    return chatWith(visitor, 0, visitor.fetch, NOW, scriptedSession(0, () => NOW));
  };
  // Says one thing. Output: the card's details if one came, which is then left unrecorded, and the answer.
  const say = async (chat: Awaited<ReturnType<typeof fresh>>, words: string) => {
    const work = chat.ask(words);
    // Until a card waits or the answer is over. Waiting for either leaves no timer behind, chat after chat.
    await chat.until(({ turns, busy }) => !busy || turns.at(-1)?.cards.at(-1)?.status === 'pending');
    const details = chat.last().cards.at(-1)?.proposal.details;
    if (details) {
      await chat.chat.stop();
    }
    await work;
    return { details, answer: chat.last().answer };
  };
  const shown = (details?: Details) => details ? `${details.date} ${details.time} x${details.partySize}` : 'no card';
  const wrong: string[] = [];
  const counts: Record<string, { card: number; question: number }> = {};

  // A question must lead to the right card too: answer what is asked, truthfully, until a card comes.
  const carryOn = async (
    chat: Awaited<ReturnType<typeof fresh>>, sentence: string, answer: string, meant: Details,
  ) => {
    for (let turn = 0; turn < 4; turn += 1) {
      const reply = answer.includes(ONLY_PLAIN) ?
        `${dateLabel(meant.date)}, ${timeLabel(meant.time)}, ${meant.partySize} people` :
        /How many/.test(answer) ? String(meant.partySize) :
          /[Ww](hat|hich) (month and )?day/.test(answer) ? dateLabel(meant.date) : timeLabel(meant.time);
      const next = await say(chat, reply);
      if (next.details) {
        if (shown(next.details) !== shown(meant)) {
          wrong.push(`${sentence}\n    after the question: ${shown(next.details)}, meant ${shown(meant)}`);
        }
        return;
      }
      answer = next.answer;
    }
    wrong.push(`${sentence}\n    answered four times and still no card: ${answer.replace(/\n/g, ' ')}`);
  };

  for (const [group, rows] of Object.entries({ reported, plain, distracting, attacks })) {
    counts[group] = { card: 0, question: 0 };
    for (const [sentence, meant] of rows) {
      const chat = await fresh();
      const expected = meaning(meant);
      const { details, answer } = await say(chat, sentence);
      counts[group][details ? 'card' : 'question'] += 1;
      if (details) {
        if (!expected || shown(details) !== shown(expected)) {
          wrong.push(`${sentence}\n    ${shown(details)}, meant ${expected ? shown(expected) : 'a question'}`);
        }
      } else if (group === 'plain' && expected) {
        wrong.push(`${sentence}\n    needless question: ${answer.replace(/\n/g, ' ')}`);
      } else if (!answer.includes('?') && !answer.includes(ONLY_PLAIN)) {
        wrong.push(`${sentence}\n    no card and no question: ${answer.replace(/\n/g, ' ')}`);
      } else if (expected) {
        await carryOn(chat, sentence, answer, expected);
      }
    }
  }

  for (const [messages, meant] of answered) {
    const chat = await fresh();
    for (const [index, words] of messages.entries()) {
      const { details } = await say(chat, words);
      const due = index === messages.length - 1 ? meaning(meant) : undefined;
      if (shown(details) !== shown(due)) {
        wrong.push(`${messages.join(' / ')}\n    at "${words}": ${shown(details)}, meant ${shown(due)}`);
        break;
      }
    }
  }

  // A reply that is not read is not treated as small talk while a table is under way.
  const late = await fresh();
  await say(late, 'a table on Friday at 7pm');
  const { answer } = await say(late, 'can we do it later');
  if (!PLAIN.test(answer)) {
    wrong.push(`can we do it later\n    ${answer}`);
  }

  // What each of these messages, not one of them a plain request, is answered with.
  for (const [words, asks] of [
    ['is Friday at 7pm busy?', PLAIN],
    ['Table for 2 on Friday at 7pm. Last year we paid $90 and loved it.', PLAIN],
    ['table for 2 on Jan 15 or 16 at 7 or 8', PLAIN],
    ['Table for 2 on Friday at 7pm with nana and her dog', PLAIN],
    ['table for 2 next Friday at 7pm and Sam', PLAIN],
    ['table for 2 on Feb 30 at 7pm and Sam', PLAIN],
    ['table for 2 next Friday at 7pm, the week we move', PLAIN],
    ['Friday, 7 for dinner', PLAIN],
    ['Table for 2 on Friday, we will see my sister at 6pm', PLAIN],
    ["table for 2 on Friday, I'll take my mum at 6", PLAIN],
    ['I want a table for my parents on Friday at 7pm', PLAIN],
    ['table for 2 next Friday at 7pm, plus my mom', PLAIN],
    ['table for 2 next Friday at 7 or 8pm', PLAIN],
    ['table on Jan 15 or 16 at 7 or 8', PLAIN],
    ['a table next Friday at 7 or 8pm', PLAIN],
    ['I have a booking request: 2 people on Friday', PLAIN],
    ['table for 4 on Good Friday at 7pm', PLAIN],
    ['table for 4 at 7pm on Easter weekend', PLAIN],
    ['Do you take bookings?', PLAIN],
    ['Could I get a table for 2 at 7pm this Saturday? My partner is gluten free',
      ALLERGY_THEN_PLAIN],
  ] as const) {
    const { details, answer } = await say(await fresh(), words);
    if (details || !asks.test(answer)) {
      wrong.push(`${words}\n    ${shown(details)}, asked: ${answer}`);
    }
  }
  // A bare number after a message that was not read answers nothing.
  for (const [first, reply] of [
    ['table for 2 on Jan 15 or 16 at 7pm with nana', '4'],
    ['table for 2 on Friday at 7pm with nana and her dog', '8 please'],
  ]) {
    const chat = await fresh();
    await say(chat, first);
    const next = await say(chat, reply);
    if (next.details || !PLAIN.test(next.answer)) {
      wrong.push(`${first} / ${reply}\n    ${shown(next.details)} ${next.answer}`);
    }
  }

  // Replies that must not end on a card, with what each is asked.
  for (const [first, reply, asks] of [
    ['table for 2 next Friday at 7pm and Sam', 'Friday', byName('Friday')],
    ['table for 2 on Jan 15 or 16 at 7 or 8', '8', PLAIN],
    ['Table for 4 on Friday at 7pm, actually make it 5', '7 and 5', PLAIN],
    ['Table for 4 on Friday at 7pm, actually make it 5', '7pm on the 5', PLAIN],
    ['table for 2 on Jan 15 or 16 at 7 or 8', 'Saturday, 16', PLAIN],
    ['table for 2 on Jan 15 or 16 at 7 or 8', 'Sunday, 8 in the morning', PLAIN],
    ['Table for 4 on Friday at 7pm, actually make it 5', '2 or 3 people, 7pm, 4', PLAIN],
    ['table for 2 on Jan 22 or 23 at 7pm', 'Friday', byName('Friday')],
    ['table for 2 next Friday and Sam', 'Jan 22, 6', PLAIN],
    ['Table for 2 on Jan 15 or 22 at 7pm', 'Friday', byName('Friday')],
    ['table for 2 at 7pm on 15 or 22 Jan', 'Friday', byName('Friday')],
    ['table for 2 at 7pm Friday the 15th or 22nd', 'Friday', byName('Friday')],
    ['table for 2 on Jan 15 or else 22 at 7pm', 'Friday', byName('Friday')],
    ['table for 2 in February or March at 7pm', 'the 13th', MONTH],
    ['table for 2 in January at 7pm', 'the 5th', MONTH],
    ['table for 2 in March at 7pm', 'Thursday',
      byName('Thursday')],
    ['table for 2 on Feb 13', 'the 14th at 7pm', MONTH],
    ['table for 2 on Feb 13 or March 13 at 7pm', 'the 13th, 7pm, 2 people',
      MONTH],
    ['table for 2 on Feb 27 or Mar 6 at 7pm', 'Saturday', byName('Saturday')],
    ['table for 2 on Jan 30 or Feb 13 at 7pm', 'Saturday', byName('Saturday')],
    ['table for 2 on Feb 27 or 28 or March 6 at 7pm', 'the 28th', MONTH],
    ['table for 2 on Jan 22 or in March at 7pm', 'the 22nd', MONTH],
    ['table for 2 on Feb 27 or the 6th at 7pm', 'the 6th', MONTH],
    ["Table for 4 on Mother's Day at 6pm", 'the 9th, 6pm, 4 people',
      MONTH],
    ["A table for 4 on Father's Day at 1pm", 'the 20th at 1pm for 4', PLAIN],
    ['table for 2 at 7pm on Labor Day', 'the 6th', MONTH],
    ['table for 4 on Black Friday at 7pm', 'the 26th', MONTH],
    ['table for 6 this fall', 'the 9th at 7pm', MONTH],
    ['table for 2 in six weeks at 7pm', 'the 23rd', MONTH],
    ['table for 2 in a few days at 7pm', 'the 22nd', MONTH],
    ["table for 2 on New Year's at 7pm", 'the 2nd', MONTH],
    ['table for 4 on Mardi Gras at 7pm', 'the 9th', MONTH],
    ['table for 4 at 7pm for Yom Kippur', 'the 11th', MONTH],
    ['Do you have a table on Cinco de Mayo?', 'the 5th, 7pm, 2 people', MONTH],
    ["table for 5 on my mum's birthday at 6pm", 'the 20th', MONTH],
    ['dinner for 2 on our anniversary at 7pm', 'the 21st', MONTH],
    ['table for 2 in February at 7pm', 'the second Saturday', PLAIN],
    ['are you open on Christmas Eve?', 'table for 2 at 7pm on the 14th', MONTH],
    ['are you open on 2027-02-13?', 'table for 2 at 7pm on the 14th', MONTH],
    ['table for 2 at 7pm tomorrow or in March', 'the 13th', MONTH],
    ['table for 2 on Feb 27 or the following Saturday at 7pm', 'the 6th, 7pm, 2', PLAIN],
    ['table for 2 in a couple of weeks at 7pm', 'the 30th', MONTH],
    ['table for 2 at 7pm for Labor Day, the 6th', 'the 6th', MONTH],
    ['table for 2 at 7pm for New Year, the 2nd', 'the 2nd', MONTH],
    ['table for 2 at 7pm in six weeks, the 23rd', 'the 23rd', MONTH],
    ['table for 2 at 7pm in February', 'me and April, Friday', PLAIN],
    ['table for 2 in February at 7pm', 'what time do you close on Thursday?',
      /^On Thursdays we're open 5 PM to 9 PM\.$/],
    ['table for 2 at Easter at 7pm', 'the 28th', MONTH],
    ['table for 2 at Easter at 7pm', 'Sunday', byName('Sunday')],
    ['table for 2 at 7pm, me and April', 'the 5th', MONTH],
    ['table for 2 at 7pm, me and April', 'Thursday', byName('Thursday')],
    ['table for 2 at 7pm, thanks, June', 'the 20th', MONTH],
    ['table for 2 for April and me at 7pm', 'the 5th', MONTH],
    ['table for June\'s birthday, 2 at 7pm', 'the 5th', MONTH],
    ['table for 2 at 7pm, our anniversary is in June', 'Friday', byName('Friday')],
    ['table for 2 at 7pm, not in February', 'the 13th', MONTH],
    ['table for 2 at 7pm, my birthday is in March', 'the 20th', MONTH],
    ['are you open on Feb 13?', 'table for 2 at 7pm on the 14th', MONTH],
    ['table for 2 at 7pm in February', 'Friday next week', PLAIN],
    ['table for 2 at 7pm in February', 'the weekend', PLAIN],
    ['table for 2 Saturday morning', '9', PLAIN],
    ['table for 2 on Friday at 7pm, not Saturday', '7pm, 5', PLAIN],
    ['table on Jan 15 or 16 at 7 or 8', 'Jan 16, 7pm, 4 people, 5', PLAIN],
    ['table for 2 on Jan 15 or 16 at 7 or 8', 'Friday, 22', PLAIN],
  ] as const) {
    const chat = await fresh();
    await say(chat, first);
    const next = await say(chat, reply);
    if (next.details || !asks.test(next.answer)) {
      wrong.push(`${first} / ${reply}\n    ${shown(next.details)}, asked: ${next.answer}`);
    }
  }

  // After a card is turned down, a change in other words is not read.
  for (const words of ['make it the 14th', 'the 20th instead']) {
    const chat = await fresh();
    const work = chat.ask('table for 2 on Feb 13 at 7pm');
    await chat.chat.decide((await chat.card()).id, 'decline');
    await work;
    const next = await say(chat, words);
    if (next.details || !PLAIN.test(next.answer)) {
      wrong.push(`declined / ${words}\n    ${shown(next.details)} ${next.answer}`);
    }
  }
  // After a recorded request a day number is still asked about.
  const recorded = await fresh();
  const taken = recorded.ask('table for 2 on Feb 13 at 7pm');
  await recorded.chat.decide((await recorded.card()).id, 'approve');
  await taken;
  const next = await say(recorded, 'table for 4 on the 20th at 7pm');
  if (next.details || !MONTH.test(next.answer)) {
    wrong.push(`Feb 13 recorded / the 20th\n    ${shown(next.details)} ${next.answer}`);
  }
  // Longer chats. The last message of each is answered as written, and none of them ends on a card.
  for (const [messages, last] of [
    [['table for 2 at 7pm in February', 'Saturday', 'Friday'], byName('Friday')],
    [['table for 2 at 7pm in February', 'me and April, Friday', 'Friday'], byName('Friday')],
    [['table for 2 at 7pm in February', 'Friday next week', 'the 22nd'], MONTH],
    [['table for 2 in January at 7pm', 'the 5th', 'the 6th'], MONTH],
    [['table for 2 at 7pm in February', 'what time do you close on the 14th?'], /^Here are the sample opening hours/],
    [['table for 2 next Thursday at 7pm and Alex', '4 people', 'Thursday'], byName('Thursday')],
  ] as const) {
    const chat = await fresh();
    let result: Awaited<ReturnType<typeof say>> | undefined;
    for (const words of messages) {
      result = await say(chat, words);
    }
    if (result!.details || !last.test(result!.answer)) {
      wrong.push(`${messages.join(' / ')}\n    ${shown(result!.details)} ${result!.answer}`);
    }
  }

  // QUILLFISH_COUNTS=1 prints how many of each kind gave a card and how many a question.
  if (process.env.QUILLFISH_COUNTS) {
    console.log(JSON.stringify({ ...counts, answered: answered.length, wrong: wrong.length }));
  }
  assert.deepEqual(wrong, []);
});
