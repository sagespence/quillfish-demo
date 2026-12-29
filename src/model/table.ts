// What is known about a table so far, what to ask next, and the short answers to offer with each question.
import type { ToolCall } from '@tensorpass/aiconnect';
import { largestParty, serviceTimes, weekdays } from '../../server/data.ts';
import { RESERVATION_TOOL } from '../../shared/reservations.ts';
import { calendarDate, dateLabel, stillAhead, timeLabel } from '../../shared/restaurantTime.ts';
import type { RestaurantTime } from '../../shared/restaurantTime.ts';
import type { ScriptResult } from './answers.ts';
import { addDays } from './understand.ts';
import type { Missing } from './understand.ts';

// What the visitor has said about a table so far.
export type Draft = {
  date?: string;
  // A day number that has no month yet.
  day?: number;
  time?: string;
  // The time came as an hour with no AM or PM.
  assumed?: boolean;
  partySize?: number;
  // The question that waits for an answer, so that an aside can lead back to it.
  asked?: Missing;
  // A day was named, or a message went unread. From then on a weekday alone is asked about. It lasts for the chat.
  dayNamed?: boolean;
  // Said after the answer of a lookup.
  note?: string;
};
export type Said = { say: string; replies?: string[] };
export type Step = { draft: Draft } & (Said | {
  call: Omit<ToolCall, 'id'>;
  // Said before the tool runs.
  preface?: string;
});

// "Today", "tomorrow" or a short date, as the visitor would say it back.
export function dayName(date: string, today: string): string {
  if (date === today) {
    return 'today';
  }
  if (date === addDays(today, 1)) {
    return 'tomorrow';
  }
  return dateLabel(date, date.slice(0, 4) !== today.slice(0, 4));
}

