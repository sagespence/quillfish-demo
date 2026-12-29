// Puts what the server or the site's own notes say into an answer that fits the question.
import type { ChatMessage } from '@tensorpass/aiconnect';
import { isToolError } from '@tensorpass/aiconnect';
import { catchOfDay, houseNotes, menu } from '../../server/data.ts';
import type { DishName } from '../../server/data.ts';
import { RESERVATION_TOOL } from '../../shared/reservations.ts';
import type { RecordedRequest } from '../../shared/reservations.ts';
import { calendarDate, dateLabel, timeLabel } from '../../shared/restaurantTime.ts';
import type { RestaurantTime } from '../../shared/restaurantTime.ts';
import { explainRefusal, lookupFailed, noRequestMade, refusal, requestUnconfirmed } from '../chat/words.ts';
import type { ReservationIssue } from '../chat/words.ts';
import { reminder, timeChips, weekday } from './table.ts';
import type { Draft, Said } from './table.ts';
import { addDays, clean, monthDay, monthName, monthNumber, nextWeekday, weekdayName, weekdayNumber } from './understand.ts';

type LookupResult = {
  topic: 'menu' | 'hours';
  items?: { name: string; description: string; price: number }[];
  hours?: { day: string; hours: string }[];
  timeLabel?: string;
  message?: string;
};
export type ScriptResult = LookupResult | RecordedRequest | ReservationIssue;

