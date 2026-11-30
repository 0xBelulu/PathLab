import type { RefObject } from "react";

export function SectionHeading({
  id,
  index,
  code,
  title,
  subtitle,
}: {
  id: string;
  index: string;
  code: string;
  title: string;
  subtitle: string;
}) {
  return (
    <header className="about-section-head">
      <p className="about-section-kicker">
        <span className="about-kicker-rule" aria-hidden="true" />
        <span>{index} · {code}</span>
      </p>
      <div className="about-section-title-row">
        <h2 id={id}>{title}</h2>
        <p className="about-section-sub">{subtitle}</p>
      </div>
    </header>
  );
}

export function TrailDivider({
  containerRef,
  revealed,
}: {
  containerRef?: RefObject<HTMLDivElement | null>;
  revealed: boolean;
}) {
  return (
    <div
      ref={containerRef}
      className="about-trail"
      data-section-reveal={revealed ? "visible" : "idle"}
      aria-hidden="true"
    >
      <svg viewBox="0 0 640 36" preserveAspectRatio="none" fill="none">
        <path
          className="about-trail-path"
          d="M12 20C140 8 232 30 330 17S510 8 628 21"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeDasharray="2 7"
          strokeLinecap="round"
        />
        <circle className="about-trail-dot is-start" cx="12" cy="20" r="2.5" fill="currentColor" opacity=".5" />
        <circle className="about-trail-dot is-mid" cx="330" cy="17" r="3" fill="#b3222a" opacity=".68" />
        <circle className="about-trail-dot is-end" cx="628" cy="21" r="2.5" fill="currentColor" opacity=".5" />
      </svg>
    </div>
  );
}