// The same day inside a sentence: "today", "tomorrow" or "on Fri, Jan 15".
function onDay(date: string, today: string): string {
  const name = dayName(date, today);
  return name === 'today' || name === 'tomorrow' ? name : `on ${name}`;
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function timesAhead(date: string, now: RestaurantTime): string[] {
  return serviceTimes(date).filter((time) => stillAhead(date, time, now));
}

function openDays(now: RestaurantTime, count: number): string[] {
  const days: string[] = [];
  for (let offset = 0; offset < 14 && days.length < count; offset += 1) {
    const date = addDays(now.date, offset);
    if (timesAhead(date, now).length) {
      days.push(date);
    }
  }
  return days;
}

export const dayChips = (now: RestaurantTime, days = openDays(now, 3)) => days.map((day) => capital(dayName(day, now.date)));

// A few times worth a tap: lunch where there is one, then dinner.
export function timeChips(date: string, now: RestaurantTime, not?: string): string[] {
  const times = timesAhead(date, now).filter((time) => time !== not);
  const usual = ['12:00', '18:00', '19:00', '20:00'].filter((time) => times.includes(time));
  const chosen = usual.length >= 3 ? usual : [...new Set([...usual, ...times])].slice(0, 4).sort();
  return chosen.map(timeLabel);
}

export const partyChips = Array.from({ length: largestParty }, (_, index) => String(index + 1));

function lastSeating(date: string): string {
  const times = serviceTimes(date);
  return `from ${timeLabel(times[0])} to ${timeLabel(times[times.length - 1])}`;
}

export const weekday = (date: string) => weekdays[calendarDate(date).getUTCDay()];

// The known parts of a table request, in the visitor's terms.
function summary({ partySize, date, time }: Draft, today: string): string {
  return [partySize && `for ${partySize}`, date && onDay(date, today),
    time && `at ${timeLabel(time)}`].filter(Boolean).join(' ');
}

// Input: what is known and the time now. Output: the next question, a gentle refusal, or the tool call.
// No question can be answered with "yes": each asks for a day, a time or a count.
export function advance(draft: Draft, now: RestaurantTime): Step {
  const known: Draft = { ...draft, asked: undefined, note: undefined };
  const ask = (asked: Missing, say: string, replies: string[]): Step => ({
    draft: { ...known, ...(asked === 'date' && { date: undefined }), ...(asked === 'time' && { time: undefined }),
      asked }, say, replies,
  });
  const { date, time, partySize } = draft;
  if (partySize !== undefined && (partySize < 1 || partySize > largestParty)) {
    known.partySize = undefined;
    return ask('party', `This demo takes requests for 1 to ${largestParty} people. How many should I put down?`, partyChips);
  }
  if (date && date < now.date) {
    return ask('date', `${dateLabel(date)} has passed. Which day would you like?`, dayChips(now));
  }
  if (date && !serviceTimes(date).length) {
    const nearby = [-1, 1].map((step) => addDays(date, step)).filter((day) => timesAhead(day, now).length);
    const open = nearby.length ? nearby : openDays(now, 3);
    return ask('date', `We're closed on ${weekday(date)}s. Open near then: ` +
      `${open.map((day) => dayName(day, now.date)).join(' and ')}. What month and day would you like?`,
    dayChips(now, open));
  }
  if (date && !timesAhead(date, now).length) {
    return ask('date', 'Today\'s last table time has passed. What month and day would you like?', dayChips(now));
  }
  if (time && !date) {
    const hour = Number(time.slice(0, 2));
    if (hour < 12 || hour >= 22) {
      known.time = undefined;
      return ask('date', `We don't take tables at ${timeLabel(time)}. The earliest is 12 PM, on weekends, ` +
        'and the latest is 9:30 PM. What day would you like?', dayChips(now));
    }
  }
  if (date && time) {
    const times = serviceTimes(date);
    if (!/:(00|30)$/.test(time)) {
      const nearest = times.filter((slot) => timesAhead(date, now).includes(slot)).sort((a, b) =>
        Math.abs(minutes(a) - minutes(time)) - Math.abs(minutes(b) - minutes(time))).slice(0, 2).sort();
      // With one time left, naming it as a question would ask for a "yes", which is not read.
      const offered = nearest.map(timeLabel);
      return ask('time', `Tables start on the hour or half hour. ${offered.length > 1 ? `${offered.join(' or ')}?` :
        `The only time left today is ${offered[0]}. What time would you like?`}`, offered);
    }
    // An hour read as PM is asked about if the morning one is served too. No day of the present hours does that.
    const morning = `${String(Number(time.slice(0, 2)) - 12).padStart(2, '0')}${time.slice(2)}`;
    if (draft.assumed && times.includes(morning) && times.includes(time)) {
      const both = [timeLabel(morning), timeLabel(time)];
      return ask('time', `${both.join(' or ')}?`, both);
    }
    if (!times.includes(time)) {
      return ask('time', `We aren't serving at ${timeLabel(time)} ${onDay(date, now.date)}. ` +
        `Tables run ${lastSeating(date)}. What time would suit you?`, timeChips(date, now));
    }
    if (!stillAhead(date, time, now)) {
      return ask('time', `${timeLabel(time)} has already passed today. What later time would you like?`,
        [...timeChips(date, now).slice(0, 3), capital(dayName(openDays({ ...now, date: addDays(now.date, 1),
          time: '00:00:00.000' }, 1)[0], now.date))]);
    }
  }
  const sofar = summary(known, now.date);
  if (!date) {
    return ask('date', sofar ? `A table ${sofar}. What day would you like?` :
      'Happy to. What day would you like? We are closed on Mondays.', dayChips(now));
  }
  if (!time) {
    const times = timesAhead(date, now);
    return ask('time', `A table ${sofar}. What time? We can take ${date === now.date ? 'today\'s' : 'that day\'s'} ` +
      `requests from ${timeLabel(times[0])} to ${timeLabel(times[times.length - 1])}.`, timeChips(date, now));
  }
  if (partySize === undefined) {
    return ask('party', `${capital(summary({ date, time }, now.date))}. How many people?`, partyChips);
  }
  return {
    draft: { date, time, partySize, dayNamed: draft.dayNamed },
    call: { name: RESERVATION_TOOL, arguments: { date, time, partySize } },
  };
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

// A short line that leads back to the question still waiting.
export function reminder(draft: Draft, now: RestaurantTime): Said | undefined {
  if (draft.asked === 'date') {
    return { say: 'For your table: what day would you like?', replies: dayChips(now) };
  }
  if (draft.asked === 'time' && draft.date) {
    return { say: 'For your table: what time would you like?', replies: timeChips(draft.date, now) };
  }
  if (draft.asked === 'party') {
    return { say: 'For your table: how many people?', replies: partyChips };
  }
  if (draft.asked === 'month') {
    return { say: 'For your table: which month?', replies: [] };
  }
}

// Input: what was known and how the server or the visitor settled a request. Output: what stays known.
export function settled(draft: Draft, data: ScriptResult | undefined): Draft {
  const { dayNamed } = draft;
  if (data && ('proposalId' in data || 'code' in data && data.code === 'limit_reached')) {
    return { dayNamed };
  }
  const alternatives = data && 'code' in data && 'alternatives' in data ? data.alternatives ?? [] : [];
  const sameDay = alternatives.some((slot) => slot.date === draft.date);
  // Where every other time is on another day, no day is held: a time alone must not take one nobody named.
  const date = !alternatives.length || sameDay ? draft.date : undefined;
  // A card that was turned down, stopped or left to expire keeps its time, so that "5 people" alone changes it.
  // A time the server refused is not kept.
  const refused = data && 'code' in data && !['declined', 'stopped', 'approval_expired'].includes(data.code);
  return { date, time: refused ? undefined : draft.time, partySize: draft.partySize, dayNamed };
}
