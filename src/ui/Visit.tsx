// The hours page: today first, then the week, and what to know before coming.
import { hoursRows, largestParty, serviceTimes, services, weekdays } from '../../server/data.ts';
import { calendarDate, timeLabel } from '../../shared/restaurantTime.ts';
import type { OpenChat } from './openChat.ts';
import { hoursLabel } from './serviceClock.ts';
import type { ServiceStatus } from './serviceClock.ts';

interface VisitProps {
  // The restaurant's date today, as YYYY-MM-DD.
  date: string;
  status: ServiceStatus;
  openChat: OpenChat;
}

/** Takes the restaurant's date, whether it is open and the chat opener; returns the page. */
export function Visit({ date, status, openChat }: VisitProps) {
  const today = calendarDate(date).getUTCDay();
  const hours = services[today];
  const last = serviceTimes(date).at(-1);
  return (
    <section className="visit page-width" aria-labelledby="hours-heading">
      <div className="week">
        <h1 id="hours-heading" tabIndex={-1}>Hours</h1>
        <div className="today">
          <p>Today, {weekdays[today]}</p>
          <p className="today-hours">{hours ? hoursLabel(hours[0], hours[1]) : 'Closed'}</p>
          <p className="week-status">{status.sentence}</p>
          {last && <p className="week-status">Last table of the day: {timeLabel(last)}.</p>}
        </div>
        <table aria-label="Weekly opening hours, New York time">
          <tbody>
            {hoursRows().map(({ day, name }) => {
              const open = services[day];
              return (
                <tr key={day} className={day === today ? 'is-today' : undefined}>
                  <th scope="row">{name} {day === today && <small>Today</small>}</th>
                  <td>{open ? hoursLabel(open[0], open[1]) : 'Closed'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="zone">New York time.</p>
      </div>
      <div className="before">
        <h2>Before you come</h2>
        <dl>
          <div>
            <dt>Tables</dt>
            <dd>For 1 to {largestParty} guests, on the hour and half hour. The last is 30 minutes before close.</dd>
          </div>
          <div>
            <dt>Diet</dt>
            <dd>Vegan and vegetarian plates are marked on the menu.</dd>
          </div>
          <div>
            <dt>Anything else</dt>
            <dd>The chat answers questions about the menu and hours.</dd>
          </div>
        </dl>
        <button type="button" className="button-solid" aria-haspopup="dialog" onClick={(event) => openChat(event)}>
          Ask Quillfish
        </button>
      </div>
    </section>
  );
}
