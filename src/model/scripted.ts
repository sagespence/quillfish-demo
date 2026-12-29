// A local model stand-in that uses the same tool catalog and conversation as live mode.
// What is known about a table is read back from the messages on every call, so a cleared chat also clears it.
// Beside that it keeps when each message was first read and the short replies of this conversation's answers.
// The server checks every request again.
// understand.ts holds the list of what is read about a table, table.ts decides what to ask, answers.ts holds the list
// for menu questions and words what comes back.
import type { ChatMessage, ChatRequest, ChatResponse, ProviderSession, ToolCall } from '@tensorpass/aiconnect';
import { diets, largestParty, serviceTimes, weekdays } from '../../server/data.ts';
import { LOOKUP_TOOL, RESERVATION_TOOL } from '../../shared/reservations.ts';
import { calendarDate, dateLabel, restaurantTime, timeLabel } from '../../shared/restaurantTime.ts';
import type { RestaurantTime } from '../../shared/restaurantTime.ts';
import type { OffersReplies } from '../chat/next.ts';
import { aboutThePlace, onlyAbout, parsed, readResult, resultText, thingAsked } from './answers.ts';
import { advance, dayChips, reminder, settled } from './table.ts';
import type { Draft, Said, Step } from './table.ts';
import {
  addDays, answerTo, clean, hear, monthDay, monthName, monthNames, nextWeekday, numberNames, weekdayName,
} from './understand.ts';
import type { Missing } from './understand.ts';

export const scriptedLabel = 'Scripted demo. These answers come from a fixed script, not an AI model.';
export const scriptedModelName = 'Quillfish fixed script';

const MAX_RECORDED = 3;
const help = 'I can show the menu or opening hours, or request a demonstration table.';
export const unknownAnswer = `I do not have that information about Quillfish. ${help}`;
const allergens = 'I can\'t confirm allergens or gluten-free dishes. The sample menu lists only the main ingredients.';

