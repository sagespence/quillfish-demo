// The mounted site in headless Chrome: the demo and the live build, built afresh, with real clicks, the real
// form and the browser's own history. These are the cases that fail when the parts are not wired together.
// On a machine with no Chrome or Chromium they are skipped, with the reason.
import assert from 'node:assert/strict';
import { after, before } from 'node:test';
import { dateLabel, restaurantTime, timeLabel } from '../shared/restaurantTime.ts';
import { bookableDays } from '../src/ui/serviceClock.ts';
import { browser, builtSite, noChrome, playGateway } from './browser.ts';
import type { Browser } from './browser.ts';
import { caseTest } from './cases.ts';

let demo: Awaited<ReturnType<typeof builtSite>>;
before(async () => { demo = noChrome ? demo : await builtSite('demo'); });
after(async () => { await demo?.close(); });

async function inChrome(check: (page: Browser) => Promise<void>) {
  const page = await browser();
  try {
    await check(page);
    assert.deepEqual(page.errors, [], 'no errors thrown in the page');
  } finally {
    await page.close();
  }
}

type Card = { date: string; time: string; party: string; status: string };
const cards = `[...document.querySelectorAll('.approval-card')].map((card) => ({
  date: card.querySelector('time').getAttribute('datetime'),
  time: card.querySelectorAll('dd')[1].textContent, party: card.querySelectorAll('dd')[2].textContent,
  status: card.querySelector('.card-status')?.textContent ?? 'pending' }))`;
// True once there are this many cards and the last one can still be answered.
const waitingCard = (count: number) => `document.querySelectorAll('.approval-card').length === ${count} &&
  [...document.querySelectorAll('.approval-card')].at(-1).querySelector('button:not(:disabled)')`;
const sentence = (party: number, date: string, time: string) =>
  `I'd like a table for ${party} on ${dateLabel(date)} at ${timeLabel(time)}`;

caseTest('G-8', 0, async () => {
  await inChrome(async (page) => {
    // Two days that are not today, so that no time on them can pass while the case runs.
    const days = bookableDays(new Date()).filter((day) => day.date !== restaurantTime(new Date()).date);
    const [first, second] = [days[1], days[2]];
    const fill = async (day: typeof first, time: string, party: number) => {
      await page.select('.field-day select', day.date);
      await page.select('.booking label:nth-of-type(2) select', time);
      await page.select('.booking label:nth-of-type(3) select', String(party));
      await page.click('.booking form button', 'Request this table');
    };
    await page.open(`${demo.origin}/book`);
    assert.equal(await page.run('document.querySelector("meta[name=robots]")?.content'), 'noindex');
    assert.equal(await page.run('document.querySelector(".chat-panel")'), null, 'the chat starts closed');
    assert.equal(await page.run('document.querySelector(".free-note")'), null, 'the demo says nothing of free answers');
    await fill(first, first.times.at(-1)!, 5);
    await page.until(waitingCard(1), 'the card for the chosen table');
    assert.deepEqual(await page.run<Card[]>(cards),
      [{ date: first.date, time: timeLabel(first.times.at(-1)!), party: '5', status: 'pending' }]);
    assert.equal(await page.run('document.querySelector(".question").lastChild.textContent'),
      sentence(5, first.date, first.times.at(-1)!), 'the form sends the calendar date');

    // While that card waits, a second request from the form is held, shown, and then sent by itself.
    await page.click('.chat-close');
    await page.until('!document.querySelector(".chat-panel")', 'the closed chat');
    await fill(second, second.times[0], 3);
    await page.until('document.querySelector(".chat-waiting")', 'the held request');
    assert.match(await page.run('document.querySelector(".chat-waiting").textContent'), /after you approve or decline/);
    assert.equal(await page.run('document.querySelectorAll(".question").length'), 1, 'not sent while the card waits');
    await page.click('.card-controls button', 'Decline');
    await page.until(waitingCard(2), 'the held request sent without another click, and its card');
    assert.deepEqual((await page.run<Card[]>(cards))[1],
      { date: second.date, time: timeLabel(second.times[0]), party: '3', status: 'pending' });
    assert.equal(await page.run('document.querySelector(".chat-waiting")'), null);
    await page.click('.chat-send', 'Stop');
  });
}, { skip: noChrome });

