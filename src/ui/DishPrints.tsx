// Original cut-paper prints of the six dishes, drawn for this site. Colours come from the page tokens.
import type { ReactNode } from 'react';
import type { DishName } from '../../server/data.ts';

const paper = 'var(--paper)';
const signal = 'var(--signal)';
const ink = 'currentColor';

/** Takes the shapes of one print; returns them in the shared frame. */
function Print({ children }: { children: ReactNode }) {
  return (
    <svg className="dish-print" aria-hidden="true" viewBox="0 0 240 180" fill="none" strokeLinecap="round"
      strokeLinejoin="round">
      {children}
    </svg>
  );
}

function Mackerel() {
  return (
    <Print>
      <ellipse cx="120" cy="96" rx="108" ry="68" fill={paper} stroke={ink} strokeWidth="2.5" />
      <ellipse cx="120" cy="96" rx="95" ry="57" stroke={ink} strokeWidth="1" />
      <path d="M30 91C54 62 118 56 170 80l33-20c-2 14-7 25-14 31 7 7 12 18 15 33l-34-22c-46 24-112 20-140-11z"
        fill={ink} />
      <path d="M82 69q9 8 1 16t2 12m13-30q9 8 1 16t2 12m13-29q9 8 1 16t2 11m13-27q9 8 1 15t2 10m13-22q8 7 1 13t2 9"
        stroke={paper} strokeWidth="2.6" />
      <path d="M68 75q15 17 0 37" stroke={paper} strokeWidth="2" />
      <path d="M84 108c25 7 55 6 82-8" stroke={paper} strokeWidth="1.2" />
      <path d="m92 112 7-9m11 11 7-10m11 10 7-11m11 8 7-10" stroke={paper} strokeWidth="1.6" />
      <circle cx="50" cy="88" r="7" fill={paper} />
      <circle cx="49" cy="88" r="3.2" fill={ink} />
      <path d="M31 93q9 4 19 3" stroke={paper} strokeWidth="1.5" />
      <path d="M150 133a30 30 0 0 0 60 0z" fill={signal} stroke={ink} strokeWidth="2.5" />
      <path d="M180 137v22m-4-22-15 16m23-16 15 16" stroke={paper} strokeWidth="2" />
      <g stroke={ink} strokeWidth="2">
        <circle cx="55" cy="136" r="9" />
        <circle cx="55" cy="136" r="4" />
        <circle cx="74" cy="146" r="7" />
      </g>
    </Print>
  );
}

/** Takes a place on the print; returns one leek lying across it. */
function Leek({ at }: { at: string }) {
  return (
    <g transform={at}>
      <path d="M2-3-14-10M2 0h-18M2 3-13 11" stroke={ink} strokeWidth="1.5" />
      <path d="M78-10c34 0 52-15 92-17-20 10-35 19-54 23 24-1 40 2 60 9-30 5-52 4-76 1 16 6 30 13 44 22
        -26-3-46-10-66-18z" fill={ink} />
      <path d="M84-5c25-2 40-10 66-16M86 0c28 1 48 2 74 6M84 4c20 5 36 13 50 20" stroke={paper} strokeWidth="1.1" />
      <rect x="0" y="-12" width="90" height="24" rx="12" fill={paper} stroke={ink} strokeWidth="2.5" />
      <path d="m25-10-9 20M47-10l-9 20M69-10l-9 20" stroke={ink} strokeWidth="5.5" />
      <path d="m30-9-6 14m28-14-6 14" stroke={ink} strokeWidth="1" />
    </g>
  );
}

function Leeks() {
  return (
    <Print>
      <path d="M16 162h208M30 170h180" stroke={ink} strokeWidth="2" />
      <Leek at="translate(30 62) rotate(-7)" />
      <Leek at="translate(46 98) rotate(-7)" />
      <Leek at="translate(32 134) rotate(-7)" />
      <path d="M58 162c-6-10 4-12 3-22 10 7 14 15 8 22zm96 0c-8-12 6-16 5-28 12 9 18 19 10 28zm-22 0c-4-7 3-9 2-15
        7 4 10 10 6 15z" fill={signal} />
      <circle cx="196" cy="140" r="3" fill={signal} />
      <circle cx="207" cy="126" r="2" fill={signal} />
    </Print>
  );
}

