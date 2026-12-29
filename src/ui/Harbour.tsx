// The harbour page: a drawn view of the grill on its pier, and three plain notes about it, each with a drawing.
import { houseNotes } from '../../server/data.ts';
import { dishPrints } from './DishPrints.tsx';
import { Link } from './router.tsx';

const paper = 'var(--paper)';
const signal = 'var(--signal)';
const ink = 'var(--ink)';

const scene = 'Drawing of a small grill house with lit windows on a pier, boats, a lighthouse and a setting sun.';

/**
 * Takes the part of the drawing to show and whether it only decorates; returns the harbour print. The whole
 * drawing keeps its middle third in view on a narrow screen.
 */
export function HarbourPrint({ viewBox = '0 0 1200 360', decorative = false }: {
  viewBox?: string; decorative?: boolean;
}) {
  return (
    <svg className="harbour-print" role={decorative ? undefined : 'img'} viewBox={viewBox}
      preserveAspectRatio="xMidYMax slice" fill="none" strokeLinecap="round" strokeLinejoin="round"
      aria-label={decorative ? undefined : scene} aria-hidden={decorative || undefined}>
      <path d="M612 248a108 108 0 0 1 216 0z" fill={signal} />
      <path d="M626 205h188m-200 14h212m-218 14h224" stroke={ink} strokeWidth="3" />
      <g stroke={paper} strokeWidth="1.2" opacity=".4">
        <path d="M40 74h180m-128 12h140M560 52h170m-110 12h180M900 112h220m-160 12h90M250 40h70" />
      </g>
      <g stroke={paper} strokeWidth="2.5">
        <path d="M596 84q12-13 24 0 12-13 24 0M668 112q9-10 18 0 9-10 18 0M546 128q7-8 14 0 7-8 14 0" />
      </g>
      <path d="M0 248h180c40-22 66-20 96 0M1020 248c46-30 96-44 180-36" stroke={paper} strokeWidth="2" />

      <path d="M448 104c-18-14 16-24-2-40s8-26-4-42m22 76c-12-12 18-20 4-36" stroke={paper} strokeWidth="2.5" />
      <path d="M434 108h32v50h-32z" fill={paper} />
      <path d="M310 248v-92l78-58 112 58v92z" fill={paper} />
      <path d="M294 164 388 94l128 70" stroke={paper} strokeWidth="11" />
      <path d="M294 164 388 94l128 70" stroke={ink} strokeWidth="2" />
      <path d="M388 92V66" stroke={paper} strokeWidth="2.5" />
      <path d="M366 64q18-16 36-4l12-8v18l-12-6q-18 11-36 0z" fill={signal} />
      <g fill={signal} stroke={ink} strokeWidth="4">
        <path d="M332 182h38v36h-38zM386 182h38v36h-38zM440 182h38v36h-38z" />
      </g>
      <path d="M351 182v36m54-36v36m54-36v36" stroke={ink} strokeWidth="2" />
      <path d="M372 248v-20h24v20" fill={ink} />
      <path d="M322 164h166" stroke={ink} strokeWidth="2" />

      <path d="M256 250h320" stroke={paper} strokeWidth="9" />
      <path d="M272 256v58m64-58v58m64-58v58m64-58v58m64-58v58m36-58v44M272 262l64 40m0-40-64 40m192-40 64 40
        m0-40-64 40" stroke={paper} strokeWidth="3" />

      <g>
        <path d="M760 268h150l-24 32h-104z" fill={paper} />
        <path d="M772 280h124" stroke={signal} strokeWidth="5" />
        <path d="M826 268V128" stroke={paper} strokeWidth="4" />
        <path d="M832 136c40 34 56 76 58 118h-58z" fill={paper} />
        <path d="M820 150c-28 30-42 66-48 104h48z" stroke={paper} strokeWidth="2.5" />
      </g>
      <path d="M966 252h64l-11 15h-42zM998 252v-52l26 44z" fill={paper} />
      <g>
        <path d="M1112 236l10-118h30l10 118z" fill={paper} />
        <path d="M1119 156h36m-39 36h42" stroke={ink} strokeWidth="11" />
        <path d="M1118 118h38m-32 0v-22h26v22" stroke={paper} strokeWidth="3" />
        <path d="M1129 100h16v18h-16z" fill={signal} />
        <path d="m1129 96 8-11 8 11" fill={paper} />
        <path d="m1112 106-70-12m70 24-60 8" stroke={signal} strokeWidth="2" />
      </g>
      <g stroke={signal} strokeWidth="3">
        <path d="M664 262h112m-86 14h62m-40 14h22m-38 14h50M338 326h30m24 0h24m28 8h32" />
      </g>
      <g stroke={paper} strokeWidth="2">
        <path d="M30 278h90m60 26h70M84 330h60m440-52h54m-20 50h80m70-22h60m40 30h90m-10-58h70m30 26h50M232 278h26
          M500 338h60m330-14h44" />
      </g>
    </svg>
  );
}

/** Takes nothing; returns a drawing of a table laid for two under a window with the sun on the water. */
function TablePrint() {
  return (
    <svg className="dish-print" aria-hidden="true" viewBox="0 0 240 180" fill="none" strokeLinecap="round"
      strokeLinejoin="round">
      <path d="M62 14h116v76H62z" fill={paper} stroke={ink} strokeWidth="6" />
      <path d="M96 72a24 24 0 0 1 48 0z" fill={signal} />
      <path d="M68 72h104M82 81h30m22 0h28M120 17v40" stroke={ink} strokeWidth="3" />
      <path d="M22 112h196l12 22H10z" fill={ink} />
      <path d="M40 134v34m160-34v34" stroke={ink} strokeWidth="8" />
      <g fill={paper} stroke={ink} strokeWidth="4">
        <ellipse cx="66" cy="116" rx="30" ry="9" />
        <ellipse cx="174" cy="116" rx="30" ry="9" />
      </g>
      <path d="M108 72h24l-3 20q-9 7-18 0zm12 24v18m-10 0h20" fill={paper} stroke={ink} strokeWidth="4" />
    </svg>
  );
}

// One drawing for each note, in the notes' order: the grill, the room, the pot.
const noteDrawings = [dishPrints['Ember leeks'], TablePrint, dishPrints['Harbour mussels']];

/** Takes the open page; returns the harbour page. */
export function Harbour({ here }: { here: string }) {
  return (
    <section className="harbour" aria-labelledby="harbour-heading">
      <div className="page-width">
        <h1 id="harbour-heading" tabIndex={-1}>By the water</h1>
      </div>
      <HarbourPrint />
      <ul className="page-width house-notes">
        {houseNotes.map((note, index) => {
          const Drawing = noteDrawings[index];
          return (
            <li key={note.title}>
              <div className="plate"><Drawing /></div>
              <div>
                <h2>{note.title}</h2>
                <p>{note.text}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="page-width page-actions">
        <Link to="/book" here={here} className="button-solid">Book a table</Link>
        <Link to="/menu" here={here} className="text-link">See the menu</Link>
      </div>
    </section>
  );
}
