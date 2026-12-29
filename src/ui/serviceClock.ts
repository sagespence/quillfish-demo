// The restaurant's service hours, worded the way a New York diner reads them.
import { serviceTimes, services, weekdays } from '../../server/data.ts';
import { calendarDate, dateLabel, restaurantTime, stillAhead, timeLabel } from '../../shared/restaurantTime.ts';
import type { RestaurantTime } from '../../shared/restaurantTime.ts';

/** Takes an opening time; returns it as said in a sentence: "noon" or "5 PM". */
function openingLabel(time: string): string {
  return time === '12:00' ? 'noon' : timeLabel(time);
}

/** Takes an opening and closing time; returns "5 PM to 9 PM" or "Noon to 10 PM". */
export function hoursLabel(opens: string, closes: string): string {
  return `${opens === '12:00' ? 'Noon' : timeLabel(opens)} to ${timeLabel(closes)}`;
}

/** Takes an ISO date and a number of days; returns the ISO date that many days later. */
export function addDays(date: string, days: number): string {
  const day = calendarDate(date);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export interface ServiceStatus {
  open: boolean;
  headline: string;
  detail: string;
  sentence: string;
}

/** Takes the restaurant's local time; returns whether service is on, in parts and as a sentence. */
export function serviceStatus(now: RestaurantTime): ServiceStatus {
  const day = calendarDate(now.date).getUTCDay();
  const today = services[day];
  const time = now.time.slice(0, 5);
  if (today && time >= today[0] && time < today[1]) {
    const detail = `until ${timeLabel(today[1])}`;
    return { open: true, headline: 'Open now', detail, sentence: `Open now ${detail}.` };
  }
  if (today && time < today[0]) {
    return closed(`Opens today at ${openingLabel(today[0])}`);
  }
  let ahead = 1;
  while (!services[(day + ahead) % 7]) {
    ahead += 1;
  }
  const next = (day + ahead) % 7;
  const when = ahead === 1 ? 'tomorrow' : weekdays[next];
  return closed(`Opens ${when} at ${openingLabel(services[next]![0])}`);
}

/** Takes when service next starts; returns the closed status around it. */
function closed(detail: string): ServiceStatus {
  return { open: false, headline: 'Closed now', detail, sentence: `Closed now. ${detail}.` };
}

export interface BookableDay {
  date: string;
  label: string;
  times: string[];
}

/** Takes the current instant; returns the next two weeks' days that still have a table time. */
export function bookableDays(instant: Date): BookableDay[] {
  const now = restaurantTime(instant);
  return Array.from({ length: 14 }, (_, ahead) => {
    const date = addDays(now.date, ahead);
    const name = dateLabel(date, false);
    const near = ['Today', 'Tomorrow'][ahead];
    return {
      date,
      label: near ? `${near}, ${name}` : name,
      times: serviceTimes(date).filter((time) => stillAhead(date, time, now)),
    };
  }).filter((day) => day.times.length > 0);
}

/**
 * Takes a party size, a day and a time; returns the sentence the booking form sends to the chat. It names the
 * calendar date, year and all, so that a wait past midnight cannot move the day.
 */
export function tableRequest(party: number, date: string, time: string): string {
  return `I'd like a table for ${party} on ${dateLabel(date)} at ${timeLabel(time)}`;
}
