export function Xiaoxun({ className, working = false }: { className: string; working?: boolean }) {
  const eyeY = working ? 38 : 31;

  return <svg className={`xiaoxun ${className}`} viewBox="0 0 96 88" width="96" height="88"
    aria-hidden="true" focusable="false">
    <g className="xiaoxun-ink" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <path d="M26 64v8c0 7 3 12 8 12s8-5 8-12v-8" />
      <path d="M54 64v8c0 7 3 12 8 12s8-5 8-12v-8" />
      <path d="M26 69C13 67 6 60 6 46 6 22 24 3 48 3s42 19 42 43c0 14-7 21-20 23M42 69h12" />
      <ellipse className="xiaoxun-eye" cx="34" cy={eyeY} rx="2.15" ry="3.1" />
      <ellipse className="xiaoxun-eye" cx="62" cy={eyeY} rx="2.15" ry="3.1" />
      <path fill="none" strokeWidth="1.65" d={`M45 ${eyeY + 6}q3 2.4 6 0`} />
      {working ? <>
        <path className="xiaoxun-book" d="M48 54c-7-4-15-6-22-5v17c7-1 15 1 22 5 7-4 15-6 22-5V49c-7-1-15 1-22 5v17" />
        <path className="xiaoxun-page" strokeWidth="1.3" d="M48 54q7-7 18-7l2 16q-12 1-20 8Z" />
        <path d="M23 54c5 0 10 3 10 7s-5 6-10 5m50-12c-5 0-10 3-10 7s5 6 10 5" />
      </> : <path fill="none" d="M19 54c6 3 11 7 11 11 0 2-2 4-4 4m51-15c-6 3-11 7-11 11 0 2 2 4 4 4" />}
    </g>
  </svg>;
}
