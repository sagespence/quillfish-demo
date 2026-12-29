// The booking page: the form, what happens after it, and the other way to ask.
import { largestParty } from '../../server/data.ts';
import { Booking } from './Booking.tsx';
import type { OpenChat } from './openChat.ts';
import { Link } from './router.tsx';

/** Takes the instant, the open page and the chat opener; returns the page. */
export function BookPage({ now, here, openChat }: { now: Date; here: string; openChat: OpenChat }) {
  return (
    <>
      <Booking now={now} heading="h1" openChat={openChat} />
      <section className="how page-width" aria-labelledby="how-heading">
        <h2 id="how-heading">How it works</h2>
        <ol>
          <li><strong>Choose</strong> a day, a time and how many guests.</li>
          <li><strong>The chat opens</strong> with your request.</li>
          <li><strong>You approve</strong> the details. Only then is anything recorded.</li>
        </ol>
        <p>
          Tables for 1 to {largestParty} guests, on the hour and half hour. This is a demonstration, so no table
          is really booked.
        </p>
        <p>You can also ask in your own words, such as “dinner for two tomorrow”.</p>
        <div className="page-actions">
          <button type="button" className="button-line" aria-haspopup="dialog" onClick={(event) => openChat(event)}>
            Ask Quillfish
          </button>
          <Link to="/hours" here={here} className="text-link">See opening hours</Link>
        </div>
      </section>
    </>
  );
}