/** Takes a place on the print and whether it has opened; returns one mussel. */
function Mussel({ at, open = false }: { at: string; open?: boolean }) {
  return (
    <g transform={at}>
      {open && (
        <>
          <path d="M0 0C16 6 44 26 64 16 62 0 34-8 0 0z" fill={ink} stroke={paper} strokeWidth="2.5" />
          <path d="M10 1c16 2 32 12 46 11-10-9-28-13-46-11z" fill={signal} />
        </>
      )}
      <path d="M0 0C12-26 50-30 66-12 50 8 18 14 0 0z" fill={ink} stroke={paper} strokeWidth="2.5" />
      <path d="M8-1c14-16 34-19 50-11M15 2c14-8 28-13 42-12" stroke={paper} strokeWidth="1.2" />
    </g>
  );
}

function Mussels() {
  return (
    <Print>
      <path d="M84 42c-10-10 8-16-2-28m38 24c-10-10 8-16-2-28m38 32c-10-10 8-16-2-28" stroke={ink}
        strokeWidth="1.8" />
      <Mussel at="translate(40 98) rotate(-24)" />
      <Mussel at="translate(146 76) rotate(26) " />
      <Mussel at="translate(84 80) rotate(-14)" open />
      <Mussel at="translate(56 106) rotate(8)" />
      <Mussel at="translate(182 98) rotate(142)" />
      <Mussel at="translate(104 108) rotate(-30)" open />
      <path d="M26 104h188c-6 44-44 68-94 68s-88-24-94-68z" fill={ink} />
      <path d="M26 104h188" stroke={paper} strokeWidth="2" />
      <path d="M40 120c26 10 134 10 160 0M58 144c22 9 102 9 124 0" stroke={paper} strokeWidth="1.3" />
      <path d="m70 130 8 9 8-9 8 9 8-9 8 9 8-9 8 9 8-9 8 9 8-9 8 9 8-9" stroke={signal} strokeWidth="2" />
      <path d="M188 62c6-22 24-32 40-30-2 20-16 33-40 30zm0 0 30-22" stroke={ink} strokeWidth="2" />
    </Print>
  );
}

function TroutToast() {
  return (
    <Print>
      <path d="M46 62C38 24 96 14 121 30c26-16 82-6 73 32-2 12-10 15-10 28v66c0 8-5 12-12 12H68c-7 0-12-4-12-12V90
        c0-13-8-16-10-28z" fill={paper} stroke={ink} strokeWidth="7" />
      <g fill={ink}>
        <ellipse cx="74" cy="52" rx="4" ry="2.5" />
        <ellipse cx="168" cy="146" rx="5" ry="3" />
        <ellipse cx="78" cy="150" rx="3" ry="2" />
        <ellipse cx="170" cy="54" rx="3" ry="2" />
      </g>
      <g fill={paper} stroke={ink} strokeWidth="2.5">
        <circle cx="86" cy="76" r="23" />
        <circle cx="152" cy="124" r="23" />
      </g>
      <g stroke={ink} strokeWidth="3.5" strokeDasharray="0 9">
        <circle cx="86" cy="76" r="11" />
        <circle cx="152" cy="124" r="11" />
      </g>
      <g fill={signal} stroke={ink} strokeWidth="2.5">
        <path d="m74 120 20-18 18 4 4 16-22 14z" />
        <path d="m102 100 18-20 22 2 2 16-22 16z" />
        <path d="m128 76 22-16 20 10-6 18-24 6z" />
        <path d="m100 130 24-16 16 8-10 18-22 4z" />
        <path d="m136 100 26-12 12 14-18 16-18-4z" />
      </g>
      <path d="m84 122 14-10m-8 18 16-11m4-24 14-12m-8 20 14-11m2-16 16-10m-8 18 14-7m-52 47 14-9m16-19 16-7"
        stroke={paper} strokeWidth="1.8" />
      <g stroke={ink} strokeWidth="1.8">
        <path d="M118 66q10-14 26-18m-18 10-4-11m9 6 8 2m-2-9-2-9m6 6 10 1" />
        <path d="M74 134q-2 12-16 18m12-11-11-3m7 9 1 11m-5-6-11 2" />
        <path d="M164 92q14-2 22 8m-15-9 6-8m2 11 10-3" />
      </g>
    </Print>
  );
}