caseTest('G-9', 0, async () => {
  await inChrome(async (page) => {
    const day = bookableDays(new Date()).filter((item) => item.date !== restaurantTime(new Date()).date)[1];
    const closed = '!document.querySelector(".chat-panel")';
    const sign = 'document.querySelector(".waiting-sign button")';
    await page.open(`${demo.origin}/menu`);
    await page.click('.masthead .button-line');
    await page.until('document.querySelector(".chat-panel")', 'the chat the button opens');
    await page.say(`a table for 2 on ${dateLabel(day.date)} at ${timeLabel(day.times[0])}`);
    await page.until(waitingCard(1), 'the card');
    assert.equal(await page.run(sign), null, 'no sign beside the open chat');

    // Back closes the chat and stays on the page; the sign says a card waits, on every page.
    await page.history(-1);
    await page.until(closed, 'Back closes the chat');
    assert.equal(await page.run('location.pathname'), '/menu');
    await page.until(sign, 'the waiting sign');
    await page.click('a[href="/hours"]');
    await page.until('location.pathname === "/hours"', 'the hours page');
    await page.until(sign, 'the sign on the next page');
    await page.click('.waiting-sign button', 'Review it');
    await page.until(waitingCard(1), 'the same card, still waiting');
    assert.equal(await page.run('document.activeElement.classList.contains("approval-card")'), true);
    await page.history(-1);
    await page.until(closed, 'Back again');
    await page.history(1);
    await page.until(waitingCard(1), 'Forward shows the chat and the card again');
    await page.click('.card-controls button', 'Decline');
    await page.until('document.querySelector(".card-status")?.textContent === "Declined"', 'the choice taken');
    await page.click('.chat-close');
    await page.until(closed, 'the closed chat');
    assert.equal(await page.run('location.pathname'), '/hours');
    assert.equal(await page.run(sign), null, 'the sign has gone with the card');
  });
}, { skip: noChrome });

caseTest('G-11', 0, async () => {
  const siteKey = 'quillfish-test-site-key';
  const live = await builtSite('production', { VITE_TENSORPASS_SITE_KEY: siteKey });
  try {
    await inChrome(async (page) => {
      // Headless Chrome says so in its name, and the SDK gives such a browser no free answer.
      await page.send('Network.setUserAgentOverride', {
        userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
        userAgentMetadata: { brands: [{ brand: 'Chromium', version: '140' }], platform: 'macOS', platformVersion: '15',
          architecture: 'arm', model: '', mobile: false },
      });
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__blocked = [];
        addEventListener('securitypolicyviolation', (event) => window.__blocked.push(event.blockedURI));
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });` });
      const { asked, play } = playGateway(page);
      await page.send('Fetch.enable',
        { patterns: [{ urlPattern: 'https://plan.tensorpass.app/*' }, { urlPattern: 'https://openrouter.ai/*' }] });
      const note = 'document.querySelector(".free-note")?.textContent ?? ""';
      const says = (words: string) => page.until(`(${note}).includes(${JSON.stringify(words)})`, words);
      const openChat = async () => {
        await page.open(`${live.origin}/menu`);
        // Loading the same address again keeps the history step of an open chat, so it may be open already.
        if (!await page.run<boolean>('Boolean(document.querySelector(".chat-panel"))')) {
          await page.click('.masthead .button-line');
        }
        await page.until('document.querySelector(".chat-panel")', 'the chat');
      };
      const ask = async (question: string, answer: string) => {
        await page.say(question);
        await page.until(`document.body.innerText.includes(${JSON.stringify(answer)})`, answer);
      };

      await openChat();
      await says('TensorPass gives up to 3 free answers in 24 hours.');
      await says('One question can use more than one, and sometimes none are available.');
      await says('Questions go to AI services that may train on them, so leave out personal details.');
      await says('Table requests here are simulated.');
      await says('You can connect your own AI instead.');
      assert.ok(!(await page.run<string>(note)).includes('answers your first questions for free'));
      assert.equal(await page.run('document.querySelector(".free-note button")?.textContent'), 'Connect your AI');
      await ask('Hello', 'Stand-in answer, 2 to go.');
      await says('2 free answers left on this site');
      await ask('And again', 'Stand-in answer, 1 to go.');
      await says('1 free answer left on this site');
      await ask('Once more', 'Stand-in answer, 0 to go.');
      await says('You have used the free answers of this site.');
      await page.until('document.querySelector(".connect-area button") && !document.querySelector("#question")',
        'the connect button in place of the chat box');
      assert.ok(asked.some(({ path, body }) => path === '/_plan/free/challenge' && body.includes(siteKey)));
      // The next page of the site knows without asking.
      await openChat();
      await says('You have used the free answers of this site.');

      // Paused for the day: the first question is refused, and the chat says what to do.
      play.busy = true;
      await page.run('localStorage.clear()');
      await openChat();
      await page.say('Hello');
      await says('Free answers are paused on this site for today.');
      await page.until('document.body.innerText.includes("That question was not answered")', 'the refusal in the chat');
      assert.ok(!await page.run<boolean>('document.body.innerText.includes("You can ask again")'));

      // Signed in, nothing of the sort is shown.
      await page.run(`localStorage.setItem('aiconnect:web-account',
        JSON.stringify({ account: 'openrouter', key: 'a-test-value-not-a-key' }))`);
      await openChat();
      await page.until('document.querySelector("#question")', 'the chat box, signed in');
      assert.equal(await page.run('document.querySelector(".free-note")'), null);
      // Zod, inside the SDK, tries eval once and catches the refusal; the browser reports it all the same.
      // Nothing else may be blocked: every request of the free answers got through the policy.
      assert.deepEqual((await page.run<string[]>('window.__blocked')).filter((what) => what !== 'eval'), [],
        'the content policy blocks nothing but that try');
    });
  } finally {
    await live.close();
  }
}, { skip: noChrome });
