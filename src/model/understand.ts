// The one written list of what the demo script reads about a table. Only the script uses this; a live model does
// its own reading. A message is read whole. Every word and number has to be part of a form below, with at most one
// day, one time and one count. If not, nothing at all is taken from it.
import { calendarDate } from '../../shared/restaurantTime.ts';

export type Missing = 'date' | 'time' | 'party' | 'month';

export interface Heard {
  // Some word or number is not on the list, or there are two days, times or counts. Nothing else is set then.
  unread?: boolean;
  // A full day, as YYYY-MM-DD.
  date?: string;
  // A date the calendar does not have, such as February 30 or the 32nd.
  badDate?: boolean;
  // A weekday, 0 for Sunday. Beside a date, it is one that does not match that date.
  weekday?: number;
  // The day was said as "tonight".
  tonight?: boolean;
  // A day number with no month. It is not a day yet.
  day?: number;
  // A month, 1 to 12, as the reply to "Which month?".
  month?: number;
  // HH:MM on a 24-hour clock.
  time?: string;
  // The hour came without AM or PM and was read as PM.
  assumedEvening?: boolean;
  // Any count, also one the restaurant cannot take.
  partySize?: number;
}

export const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'];
export const numberNames = 'one two three four five six seven eight nine ten eleven twelve'.split(' ');

export const weekdayName = '(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wed|thurs|thur|thu|' +
  'fri|sat)';
export const monthName = `(${monthNames.join('|').toLowerCase()}|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)`;
const number = `(\\d{1,2}|${numberNames.join('|')})`;
const ordinal = '(?:st|nd|rd|th)';

export const weekdayNumber = (name: string) => 'sun mon tue wed thu fri sat'.split(' ').indexOf(name.slice(0, 3));
export const monthNumber = (name: string) => monthNames.findIndex((month) => month.toLowerCase().startsWith(name.slice(0, 3))) + 1;
const count = (word: string) => numberNames.indexOf(word) + 1 || Number(word);

