import { useId } from 'react';

export function ArrowIcon({ size = 15, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M3.25 8h9.5M8.75 4l4 4-4 4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Field-atlas contour geometry shared by the static SVG fallback and the interactive canvas. */
export const heroContours = [
  'M-9 145c81-37 111 8 172-30 49-30 48-79 111-83 70-5 98 20 152-22l22-18',
  'M-5 171c69-29 132 5 183-38 44-37 44-77 106-79 55-2 100 20 155-25l39-37',
  'M-2 200c55-17 118 2 178-32 52-30 57-89 115-93 70-5 97 25 162-22 34-26 40-43 58-63',
  'M-15 236c58-22 134-10 188-36 61-29 78-96 130-100 68-6 89 22 165-24 39-25 45-58 81-84',
  'M-7 273c50-14 126-22 192-46 60-22 74-93 142-104 57-9 87 18 160-27 35-21 46-48 72-71 26-23 72-28 121-19',
  'M-5 302c58-18 136-20 203-56 60-32 74-86 137-95 67-10 100-1 149-23 48-22 57-55 94-81 25-17 60-21 109-15',
  'M-5 330c65-22 144-24 215-67 54-32 81-72 155-81 86-10 103-5 151-37 42-28 50-53 90-64 28-8 60-6 87-2',
  'M-5 360c76-24 131-18 192-48 62-30 84-79 155-99 35-10 72-6 107-11 54-7 93-34 117-55 40-36 78-38 123-32',
  'M-5 393c61-30 143-19 214-62 44-26 60-62 115-79 55-17 108-6 158-24 47-17 77-38 101-60 23-22 60-30 104-26',
  'M-5 420c67-27 157-25 221-65 60-38 75-71 148-80 58-8 88-3 132-18 55-18 89-51 113-61 24-10 47-15 80-14',
  'M12 459c55-29 110-33 160-51 73-25 108-90 179-106 55-12 111-6 150-18 54-16 93-38 122-58 21-14 51-16 69-19',
  'M81 460c62-20 112-21 158-60 45-38 60-64 120-72 51-7 109-5 167-29 77-33 91-62 158-64',
  'M141 462c84-16 94-50 151-87 68-43 137-22 215-47 86-28 109-65 179-65',
  'M204 462c71-20 99-68 164-80 62-11 111-13 161-36 64-29 109-37 158-44',
  'M273 461c59-39 67-45 111-52 65-10 104-15 167-48 50-27 96-27 141-31',
  'M367 461c34-25 65-26 112-38 47-12 96-51 147-57 25-4 39-5 67-5',
] as const;

/** Corner spill contours: faint brown survey lines kept outside the main contour field. */
export const heroMargins = [
  'M-1 94c60-26 113 0 156-37 21-18 24-44 44-61',
  'M-9 121c58-26 114 0 160-30 40-26 40-62 76-81l25-13',
  'M521 452c53-32 93-48 160-56',
  'M583 453c37-25 62-33 97-36',
] as const;

/** Soft terrain washes shared by the static SVG fallback and the animated canvas. */
export const heroBands = [
  { d: 'M-8 302c69-32 134-25 208-63 48-25 66-73 123-92s101-5 159-31c42-19 58-53 97-67 34-12 70-10 109-3v241c-55 6-89 23-134 52s-109 39-160 43c-91 8-106 57-191 78H-8Z', fill: '#c7d4b9', opacity: 0.68 },
  { d: 'M-8 373c64-21 124-21 174-44 67-30 80-95 163-115 48-12 86-6 142-22 48-13 82-68 141-73 30-3 50 0 79 4v127c-78 8-114 53-192 81-65 22-114 10-174 30-55 19-85 49-126 63-72 26-152 19-206 38Z', fill: '#a2b79b', opacity: 0.4 },
  { d: 'M28 452c73-36 142-22 198-66 51-40 68-73 145-88 45-9 89-4 134-18 59-18 91-55 148-62l36-3v88c-120 10-151 69-257 83-65 8-105 23-137 45l-28 23Z', fill: '#b7c6aa', opacity: 0.55 },
  { d: 'M-6 113c54-31 109 3 159-31 38-26 30-64 83-81h173c-75 59-144 24-181 91-26 47-70 51-109 48C61 136 23 151-6 156Z', fill: '#f3ebd3', opacity: 0.62 },
] as const;

/** Base terrain washes for the Hero map. The contour layer sits above this and below the overlay. */
export function HeroTerrainBase({ className, live = false }: { className?: string; live?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const ground = `${uid}-ground`;
  const wash = `${uid}-wash`;

  return (
    <svg
      className={className}
      viewBox="0 0 680 450"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={ground} x1="8%" y1="90%" x2="90%" y2="10%">
          <stop stopColor="#dde3cb" />
          <stop offset=".58" stopColor="#eaeccf" />
          <stop offset="1" stopColor="#f2ecda" />
        </linearGradient>
        <radialGradient id={wash} cx="38%" cy="36%" r="54%">
          <stop stopColor="#f5e3d8" stopOpacity=".58" />
          <stop offset=".6" stopColor="#eddcc9" stopOpacity=".18" />
          <stop offset="1" stopColor="#eddcc9" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="680" height="450" fill={`url(#${ground})`} />
      {!live && (
        <>
          {heroBands.map((band) => (
            <path d={band.d} key={band.d} fill={band.fill} opacity={band.opacity} />
          ))}
          <rect width="680" height="450" fill={`url(#${wash})`} />
          <g stroke="#698268" strokeWidth=".9" strokeOpacity=".58" fill="none">
            {heroContours.map((path, i) => (
              <path d={path} key={path} opacity={i % 3 === 1 ? '.62' : '1'} />
            ))}
          </g>
        </>
      )}
    </svg>
  );
}

/** Survey annotations, grid and grain layered above the animated contour canvas. */
export function HeroTerrainOverlay({ className, live = false }: { className?: string; live?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const grid = `${uid}-grid`;
  const grain = `${uid}-grain`;

  return (
    <svg
      className={className}
      viewBox="0 0 680 450"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <pattern id={grid} width="34" height="34" patternUnits="userSpaceOnUse">
          <path d="M34 0H0V34" fill="none" stroke="#6b7e62" strokeWidth=".65" strokeOpacity=".22" />
          <path d="M0 8.5h3m-3 8.5h3m-3 8.5h3M8.5 0v3m8.5-3v3m8.5-3v3" fill="none" stroke="#6b7e62" strokeWidth=".55" strokeOpacity=".15" />
        </pattern>
        <pattern id={grain} width="9" height="11" patternUnits="userSpaceOnUse">
          <circle cx="1.6" cy="2.8" r=".42" fill="#4f5e42" opacity=".14" />
          <circle cx="6.2" cy="7.6" r=".48" fill="#7d6d49" opacity=".16" />
        </pattern>
      </defs>
      <rect width="680" height="450" fill={`url(#${grid})`} />
      {!live && (
        <g stroke="#698268" strokeWidth=".9" strokeOpacity=".58" fill="none">
          {heroMargins.map((path) => (
            <path d={path} key={path} stroke="#8e7f63" opacity=".56" />
          ))}
        </g>
      )}
      {/* Faint exploratory trails linking the three starter coordinates */}
      <g fill="none" strokeLinecap="round">
        <path
          d="M163 306c42-48 44-99 88-144 46-47 109 64 191 108"
          stroke="#9d4837"
          strokeWidth="1.3"
          strokeOpacity=".44"
          strokeDasharray="2.5 5.5"
        />
        <path
          d="M251 162c69-18 124-52 197-53"
          stroke="#526a52"
          strokeWidth="1.1"
          strokeOpacity=".36"
          strokeDasharray="2 5"
        />
      </g>
      <rect width="680" height="450" fill={`url(#${grain})`} />
      {/* Perimeter surveying ruler ticks */}
      <g stroke="#5b6e56" strokeWidth=".75" opacity=".45">
        <path d="M68 12v6m68-6v6m68-6v6m68-6v6m68-6v6m68-6v6m68-6v6m68-6v6m68-6v6" />
        <path d="M68 432v6m68-6v6m68-6v6m68-6v6m68-6v6m68-6v6m68-6v6m68-6v6m68-6v6" />
        <path d="M12 75h6m-6 75h6m-6 75h6m-6 75h6m-6 75h6" />
        <path d="M662 75h6m-6 75h6m-6 75h6m-6 75h6m-6 75h6" />
      </g>
      <g stroke="#536750" strokeWidth=".85" fill="none" opacity=".62">
        <path d="M51 66h10m-5-5v10m79 18h8m-4-4v8m379 258h9m-4.5-4.5v9m49-28h7m-3.5-3.5v7" />
        <circle cx="606" cy="72" r="19" strokeOpacity=".5" />
        <circle cx="606" cy="72" r="24" strokeDasharray="1.5 3.5" strokeOpacity=".36" />
        <path d="M606 48v48m-24-24h48m-24-16 5.5 16-5.5 16-5.5-16 5.5-16Z" />
        <path d="m606 56 5.5 16h-11Z" fill="#536750" />
      </g>
      <g fill="#4c6049" fontSize="8" fontFamily="monospace" letterSpacing="1.6" opacity=".7">
        <text x="606" y="42" textAnchor="middle" fontWeight="600">N</text>
        <text x="44" y="378">160m</text>
        <text x="550" y="317" transform="rotate(-16 550 317)">220m</text>
        <text x="176" y="186" transform="rotate(-18 176 186)">140m</text>
      </g>
    </svg>
  );
}

/** Distinct archival survey map for the Journey finale, echoing the in-app Atlas dot grid & soft watercolor washes. */
export function AtlasFinishSvg({ className }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const dots = `${uid}-dots`;
  const washSage = `${uid}-sage`;
  const washWarm = `${uid}-warm`;

  return (
    <svg
      className={className}
      viewBox="0 0 680 420"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <pattern id={dots} width="18" height="18" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r=".75" fill="#6d6452" opacity=".18" />
        </pattern>
        <radialGradient id={washSage} cx="28%" cy="68%" r="52%">
          <stop stopColor="#c5d6ba" stopOpacity=".56" />
          <stop offset="1" stopColor="#c5d6ba" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={washWarm} cx="70%" cy="30%" r="48%">
          <stop stopColor="#efd5c2" stopOpacity=".52" />
          <stop offset="1" stopColor="#efd5c2" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="680" height="420" fill={`url(#${washSage})`} />
      <rect width="680" height="420" fill={`url(#${washWarm})`} />
      <rect width="680" height="420" fill={`url(#${dots})`} />
      <g stroke="#6c8166" strokeOpacity=".48" strokeWidth="1.05" fill="none">
        <path d="M-20 292C96 254 152 308 250 245S392 252 496 172 598 148 702 92" />
        <path d="M-20 326C106 286 158 344 268 278S408 286 520 202 628 182 706 126" />
        <path d="M-24 222C86 186 136 236 226 176S376 196 468 118 594 102 706 42" />
        <path d="M-20 158C86 124 134 166 212 114S352 132 438 68 566 54 690 -8" opacity=".7" />
      </g>
      <g stroke="#61755d" strokeWidth=".85" opacity=".45" fill="none">
        <path d="M62 346h9m-4.5-4.5v9M598 334h9m-4.5-4.5v9M114 96h8m-4-4v8" />
      </g>
      {/* Route links connecting recorded exploration stations */}
      <g fill="none" strokeLinecap="round">
        <path
          d="M142 260C205 244 252 214 340 210C410 206 424 128 422 109"
          stroke="#6b8065"
          strokeWidth="1.35"
          strokeOpacity=".54"
          strokeDasharray="3 6"
        />
        <path
          d="M340 210C372 248 394 294 395 315"
          stroke="var(--accent)"
          strokeWidth="1.4"
          strokeOpacity=".46"
          strokeDasharray="2.5 5.5"
        />
      </g>
      <g fill="#6d6454" fontSize="8" fontFamily="monospace" letterSpacing="1.4" opacity=".62">
        <text x="580" y="34">ATLAS · ARCHIVE</text>
      </g>
    </svg>
  );
}