function Halloumi() {
  return (
    <Print>
      <path d="M130 118A19 19 0 0 1 119 149A19 19 0 0 1 90 165A19 19 0 0 1 58 160A19 19 0 0 1 37 134
        A19 19 0 0 1 37 102A19 19 0 0 1 58 76A19 19 0 0 1 90 71A19 19 0 0 1 119 87A19 19 0 0 1 130 118z"
        fill={signal} stroke={ink} strokeWidth="6" />
      <circle cx="82" cy="118" r="23" fill={paper} stroke={ink} strokeWidth="2.5" />
      <path d="M82 103v7m12 1-5 6m7 11-7-3m-3 14-3-7m-13 3 5-6m-9-11 8 2m1-13 4 6" stroke={ink} strokeWidth="4" />
      <g transform="translate(112 30) rotate(-9)">
        <rect width="86" height="56" rx="9" fill={paper} stroke={ink} strokeWidth="3" />
        <path d="M24 3 8 40M52 3 30 53M80 3 58 53M82 33l-9 20" stroke={ink} strokeWidth="6" />
      </g>
      <g transform="translate(126 94) rotate(10)">
        <rect width="86" height="56" rx="9" fill={paper} stroke={ink} strokeWidth="3" />
        <path d="M24 3 8 40M52 3 30 53M80 3 58 53M82 33l-9 20" stroke={ink} strokeWidth="6" />
      </g>
      <g fill={ink}>
        <path d="M64 30c10 2 16 10 14 18-10-2-16-10-14-18zM222 76c2 10-4 18-12 20-2-10 4-18 12-20zM22 58c10-4 20 0 22 6
          -10 4-20 0-22-6zM152 160c10-4 18-2 22 4-8 6-18 4-22-4z" />
      </g>
      <path d="M22 40c14-22 26 4 42-16s26-8 40-6" stroke={ink} strokeWidth="1.8" />
    </Print>
  );
}

function CocoaPot() {
  return (
    <Print>
      <path d="M18 166h204" stroke={ink} strokeWidth="2" />
      <path d="M46 78h116l-12 74c-2 10-22 14-46 14s-44-4-46-14z" fill={ink} />
      <path d="M64 100l6 54m16-48 3 56m15-55v57m18-57-3 56m21-60-6 54" stroke={paper} strokeWidth="1.4" />
      <ellipse cx="104" cy="78" rx="62" ry="24" fill={paper} stroke={ink} strokeWidth="3" />
      <ellipse cx="104" cy="79" rx="50" ry="17" fill={ink} />
      <path d="M82 80c4-10 38-14 46-3 6 9-26 13-30 5-3-7 16-8 18-3" stroke={paper} strokeWidth="3.5" />
      <path d="m70 76 4-4 4 4-4 4zm56 10 4-4 4 4-4 4zm12-16 3-3 3 3-3 3z" fill={paper} />
      <path d="M100 30c8 11 12 17 12 23a12 12 0 0 1-24 0c0-6 4-12 12-23z" fill={signal} stroke={ink}
        strokeWidth="2.5" />
      <g transform="rotate(-58 190 110)">
        <ellipse cx="152" cy="110" rx="17" ry="12" fill={ink} />
        <path d="M168 110h66" stroke={ink} strokeWidth="7" />
        <path d="M143 107q8-5 16-1" stroke={paper} strokeWidth="1.5" />
      </g>
      <path d="m26 128 5-5 5 5-5 5zm12 22 4-4 4 4-4 4zm160 6 4-4 4 4-4 4z" fill={ink} />
    </Print>
  );
}

export const dishPrints: Record<DishName, () => ReactNode> = {
  'Charred mackerel': Mackerel,
  'Ember leeks': Leeks,
  'Harbour mussels': Mussels,
  'Smoked trout toast': TroutToast,
  'Grilled halloumi': Halloumi,
  'Salted cocoa pot': CocoaPot,
};
