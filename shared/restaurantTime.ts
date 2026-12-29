// The restaurant's calendar and service clock, shared by the server and the board.
export const RESTAURANT_TIME_ZONE = 'America/New_York';

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: RESTAURANT_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export interface RestaurantTime {
  date: string;
  time: string;
}

export function restaurantTime(instant: Date): RestaurantTime {
  const parts = Object.fromEntries(clock.formatToParts(instant).map(({ type, value }) => [type, value]));
  const milliseconds = String(instant.getUTCMilliseconds()).padStart(3, '0');
  return {
    date: `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}:${parts.second}.${milliseconds}`,
  };
}

export function stillAhead(date: string, time: string, now: RestaurantTime): boolean {
  return date > now.date || date === now.date && `${time}:00.000` >= now.time;
}

// Calendar dates already describe a local day. UTC arithmetic preserves that date across DST.
export function calendarDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

// Input: a 24-hour time such as 19:30. Output: the time as a New Yorker reads it: "7:30 PM", or "7 PM" on the hour.
export function timeLabel(time: string): string {
  const [hour, minute] = time.split(':').map(Number);
  const shown = `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, '0')}` : ''}`;
  return `${shown} ${hour < 12 ? 'AM' : 'PM'}`;
}

const dayLabel = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long' });

// Input: a date and a number of days. Output: that many days after it, each as "Saturday 2027-01-02".
export function comingDays(date: string, count: number): string[] {
  const day = calendarDate(date);
  return Array.from({ length: count }, () => {
    day.setUTCDate(day.getUTCDate() + 1);
    return `${dayLabel.format(day)} ${day.toISOString().slice(0, 10)}`;
  });
}

const calendarLabel: Intl.DateTimeFormatOptions = {
  timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric',
};
const shortLabel = new Intl.DateTimeFormat('en-US', calendarLabel);
const fullLabel = new Intl.DateTimeFormat('en-US', { ...calendarLabel, year: 'numeric' });

export function dateLabel(date: string, includeYear = true): string {
  return (includeYear ? fullLabel : shortLabel).format(calendarDate(date));
}
