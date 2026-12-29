// Original cut-paper illustrations for the Quillfish board.
export function FishMark({ className }: { className?: string }) {
  return (
    <svg className={className} aria-hidden="true" viewBox="0 0 58 32" fill="currentColor">
      <path d="M1 16c6-2 12-9 24-8l10-6-2 7 10 4 14-9-4 12 4 12-14-9-11 4-6 7-1-6C12 25 7 20 1 18z" />
      <circle cx="11" cy="15" r="1.7" fill="var(--paper)" />
      <path d="M17 12q4 5 1 9" fill="none" stroke="var(--paper)" strokeWidth="1.4" />
    </svg>
  );
}

export function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return (
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
      {diagonal ? <path d="M4 16 16 4M5 4h11v11" /> : <path d="M2 10h15m-6-6 6 6-6 6" />}
    </svg>
  );
}

export function FishPrint() {
  return (
    <svg className="fish-print" aria-hidden="true" viewBox="0 0 606 344" fill="none">
      <defs>
        <pattern id="print-hatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(31)">
          <path d="M2 0v10m4-10v10" stroke="var(--paper)" strokeWidth=".8" />
        </pattern>
        <clipPath id="fish-flank">
          <path d="M130 162c64-57 166-69 278-39l30 18c-100-16-169 1-224 51-24-13-47-23-84-30z" />
        </clipPath>
      </defs>
      <g stroke="currentColor" strokeWidth="1" opacity=".31">
        <path d="M16 286h575m-575 9h575M46 302v7m24-7v4m24-4v7m24-7v4m24-4v7m24-7v4m24-4v7m24-7v4
          m24-4v7m24-7v4m24-4v7m24-7v4m24-4v7m24-7v4m24-4v7m24-7v4m24-4v7m24-7v4m24-4v7m24-7v4m24-4v7m24-7v4" />
        <path d="M42 83h98m-18-9h34m288 154h117m-28 8h42M55 249h95m-76 8h49M376 81h51m-26-8h55" />
      </g>
      <circle cx="490" cy="92" r="44" fill="var(--signal)" />
      <path d="M433 92h113m-57-57v111" stroke="var(--paper)" strokeWidth="1.3" />
      <g fill="currentColor">
        <path d="M34 179c28-13 53-22 78-41 37-28 84-43 133-48l15 1 21-21 1 18 29-24-2 27 33-20-8 27
          28-12-9 20c65 10 112 37 147 42 23-9 47-29 77-32l-13 25-12 29 9 16 14 20-19-1
          c-27-5-46-16-62-22-35 12-67 29-110 37c5 10 13 22 27 28-32 3-59-1-86-26c-36 5-85 5-120 0
          c6 13 23 25 46 29-33 3-64-5-77-41c-39-8-60-23-88-30C66 198 43 199 29 192c-8-4-4-10 5-13z" />
        <path d="m181 94 27-14-8 16m-32 5 22-18-7 18m-31 11 17-17-5 14m59-20 30-17-8 18" />
      </g>
      <g clipPath="url(#fish-flank)">
        <rect x="129" y="103" width="312" height="90" fill="url(#print-hatch)" />
      </g>
      <g stroke="var(--paper)" strokeLinecap="round">
        <path d="M37 188c36-5 62 8 90 8m-4-55c20 14 29 36 21 59m-2-62c24 16 31 37 21 55" strokeWidth="2.3" />
        <path d="M122 173c-9 12-25 14-35 8m69 22c43 13 95 12 134 9 64-5 125-15 178-38
          m-309 33c43 10 91 11 120 10m32-2c45-4 110-20 153-37" strokeWidth="1.2" />
        <path d="M177 180c24 0 57 13 80 41-32-5-56-17-80-41zm10 4 30 20m-14-15 34 24m-8-18 25 23
          M184 222c10 12 25 21 47 25m-34-23c8 8 17 12 25 15
          M338 225c15 12 33 18 55 20m-40-22c12 9 25 14 35 16
          M500 152c21-5 44-20 66-29m-60 34 53-19m-50 23 44-13m-43 20 37-4m-38 9 44 7m-47-3 53 15
          m-56-11 63 23" strokeWidth="1.15" />
        <path d="M217 155l9-5m4 2 10-5m6 0 10-5m5 1 10-4m8 0 11-3m6 1 9-3m9 1 10-3m10 2 10-2m8 2 11-1
          m-151 36 10-6m9 0 11-5m9 1 15-6m5 1 11-4m11 0 13-4m11 2 10-4m11 3 13-3m11 2 13-2m11 2 16-1
          m-137 40 13-3m9 1 11-4m9 2 15-3m10 0 16-4m9 1 13-4m8-1 9-3m9-1 12-4m7-2 14-3"
          strokeWidth="1.45" />
        <path d="m245 98 14-9m3 9 15-16m2 17 23-23m-2 26 26-21m-8 22 24-15m-7 19 18-13" strokeWidth="1.3" />
      </g>
      <path d="M83 164c5-11 17-14 27-9 4 8-2 18-11 19-7 1-12-3-16-10z" fill="var(--paper)" />
      <circle cx="98" cy="163" r="6" fill="currentColor" />
      <circle cx="96" cy="161" r="1.6" fill="var(--paper)" />
      <path d="m58 176 14-5m10 19h12m30 17 13 4" stroke="var(--paper)" strokeWidth="1.4" />
      <g stroke="var(--signal)" strokeWidth="2">
        <path d="M29 276h41m-27-6h20m473-15h38m-23 6h12m-441-143h12m-3-6v12" />
      </g>
    </svg>
  );
}
