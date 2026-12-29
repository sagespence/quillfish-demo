// Quillfish's page frame: the notice, header, the page for the address, footer and the phone's bar.
import type { ReactNode } from 'react';
import { pageAt } from '../../shared/pages.ts';
import type { PagePath } from '../../shared/pages.ts';
import { calendarDate, restaurantTime } from '../../shared/restaurantTime.ts';
import { BookPage } from './BookPage.tsx';
import { Harbour } from './Harbour.tsx';
import { HomePage } from './HomePage.tsx';
import { FishMark } from './Marks.tsx';
import { MenuSection } from './MenuSection.tsx';
import { NotFound } from './NotFound.tsx';
import type { OpenChat } from './openChat.ts';
import { QuickBar } from './QuickBar.tsx';
import { Link } from './router.tsx';
import { serviceStatus } from './serviceClock.ts';
import { useNow } from './useNow.ts';
import { Visit } from './Visit.tsx';

const sections = [['/menu', 'Menu'], ['/harbour', 'By the water'], ['/hours', 'Hours']] as const;

/** Takes the open page; returns the restaurant's name and fish, linking home. */
function Wordmark({ here }: { here: string }) {
  return (
    <Link to="/" here={here} className="wordmark" label="Quillfish Harbour Grill home">
      <FishMark />
      <span>Quillfish <small>Harbour Grill</small></span>
    </Link>
  );
}

/** Takes the address path and the chat opener; returns the frame around that address's page. */
export function Board({ path, openChat }: { path: string; openChat: OpenChat }) {
  const now = useNow();
  const local = restaurantTime(now);
  const today = calendarDate(local.date).getUTCDay();
  const status = serviceStatus(local);
  const page = pageAt(path);
  const here = page ?? path;
  const views: Record<PagePath, () => ReactNode> = {
    '/': () => <HomePage now={now} today={today} status={status} openChat={openChat} />,
    '/menu': () => <MenuSection openChat={openChat} />,
    '/harbour': () => <Harbour here={here} />,
    '/hours': () => <Visit date={local.date} status={status} openChat={openChat} />,
    '/book': () => <BookPage now={now} here={here} openChat={openChat} />,
  };
  return (
    <>
      {/* Not a link: nothing on the site jumps down the page it is on. */}
      <button type="button" className="skip-link" onClick={() => document.getElementById('main')?.focus()}>
        Skip to content
      </button>
      <p className="demo-note">
        Quillfish is a made-up restaurant and this site is a demonstration. No table is really booked.
      </p>
      <header className="masthead">
        <div className="page-width masthead-inner">
          <Wordmark here={here} />
          <nav aria-label="Restaurant">
            {sections.map(([to, name]) => <Link key={to} to={to} here={here}>{name}</Link>)}
          </nav>
          <div className="masthead-actions">
            <button type="button" className="button-line" aria-haspopup="dialog"
              onClick={(event) => openChat(event)}>Ask Quillfish</button>
            <Link to="/book" here={here} className="button-solid">Book a table</Link>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        {/* Keyed by page, so that no control of one page is reused as a control of the next. */}
        <div className="page" key={page ?? 'missing'}>
          {page ? views[page]() : <NotFound here={here} />}
        </div>
      </main>
      <footer className="footer page-width">
        <Wordmark here={here} />
        <nav aria-label="Footer">
          {sections.map(([to, name]) => <Link key={to} to={to} here={here}>{name}</Link>)}
          <Link to="/book" here={here}>Book a table</Link>
        </nav>
      </footer>
      <QuickBar here={here} openChat={openChat} />
    </>
  );
}