// Input: a date and a number of days. Output: the date that many days later.
export function addDays(date: string, days: number): string {
  const day = calendarDate(date);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

// Input: a date and a weekday, 0 for Sunday. Output: the first day from that date on that falls on the weekday.
export function nextWeekday(from: string, day: number): string {
  return addDays(from, (day - calendarDate(from).getUTCDay() + 7) % 7);
}

// Input: a month, a day, today and the year if one was said. Output: that date, or else the next time the month
// and day come round, or nothing when the calendar has no such date. It never rolls over into another month.
export function monthDay(month: number, day: number, today: string, year?: string): string | undefined {
  const rest = `-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const first = Number(year ?? today.slice(0, 4));
  // Eight years on covers the next February 29.
  for (let on = first; on <= first + (year ? 0 : 8); on += 1) {
    const date = `${String(on).padStart(4, '0')}${rest}`;
    const value = calendarDate(date);
    if (!Number.isNaN(value.getTime()) && value.toISOString().startsWith(date) && (year || date >= today)) {
      return date;
    }
  }
}

// Input: an hour, minutes and AM, PM or neither. Output: the time, or nothing when there is no such clock time.
function clock(hour: number, minute: number, half?: string): string | undefined {
  if (minute > 59 || (half ? hour < 1 || hour > 12 : hour > 23)) {
    return;
  }
  const on24 = half ? hour % 12 + (half === 'pm' ? 12 : 0) : hour;
  return `${String(on24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

// Input: an hour from 1 to 12 without AM or PM, and minutes. Output: that time read as PM, with 12 as noon.
function evening(hour: number, minute: number): Heard | undefined {
  const time = hour >= 1 && hour <= 12 ? clock(hour % 12 + 12, minute) : undefined;
  return time ? { time, ...(hour < 12 && { assumedEvening: true }) } : undefined;
}

type Read = (found: RegExpExecArray, today: string) => Heard | undefined;
// What a form gives: a day, a time or a count. A message holds at most one of each. Plain words give nothing.
type Part = 'day' | 'time' | 'party' | undefined;

// A form ends at a space or at the end. A sign stuck to it, as in "7pm+", leaves the message unread.
const form = (part: Part, pattern: string, read: Read = () => ({})): [Part, RegExp, Read] =>
  [part, new RegExp(`(?:${pattern})(?![^ ])`, 'y'), read];
const at = (found: Heard | string | undefined) => typeof found === 'string' ? { time: found } : found;

// THE LIST. The first form that fits is taken, so the longer ones come first.
const list = [
  // Days: "January 9", "Sat, Jan 9, 2027", "today", "tonight", "tomorrow", "Friday", "the 9th".
  form('day', `(?:${weekdayName} )?${monthName} (\\d{1,2})${ordinal}?(?: ((?:19|20|21)\\d\\d))?`,
    ([, weekday, month, day, year], today) => {
      const date = monthDay(monthNumber(month), Number(day), today, year);
      if (!date) {
        return { badDate: true };
      }
      const wrong = weekday && date >= today && calendarDate(date).getUTCDay() !== weekdayNumber(weekday);
      return { date, ...(wrong && { weekday: weekdayNumber(weekday) }) };
    }),
  form('day', '(today|tonight|tomorrow)', ([, word], today) =>
    ({ date: addDays(today, word === 'tomorrow' ? 1 : 0), ...(word === 'tonight' && { tonight: true }) })),
  form('day', weekdayName, ([, name]) => ({ weekday: weekdayNumber(name) })),
  form('day', `(?:the )?(\\d{1,2})${ordinal}`, ([, day]) =>
    Number(day) >= 1 && Number(day) <= 31 ? { day: Number(day) } : { badDate: true }),
  // Times: "noon", "7pm", "7:30 pm", "19:00", "at 7", "at 7:30".
  form('time', 'noon', () => ({ time: '12:00' })),
  form('time', '(?:at )?(\\d{1,2})(?::(\\d\\d))? ?(am|pm)',
    ([, hour, minute = '0', half]) => at(clock(Number(hour), Number(minute), half))),
  form('time', '(?:at )?(0\\d|1[2-9]|2[0-3]):(\\d\\d)', ([, hour, minute]) => at(clock(Number(hour), Number(minute)))),
  form('time', 'at (\\d{1,2})(?::(\\d\\d))?', ([, hour, minute = '0']) => evening(Number(hour), Number(minute))),
  // People: "table for 4", "dinner for four", "party of 4", "4 people", "4 guests", "4 of us", "just me".
  form('party', `(?:(?:a )?table for|dinner for|party of) ${number}(?: (?:people|guests|of us))?`,
    ([, people]) => ({ partySize: count(people) })),
  form('party', `${number} (?:people|guests|of us)`, ([, people]) => ({ partySize: count(people) })),
  form('party', 'just me', () => ({ partySize: 1 })),
  // Plain request words.
  form(undefined, "hi|hello|please|thanks|i'd like to|i'd like|i want to|i want|can i|can we|could i|could we|" +
    'do you have|book|reserve|get|a table|table|dinner|for|at|on|a|the'),
];

// Input: what was typed. Output: it in small letters, without commas, question and exclamation marks, and full
// stops that do not stand between digits.
export function clean(text: string): string {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/(?<!\d)\.|\.(?!\d)/g, '').replace(/[,?!\s]+/g, ' ').trim();
}

// Input: a message and the restaurant's date. Output: what it says, or unread when any of it is not on the list.
export function hear(text: string, today: string): Heard {
  const words = clean(text);
  const heard: Heard = {};
  const said = new Set<Part>();
  for (let from = 0; from < words.length;) {
    let found: RegExpExecArray | null = null;
    const rule = list.find(([, pattern]) => {
      pattern.lastIndex = from;
      found = pattern.exec(words);
      return found;
    });
    const value = rule && rule[2](found!, today);
    if (!rule || !value || rule[0] && said.has(rule[0])) {
      return { unread: true };
    }
    said.add(rule[0]);
    Object.assign(heard, value);
    // Over the space that follows.
    from = rule[1].lastIndex + 1;
  }
  return heard;
}

// Input: a message and what the script has just asked for. Output: what the message means when the whole of it is
// a bare number for that question, or a month name for "Which month?". Otherwise nothing.
export function answerTo(text: string, asked: Missing): Heard | undefined {
  const words = clean(text);
  if (asked === 'month') {
    const month = new RegExp(`^(?:in )?${monthName}$`).exec(words)?.[1];
    return month ? { month: monthNumber(month) } : undefined;
  }
  if (asked === 'party') {
    return new RegExp(`^${number}$`).test(words) ? { partySize: count(words) } : undefined;
  }
  const found = /^(\d{1,2})(?::(\d\d))?$/.exec(words);
  if (!found) {
    return;
  }
  const [, first, minute] = found;
  const value = Number(first);
  if (asked === 'date') {
    return !minute && value >= 1 && value <= 31 ? { day: value } : undefined;
  }
  // A leading zero or an hour past 12 is already the 24-hour clock.
  return first.startsWith('0') || value > 12 ? at(clock(value, Number(minute ?? 0))) :
    evening(value, Number(minute ?? 0));
}
