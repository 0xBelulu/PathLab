import s from './journey-canvas.module.css';

export default function GuideCursor() {
  return (
    <span className={s.guide} aria-hidden="true" data-journey-cursor>
      <svg width="23" height="27" viewBox="0 0 23 27" fill="none">
        <path d="M2 2v19l5-4 3.6 7.6 3.4-1.6-3.5-7.6 6.9-.6Z" fill="#fffdf6" stroke="#263731" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
