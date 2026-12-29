// Day, time and party size, handed to the chat as one sentence. The chat asks for approval.
import { useState } from 'react';
import type { MouseEvent } from 'react';
import { largestParty } from '../../server/data.ts';
import { timeLabel } from '../../shared/restaurantTime.ts';
import type { OpenChat } from './openChat.ts';
import { bookableDays, tableRequest } from './serviceClock.ts';

const usualTime = '19:00';
const parties = Array.from({ length: largestParty }, (_, index) => index + 1);
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

interface BookingProps {
  now: Date;
  // The form's title is the page's heading on the booking page and a section's on the home page.
  heading: 'h1' | 'h2';
  openChat: OpenChat;
}

/** Takes the current instant, the heading level and the chat opener; returns the booking form. */
export function Booking({ now, heading: Heading, openChat }: BookingProps) {
  const [chosenDate, setDate] = useState('');
  const [chosenTime, setTime] = useState(usualTime);
  const [party, setParty] = useState(2);
  const days = bookableDays(now);
  const day = days.find((item) => item.date === chosenDate)
    ?? days.find((item) => item.times.includes(usualTime)) ?? days[0];
  // A day without the chosen time offers the closest one it has.
  const time = [...day.times].sort((a, b) =>
    Math.abs(minutes(a) - minutes(chosenTime)) - Math.abs(minutes(b) - minutes(chosenTime)))[0];

  function request(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    openChat(event, tableRequest(party, day.date, time));
  }

  return (
    <section className="booking" aria-labelledby="book-heading">
      <div className="page-width booking-inner">
        <Heading id="book-heading" tabIndex={-1}>Book a table</Heading>
        <form>
          <label className="field field-day">
            <span>Day</span>
            <select value={day.date} onChange={(event) => setDate(event.target.value)}>
              {days.map((item) => <option key={item.date} value={item.date}>{item.label}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Time</span>
            <select value={time} onChange={(event) => setTime(event.target.value)}>
              {day.times.map((item) => <option key={item} value={item}>{timeLabel(item)}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Guests</span>
            <select value={party} onChange={(event) => setParty(Number(event.target.value))}>
              {parties.map((size) => <option key={size} value={size}>{size} {size === 1 ? 'guest' : 'guests'}</option>)}
            </select>
          </label>
          <button type="submit" aria-haspopup="dialog" onClick={request}>Request this table</button>
        </form>
        {/* The booking page says this in its own steps. */}
        {Heading === 'h2' && <p>The chat opens with your request. You approve the details before anything is recorded.</p>}
      </div>
    </section>
  );
}