const topics = {
  table: /\b(table|book|bookings?|booked|reserv\w*|dinner)\b/,
  hours: /\b(hours?|open|opens|opening|close|closes|closed|closing|what time|how late|how early|when)\b/,
  menu: /\b(vegans?|vegetarians?|veggie|meat|meatless|plant.based|expensive|cheap\w*|pricey|fish|seafood|shellfish|menu|catch|dish\w*|food|eat|serve|dietary|desserts?|sweet|prices?|cost|how much|mackerel|leeks?|mussels?|trout|halloumi|cocoa)\b/,
  allergy: /\b(allerg\w*|gluten|nuts?|peanuts?|hazelnuts?|eggs?|sesame|soy|wheat|milk|dairy|lactose|c?oeliacs?|celiacs?)\b/,
  elsewhere: /\b(parking|park|address|where|location|directions|phone|number|call|email|dogs?|pets?|high ?chairs?|wheelchair|accessib\w*|delivery|deliver|take ?out|takeaway|dress code|wi-?fi|wine|beer|drinks?|cocktails?|bar|private|events?|gift|payment|patio|outdoors?|outside|corkage|tip)\b/,
  cancel: /^(never ?mind|cancel|forget (?:it|that)|no thanks|don't bother)$/,
};

// A count of people, and any other word or number that may be about a table.
const counted = /\b(people|guests|of us|party of|just me)\b/;
// "May" is left out, being mostly not the month. A date with it has a number.
const aboutATable = new RegExp(`\\d|${counted.source}|\\b(?:${numberNames.join('|')}|today|tonight|tomorrow|noon|next|` +
  `week|weekend|${weekdayName}|${monthName.replace('may|', '')})\\b`);

// Input: today. Output: the one thing said to a message that was not read. Its example is on the list, names the
// next day after today that serves at 7 PM, and so can be sent back as it stands.
function plainRequest(today: string): string {
  let date = addDays(today, 1);
  while (!serviceTimes(date).includes('19:00')) {
    date = addDays(date, 1);
  }
  const day = calendarDate(date);
  return 'This demo script only reads plain requests. Please send the day, time and number of people together, ' +
    `like: ${weekdays[day.getUTCDay()]} ${monthNames[day.getUTCMonth()]} ${day.getUTCDate()}, 7 PM, 4 people.`;
}

// Input: a message that is not about a table or the menu, in small letters. Output: the answer to it.
function answerElse(words: string): string {
  const note = aboutThePlace(words);
  if (note) {
    return note;
  }
  if (/\b(address|where(?:'s| are| is)|located|location|directions|phone|number|call|email)\b/.test(words)) {
    return `Quillfish is a made-up restaurant, so it has no real address or phone number. ${help}`;
  }
  if (/\b(bot|robot|ai|human|real person|who are you|what are you)\b/.test(words)) {
    return `I'm a fixed script, not an AI model or a person. ${help}`;
  }
  if (/^(hi|hello|hey|good (?:morning|afternoon|evening))\b/.test(words)) {
    return `Hello. ${help}`;
  }
  if (/\b(thanks|thank you|cheers|great|awesome)\b/.test(words)) {
    return 'You\'re welcome.';
  }
  if (/\b(help|what can you do|what can i)\b/.test(words)) {
    return `I can show the menu, the vegetarian and vegan dishes, and the opening hours, and take a ` +
      `demonstration table request for 1 to ${largestParty} people.`;
  }
  return unknownAnswer;
}

// Input: the topic and the visitor's message. Output: the lookup for it. The server knows no diet that is both fish and
// shellfish, so "seafood" looks up the whole menu and the answer picks from it.
function lookup(topic: 'menu' | 'hours', text: string): Omit<ToolCall, 'id'> {
  const dietary = topic === 'menu' ? diets.find((diet) => diet === thingAsked(text)) : undefined;
  return { name: LOOKUP_TOOL, arguments: { topic, ...(dietary && { dietary }) } };
}

// Input: what the script had to say to the last message, what is known since, and what the page shows for it. Output:
// the question that a bare number or a month now answers. There is none unless the page shows the whole of an answer
// that asks. The answer of a lookup ends in its reminder, so with that all of it is shown.
function nowAsked(step: Step, draft: Draft, shown: string, now: RestaurantTime): Missing | undefined {
  const whole = 'call' in step ? reminder(draft, now)?.say : step.say;
  return whole && shown.includes(whole) ? draft.asked : undefined;
}

// Input: what was known, the visitor's words, the time now, requests already recorded in this chat and the question
// on the page. Output: what to do next and what is now known.
function respond(
  draft: Draft, text: string, now: RestaurantTime, recorded: number, onPage: Missing | undefined,
): Step {
  const words = clean(text);
  const say = (line: string, next: Draft, replies?: string[]): Step => ({ draft: next, say: line, replies });
  // An answer to something else leaves what is held and leads back to the open question.
  const aside = (line: string): Step => {
    const back = reminder(draft, now);
    return say(back ? `${line}\n\n${back.say}` : line, { ...draft, note: undefined }, back?.replies);
  };
  if (topics.cancel.test(words)) {
    return say(draft.asked ? 'No problem. Nothing was requested.' :
      'Requests here are demonstrations, so there is no booking to cancel.', { dayNamed: draft.dayNamed });
  }
  const heard = onPage && answerTo(text, onPage) || hear(text, now.date);
  const underWay = Boolean(draft.asked || draft.date || draft.day || draft.time || draft.partySize);
  // What a message that was not read leaves: nothing held, and no weekday taken by itself from here on.
  const dropped: Draft = { dayNamed: true };

  const allergy = topics.allergy.test(words);
  const call = allergy ? undefined : topics.hours.test(words) ? lookup('hours', text) :
    topics.menu.test(words) ? lookup('menu', text) : undefined;
  if (allergy || call) {
    const pure = Boolean(onlyAbout(text));
    const note = !pure && (underWay || topics.table.test(words) || counted.test(words)) ?
      plainRequest(now.date) : undefined;
    const next = pure ? { ...draft, note } : { ...dropped, note };
    if (call) {
      return { draft: next, call };
    }
    return pure ? aside(allergens) : say(note ? `${allergens}\n\n${note}` : allergens, next);
  }

  if (heard.unread) {
    const holds = aboutATable.test(words) || topics.table.test(words);
    if (!underWay && !holds) {
      return say(answerElse(words), dropped);
    }
    // With a table under way, a question about something else is answered first.
    const elsewhere = underWay && (topics.elsewhere.test(words) || !holds && text.trim().endsWith('?'));
    return say([elsewhere && answerElse(words), plainRequest(now.date)].filter(Boolean).join('\n\n'), dropped);
  }

  const detail = Object.keys(heard).length > 0;
  if (!detail && !topics.table.test(words)) {
    return aside(answerElse(words));
  }
  if (recorded >= MAX_RECORDED) {
    return say(`You've made all ${MAX_RECORDED} demonstration requests this visit allows. ` +
      'I can still show the menu or opening hours.', {});
  }
  // "I'd like a table" with nothing else starts again, unless a question is waiting.
  const next: Draft = detail || draft.asked ? { ...draft, note: undefined, asked: undefined } :
    { dayNamed: draft.dayNamed };
  // Asks for the day again, holding the time and count.
  const askDay = (line: string) =>
    say(line, { ...next, date: undefined, day: undefined, asked: 'date' }, dayChips(now));
  // Asking for a table again, after a card, does not take that card's time.
  if (!draft.asked && topics.table.test(words)) {
    next.time = undefined;
  }
  if (heard.time) {
    next.time = heard.time;
    next.assumed = heard.assumedEvening;
  }
  next.partySize = heard.partySize ?? next.partySize;
  // "Tonight" and an hour before dinner do not go together, so the time is asked for.
  if (heard.tonight && next.time && next.time < '17:00') {
    next.time = undefined;
  }
  if (heard.date || heard.badDate || heard.day !== undefined || heard.weekday !== undefined) {
    next.date = heard.date;
    next.day = heard.day;
    next.dayNamed = true;
  }
  let missing = heard.badDate;
  if (heard.month) {
    next.date = monthDay(heard.month, draft.day!, now.date);
    next.day = undefined;
    missing = !next.date;
  }
  if (missing) {
    return askDay('I couldn\'t find that date on the calendar. What month and day would you like?');
  }
  if (heard.weekday !== undefined) {
    const name = weekdays[heard.weekday];
    if (heard.date) {
      return askDay(`${dateLabel(heard.date)} is not a ${name}. What month and day would you like?`);
    }
    // A weekday alone is the coming one only as the first word about a day, and not when it is today.
    const coming = nextWeekday(now.date, heard.weekday);
    if (draft.dayNamed || coming === now.date) {
      return askDay(`What month and day do you mean by ${name}?`);
    }
    next.date = coming;
  }
  if (next.day !== undefined) {
    return say('Which month?', { ...next, asked: 'month' });
  }
  const step = advance(next, now);
  if ('call' in step && heard.assumedEvening) {
    step.preface = `I read that as ${timeLabel(step.draft.time!)}.`;
  }
  return step;
}

function pause(ms: number, signal: AbortSignal | undefined) {
  signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export function scriptedSession(delayMs = 55, clock = Date.now): ProviderSession & OffersReplies {
  let sequence = 0;
  // When each message was first read, so that "tomorrow" keeps meaning the same day after midnight. It is held
  // by the message itself, so it goes when the conversation that holds the message goes.
  const heardAt = new WeakMap<ChatMessage, number>();
  // The short replies that go with each answer, found again by the answer's own words.
  const offered = new Map<string, readonly string[]>();
  // The first question of the conversation now being answered. Another one means the earlier chat is over.
  let opening: ChatMessage | undefined;

  // Read the conversation so far and work out what to do about its last message.
  function follow(messages: readonly ChatMessage[]) {
    let draft: Draft = {};
    let step: Step | undefined;
    let question = '';
    let now = restaurantTime(new Date(clock()));
    let args: Record<string, unknown> = {};
    const receipts = new Set<string>();
    let onPage: Missing | undefined;
    const first = messages.find((message) => message.role === 'user');
    if (first !== opening) {
      opening = first;
      offered.clear();
    }
    messages.forEach((message) => {
      if (message.role === 'user' && typeof message.content === 'string') {
        const at = heardAt.get(message) ?? clock();
        heardAt.set(message, at);
        question = message.content;
        now = restaurantTime(new Date(at));
        step = respond(draft, question, now, receipts.size, onPage);
        draft = step.draft;
        onPage = undefined;
      } else if (message.role === 'assistant') {
        args = message.toolCalls?.at(-1)?.arguments as Record<string, unknown> ?? args;
        if (step && !message.toolCalls?.length) {
          onPage = nowAsked(step, draft, String(message.content), now);
        }
      } else if (message.role === 'tool' && message.name === RESERVATION_TOOL) {
        const text = resultText(message);
        const data = parsed(text);
        if (data && 'proposalId' in data) {
          receipts.add(data.id);
        }
        draft = settled(draft, data);
      }
    });
    return { draft, step, question, args, now: restaurantTime(new Date(clock())) };
  }

  return {
    providerId: 'scripted',
    model: scriptedModelName,
    replies: (answer) => offered.get(answer) ?? offered.get(answer.split('\n\n').at(-1) ?? '') ?? [],
    async chat({ messages, tools, onText, signal }: ChatRequest): Promise<ChatResponse> {
      const last = messages.at(-1);
      const { draft, step, question, args, now } = follow(messages);
      let answer: Said = { say: unknownAnswer };
      let preface = '';
      if (last?.role === 'tool') {
        answer = readResult(last, args, question, draft, now);
      } else if (step && 'say' in step) {
        answer = step;
      } else if (step && tools?.some((tool) => tool.name === step.call.name)) {
        preface = step.preface ?? '';
        if (preface) {
          onText?.(preface);
        }
        return {
          model: scriptedModelName,
          finishReason: 'toolCalls',
          message: { role: 'assistant', content: preface, toolCalls: [{ ...step.call, id: `script-${++sequence}` }] },
        };
      }
      const text = answer.say;
      offered.set(text, answer.replies ?? []);
      for (const piece of text.match(/\S+\s*/g) ?? []) {
        if (delayMs > 0) {
          await pause(delayMs, signal);
        }
        signal?.throwIfAborted();
        onText?.(piece);
      }
      return { model: scriptedModelName, finishReason: 'stop', message: { role: 'assistant', content: text } };
    },
  };
}
