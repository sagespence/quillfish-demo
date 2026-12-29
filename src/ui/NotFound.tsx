// An address the site has no page for.
import { FishMark } from './Marks.tsx';
import { Link } from './router.tsx';

/** Takes the address path; returns the not-found page with two ways back. */
export function NotFound({ here }: { here: string }) {
  return (
    <section className="not-found page-width" aria-labelledby="missing-heading">
      <FishMark />
      <h1 id="missing-heading" tabIndex={-1}>Page not found</h1>
      <p>There is no page at this address.</p>
      <div className="page-actions">
        <Link to="/" here={here} className="button-solid">Go to the home page</Link>
        <Link to="/menu" here={here} className="button-line">See the menu</Link>
      </div>
    </section>
  );
}
