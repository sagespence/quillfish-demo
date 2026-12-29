// The home page: today's catch, a table request, and a taste of the three other pages with a way into each.
import { catchOfDay, houseNotes, menu, services, weekdays } from '../../server/data.ts';
import { timeLabel } from '../../shared/restaurantTime.ts';
import { Booking } from './Booking.tsx';
import { dishPrints } from './DishPrints.tsx';
import { HarbourPrint } from './Harbour.tsx';
import { FishPrint } from './Marks.tsx';
import type { OpenChat } from './openChat.ts';
import { Link } from './router.tsx';
import type { ServiceStatus } from './serviceClock.ts';

interface HomeProps {
  now: Date;
  today: number;
  status: ServiceStatus;
  openChat: OpenChat;
}

/** Takes the instant, the restaurant's weekday, whether it is open and the chat opener; returns the page. */
export function HomePage({ now, today, status, openChat }: HomeProps) {
  const CatchPlate = dishPrints[catchOfDay.name];
  const hours = services[today];
  const lowest = Math.min(...menu.map((dish) => dish.price));
  return (
    <>
      <section className="hero page-width" aria-labelledby="catch-heading">
        <div className="catch">
          <p className={status.open ? 'status is-open' : 'status'}>
            <strong>{status.headline}</strong> <span>{status.detail}</span>
          </p>
          <h1 id="catch-heading" tabIndex={-1}>Today's <br />catch<span>.</span></h1>
          <p className="catch-name">{catchOfDay.name} <span>${catchOfDay.price}</span></p>
          <p className="catch-description">{catchOfDay.description}</p>
        </div>
        <FishPrint />
      </section>
      <Booking now={now} heading="h2" openChat={openChat} />
      <div className="teasers page-width">
        <section className="teaser">
          <div className="plate"><CatchPlate /></div>
          <div>
            <h2><Link to="/menu" here="/">The menu</Link></h2>
            <p>{menu.length} dishes from ${lowest}, with vegan and vegetarian ones marked.</p>
          </div>
        </section>
        <section className="teaser">
          <div className="plate is-night"><HarbourPrint viewBox="272 30 612 300" decorative /></div>
          <div>
            <h2><Link to="/harbour" here="/">By the water</Link></h2>
            <p>{houseNotes[1].text}</p>
          </div>
        </section>
        <section className="teaser">
          <div className="plate is-day">
            <strong>{hours ? timeLabel(hours[0]) : 'Closed'}</strong>
            <span>{hours ? `to ${timeLabel(hours[1])}` : 'today'}</span>
          </div>
          <div>
            <h2><Link to="/hours" here="/">Hours</Link></h2>
            <p>{weekdays[today]}. {status.sentence}</p>
          </div>
        </section>
      </div>
    </>
  );
}