// The page's own words about the sample restaurant, when the question is about the place.
export function aboutThePlace(words: string): string | undefined {
  const [grill, room] = houseNotes;
  if (/\b(grill(?:ed)?|embers?|cooked|fire)\b/.test(words)) {
    return grill.text;
  }
  if (/\b(room|view|water|inside|space|atmosphere|how big|cosy|cozy)\b/.test(words)) {
    return room.text;
  }
  if (/\b(about (?:the )?(?:place|restaurant|quillfish|you)|what is quillfish|what's quillfish)\b/.test(words)) {
    return `Quillfish is a made-up harbour grill. ${room.text} ${grill.text}`;
  }
}

// Input: a tool message. Output: the text the server sent, whether or not the guard wrapped it in tags.
export function resultText(message: ChatMessage): string {
  const content = typeof message.content === 'string' ? message.content : '';
  // The guard presents each text result inside tags with the same per-conversation salt.
  return /^<tool-result-([0-9a-f]{12})>\n([\s\S]*)\n<\/tool-result-\1>$/.exec(content)?.[2] ?? content;
}

export function parsed(text: string): ScriptResult | undefined {
  try {
    return JSON.parse(isToolError(text) ? text.slice('Tool error: '.length) : text);
  } catch {
    return undefined;
  }
}

function plainError(name: string, text: string): string {
  if (name !== RESERVATION_TOOL) {
    return lookupFailed;
  }
  if (text.startsWith('the visitor declined this action')) {
    return noRequestMade;
  }
  if (text.startsWith('the visitor did not answer the approval card')) {
    return refusal('approval_expired').message;
  }
  return requestUnconfirmed;
}

// Input: an hours question in small letters and today. Output: the one day it names, or both days of a weekend. Nothing
// when it names no day, more than one, or one that is not read here, and then the whole week is said. Hours are weekly,
// so a weekday is enough, and nothing is asked. These dates never reach a table request.
function daysAsked(words: string, today: string): string[] {
  const named = new Set<string | undefined>();
  let rest = words;
  // Takes each match of a form out of the words and keeps the day it names.
  const take = (form: string, day: (found: string[]) => string | undefined) => {
    rest = rest.replace(new RegExp(form, 'g'), (...found) => {
      named.add(day(found));
      return ' ';
    });
  };
  // A date's own weekday, written right before it, is part of it. One that does not match it is a second day.
  const own = `\\b(?:${weekdayName},? +)?`;
  const dated = (date: string | undefined, name?: string) =>
    date && (!name || calendarDate(date).getUTCDay() === weekdayNumber(name)) ? date : undefined;
  take(`${own}(\\d{4}-\\d\\d-\\d\\d)\\b`, ([, name, iso]) => {
    // February 30 parses as a day in March, so the date has to come back as it was written.
    const day = calendarDate(iso);
    return dated(!Number.isNaN(day.getTime()) && day.toISOString().startsWith(iso) ? iso : undefined, name);
  });
  // With a second number behind it, as in "February 9 or 10" and "February 9-11", more than one day is named.
  take(`${own}${monthName}\\.? *(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? *(\\d{4})\\b)?` +
    '( ?(?:-|to|or|and|&|,) ?(?:the )?\\d{1,2}(?![\\d:]| ?[ap]\\.?m))?', ([, name, month, day, year, second]) =>
    second ? undefined : dated(monthDay(monthNumber(month), Number(day), today, year), name));
  // "The 9th" and "1/8" have no month that is read.
  take('\\b\\d{1,2}(?:st|nd|rd|th|/\\d{1,2})\\b', () => undefined);
  take('\\b(today|tonight|tomorrow|now)\\b', ([word]) => addDays(today, word === 'tomorrow' ? 1 : 0));
  take(`\\b${weekdayName}s?\\b`, ([, name]) => nextWeekday(today, weekdayNumber(name)));
  if (/\bweekend\b/.test(rest)) {
    return named.size ? [] : [nextWeekday(today, 6), nextWeekday(today, 0)].sort();
  }
  const [day] = named.size ? named : [/\bstill open\b/.test(rest) ? today : undefined];
  return named.size < 2 && day ? [day] : [];
}

function hoursAnswer(
  rows: NonNullable<LookupResult['hours']>, label: string, question: string, now: RestaurantTime,
) {
  const words = question.toLowerCase();
  const rightNow = /\b(now|still open)\b/.test(words);
  const dates = daysAsked(words, now.date);
  if (!dates.length) {
    return [`Here are the sample opening hours${label}.`, ...rows.map((row) => `- ${row.day}: ${row.hours}`)]
      .join('\n');
  }
  const hoursOn = (date: string) => rows.find((row) => row.day === weekday(date))?.hours;
  const lines = dates.map((date) => {
    const hours = hoursOn(date);
    if (date < now.date) {
      const usual = hours === 'Closed' ? `We're closed on ${weekday(date)}s.` : `On ${weekday(date)}s we're open ${hours}.`;
      return `${dateLabel(date)} has passed. ${usual}`;
    }
    // Hours are weekly, so a day other than today or tomorrow is answered for that weekday.
    // A date in another year is said in full, since the visitor may have meant this year's.
    const far = date.slice(0, 4) !== now.date.slice(0, 4) && dateLabel(date);
    const near = date === now.date ? 'Today' : date === addDays(now.date, 1) ? 'Tomorrow' : undefined;
    if (hours === 'Closed') {
      let after = addDays(date, 1);
      while (hoursOn(after) === 'Closed') {
        after = addDays(after, 1);
      }
      const closed = near ? `${near}, ${far || weekday(date)}, we're closed.` :
        `We're closed on ${far || `${weekday(date)}s`}.`;
      return `${closed} ${weekday(after)} we're open ${hoursOn(after)}.`;
    }
    const clock = rightNow && date === now.date ? ` It's ${timeLabel(now.time.slice(0, 5))} in New York.` : '';
    const on = near ? `${near}, ${far || weekday(date)},` : far ? `On ${far},` : `On ${weekday(date)}s`;
    return `${on} we're open ${hours}.${clock}`;
  });
  return lines.join('\n\n');
}

// Every word that a menu question may hold for its answer to be picked from the menu, and that a question about the
// menu, the hours or allergens may hold for the table under way to be kept. None of them turns a question round: there
// is no "no", "not", "without" or "free" here, and none may be added.
const aboutWords = new Set(("a an the on of for at is are am i'm today's do does you your yours have has there any anything " +
  "with and or what what's which how much many can could i we me see show please thanks hi hello menu hours opening " +
  'open opens close closes closing closed late early when time dish dishes food serve eat price prices cost cheap ' +
  'expensive pricey options dietary catch dessert desserts sweet vegan vegans vegetarian vegetarians veggie meat ' +
  'meatless plant based plant-based fish seafood shellfish charred mackerel ember leek leeks harbour mussel mussels ' +
  'smoked trout toast grilled halloumi salted cocoa pot gluten gluten-free nut nuts peanut peanuts ' +
  'hazelnut hazelnuts egg eggs sesame soy wheat milk dairy lactose allergy allergies allergic allergen allergens ' +
  'celiac celiacs coeliac coeliacs').split(' '));

// Input: such a question as typed. Output: its words, when every one of them is on the list above, and otherwise
// nothing. Then a menu question gets the whole menu, and what was held about a table is dropped.
export function onlyAbout(text: string): string {
  const words = clean(text);
  return words.split(' ').every((word) => aboutWords.has(word)) ? words : '';
}

// What a menu question can name, and the words that name it. Meat is a thing too, and no dish on the menu has it.
const things: Record<DishName | 'catch' | 'dessert' | 'meat' | 'Vegetarian' | 'Vegan', string> = {
  'Charred mackerel': 'mackerel', 'Ember leeks': 'ember|leeks?', 'Harbour mussels': 'mussels?',
  'Smoked trout toast': 'trout|toast', 'Grilled halloumi': 'halloumi', 'Salted cocoa pot': 'cocoa', catch: 'catch',
  dessert: 'desserts?|sweet', meat: 'meat', Vegetarian: 'vegetarians?|veggie|meatless', Vegan: 'vegans?|plant.based',
};

// Input: a menu question as typed. Output: the one thing it names, or nothing when it names none, two or more, or has a
// word that is not on the list. Then the whole menu is the answer. Fish and shellfish together are one thing.
export function thingAsked(text: string): string | undefined {
  const words = onlyAbout(text);
  const asks = (names: string) => new RegExp(`\\b(?:${names})\\b`).test(words);
  const fish = asks('fish|seafood');
  const shellfish = asks('shellfish|seafood');
  const named = Object.entries(things).filter(([, names]) => asks(names)).map(([thing]) => thing);
  if (fish || shellfish) {
    named.push(fish && shellfish ? 'Seafood' : fish ? 'Fish' : 'Shellfish');
  }
  return named.length === 1 ? named[0] : undefined;
}

const lists: Record<string, string> = { Fish: 'fish', Shellfish: 'shellfish', Seafood: 'fish and shellfish',
  Vegetarian: 'vegetarian and vegan', Vegan: 'vegan' };

function menuAnswer(all: NonNullable<LookupResult['items']>, question: string): string {
  const thing = thingAsked(question) ?? '';
  const line = (dish: typeof all[number]) => `${dish.name}, $${dish.price}. ${dish.description}.`;
  // The catch is the dish the page puts first; a dessert is the one sweet dish on the sample menu.
  const name = thing === 'catch' ? catchOfDay.name : thing === 'dessert' ? 'Salted cocoa pot' : thing;
  const one = all.find((dish) => dish.name === name);
  if (one) {
    return `${thing === 'catch' ? 'Today\'s catch: ' : thing === 'dessert' ? 'For dessert: ' : ''}${line(one)}`;
  }
  const items = thing !== 'Seafood' ? all : all.filter((dish) =>
    menu.some((item) => item.name === dish.name && (item.diet === 'Fish' || item.diet === 'Shellfish')));
  return [lists[thing] ? `Here are the ${lists[thing]} dishes on the sample menu.` : 'Here is the sample menu.',
    ...items.map((dish) => `- ${line(dish)}`)].join('\n');
}

// Input: a tool result, the call it answers and the visitor's question. Output: the answer and any short replies.
export function readResult(
  message: ChatMessage & { role: 'tool' }, args: Record<string, unknown>, question: string, draft: Draft,
  now: RestaurantTime,
): Said {
  const value = resultText(message);
  const isError = isToolError(value);
  const text = isError ? value.slice('Tool error: '.length) : value;
  const otherTimes = () => draft.date ? timeChips(draft.date, now, args.time as string) : [];
  // After a message that was not read, the plain request sentence follows the answer instead of a reminder.
  const back: Said | undefined = draft.note ? { say: draft.note } : reminder(draft, now);
  const found = (line: string): Said =>
    back ? { say: `${line}\n\n${back.say}`, replies: back.replies } : { say: line };
  try {
    const data: ScriptResult = JSON.parse(text);
    if ('code' in data) {
      if (data.code === 'declined') {
        return { say: noRequestMade, replies: otherTimes() };
      }
      const slots = 'alternatives' in data ? data.alternatives ?? [] : [];
      const replies = slots.length ? slots.map((slot) => slot.date === draft.date ? timeLabel(slot.time) :
        `${dateLabel(slot.date, slot.date.slice(0, 4) !== now.date.slice(0, 4))} at ${timeLabel(slot.time)}`) :
        data.code === 'approval_expired' ? otherTimes() : [];
      return { say: explainRefusal(data), replies };
    }
    if ('message' in data && data.message) {
      return { say: data.message };
    }
    if ('topic' in data && data.topic === 'menu' && data.items) {
      return found(menuAnswer(data.items, question));
    }
    if ('topic' in data && data.hours) {
      return found(hoursAnswer(data.hours, data.timeLabel ? ` in ${data.timeLabel}` : '', question, now));
    }
  } catch {
    if (isError) {
      const say = plainError(message.name, text);
      return { say, replies: say === noRequestMade ? otherTimes() : [] };
    }
  }
  return { say: 'I could not read a result from the restaurant.' };
}
