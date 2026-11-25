import motion from './atlas-motion.module.css';
import chapter from './chapter.module.css';
import { useId } from "react";
import styles from "./hero.module.css";

const starts = [
  { id: "switch", title: "想换条路", className: styles.switchPin },
  { id: "hobby", title: "喜欢，但不擅长", className: styles.hobbyPin },
  { id: "goal", title: "没有大目标", className: styles.goalPin },
] as const;

const contours = [
  "M-9 145c81-37 111 8 172-30 49-30 48-79 111-83 70-5 98 20 152-22l22-18",
  "M-5 171c69-29 132 5 183-38 44-37 44-77 106-79 55-2 100 20 155-25l39-37",
  "M-2 200c55-17 118 2 178-32 52-30 57-89 115-93 70-5 97 25 162-22 34-26 40-43 58-63",
  "M-15 236c58-22 134-10 188-36 61-29 78-96 130-100 68-6 89 22 165-24 39-25 45-58 81-84",
  "M-7 273c50-14 126-22 192-46 60-22 74-93 142-104 57-9 87 18 160-27 35-21 46-48 72-71 26-23 72-28 121-19",
  "M-5 302c58-18 136-20 203-56 60-32 74-86 137-95 67-10 100-1 149-23 48-22 57-55 94-81 25-17 60-21 109-15",
  "M-5 330c65-22 144-24 215-67 54-32 81-72 155-81 86-10 103-5 151-37 42-28 50-53 90-64 28-8 60-6 87-2",
  "M-5 360c76-24 131-18 192-48 62-30 84-79 155-99 35-10 72-6 107-11 54-7 93-34 117-55 40-36 78-38 123-32",
  "M-5 393c61-30 143-19 214-62 44-26 60-62 115-79 55-17 108-6 158-24 47-17 77-38 101-60 23-22 60-30 104-26",
  "M-5 420c67-27 157-25 221-65 60-38 75-71 148-80 58-8 88-3 132-18 55-18 89-51 113-61 24-10 47-15 80-14",
  "M12 459c55-29 110-33 160-51 73-25 108-90 179-106 55-12 111-6 150-18 54-16 93-38 122-58 21-14 51-16 69-19",
  "M81 460c62-20 112-21 158-60 45-38 60-64 120-72 51-7 109-5 167-29 77-33 91-62 158-64",
  "M141 462c84-16 94-50 151-87 68-43 137-22 215-47 86-28 109-65 179-65",
  "M204 462c71-20 99-68 164-80 62-11 111-13 161-36 64-29 109-37 158-44",
  "M273 461c59-39 67-45 111-52 65-10 104-15 167-48 50-27 96-27 141-31",
  "M367 461c34-25 65-26 112-38 47-12 96-51 147-57 25-4 39-5 67-5",
] as const;

const title = ["让一个问题，", "长出更多可能。"] as const;
const intro = "带一个还没想清的问题来。从知乎上的亲历出发，往你想去的方向探索。";

function TopoMap() {
  const uid = useId().replace(/:/g, "");
  const grid = uid + "-grid";
  const grain = uid + "-grain";
  const ground = uid + "-ground";

  return (
    <figure className={`${styles.figure} ${motion.mapGroup}`}>
      <div className={styles.map}>
        <svg
          className={styles.topography}
          viewBox="0 0 680 450"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <pattern id={grid} width="36" height="36" patternUnits="userSpaceOnUse">
              <path d="M36 0H0V36" fill="none" stroke="#6e8066" strokeWidth=".7" strokeOpacity=".28" />
              <path d="M0 9h4m-4 9h4m-4 9h4M9 0v4m9-4v4m9-4v4" fill="none" stroke="#6e8066" strokeWidth=".58" strokeOpacity=".16" />
            </pattern>
            <pattern id={grain} width="7" height="9" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="2.5" r=".40" fill="#515f44" opacity=".15" />
              <circle cx="4.8" cy="6.2" r=".47" fill="#7b6f49" opacity=".18" />
            </pattern>
            <linearGradient id={ground} x1="9%" y1="88%" x2="88%" y2="12%">
              <stop stopColor="#dbe1c8" />
              <stop offset=".59" stopColor="#e6e9d6" />
              <stop offset="1" stopColor="#eee9d6" />
            </linearGradient>
          </defs>
          <rect width="680" height="450" fill={`url(#${ground})`} />
          <path d="M-8 302c69-32 134-25 208-63 48-25 66-73 123-92s101-5 159-31c42-19 58-53 97-67 34-12 70-10 109-3v241c-55 6-89 23-134 52s-109 39-160 43c-91 8-106 57-191 78H-8Z" fill="#c4d1b6" opacity=".73" />
          <path d="M-8 373c64-21 124-21 174-44 67-30 80-95 163-115 48-12 86-6 142-22 48-13 82-68 141-73 30-3 50 0 79 4v127c-78 8-114 53-192 81-65 22-114 10-174 30-55 19-85 49-126 63-72 26-152 19-206 38Z" fill="#9eb497" opacity=".44" />
          <path d="M28 452c73-36 142-22 198-66 51-40 68-73 145-88 45-9 89-4 134-18 59-18 91-55 148-62l36-3v88c-120 10-151 69-257 83-65 8-105 23-137 45l-28 23Z" fill="#b5c3a8" opacity=".61" />
          <path d="M-6 113c54-31 109 3 159-31 38-26 30-64 83-81h173c-75 59-144 24-181 91-26 47-70 51-109 48C61 136 23 151-6 156Z" fill="#efe7ce" opacity=".54" />
          <rect width="680" height="450" fill={`url(#${grid})`} />
          <g stroke="#6b846a" strokeWidth=".95" strokeOpacity=".67" fill="none" vectorEffect="non-scaling-stroke">
            {contours.map((path, i) => <path d={path} key={path} opacity={i % 3 === 1 ? ".76" : "1"} vectorEffect="non-scaling-stroke" />)}
            <path d="M-1 94c60-26 113 0 156-37 21-18 24-44 44-61M-9 121c58-26 114 0 160-30 40-26 40-62 76-81l25-13M521 452c53-32 93-48 160-56M583 453c37-25 62-33 97-36" stroke="#918266" opacity=".64" vectorEffect="non-scaling-stroke" />
          </g>
          <rect width="680" height="450" fill={`url(#${grain})`} />
          <g stroke="#536750" strokeWidth=".9" fill="none" opacity=".66">
            <path d="M51 62h11m-5.5-5.5v11m77 16h9m-4.5-4.5v9m97 18h8m-4-4v8M511 356h10m-5-5v10m48-27h8m-4-4v8"/>
            <circle cx="609" cy="69" r="17"/>
            <path d="M609 45v48m-24-24h48m-24-17 6 17-6 17-6-17 6-17Z" />
            <path d="m609 52 6 17h-12Z" fill="#536750"/>
          </g>
          <g fill="#536750" fontSize="8" fontFamily="monospace" letterSpacing="1.5" opacity=".66">
            <text x="606" y="42">N</text>
            <text x="43" y="372">160</text>
            <text x="552" y="316" transform="rotate(-16 552 316)">220</text>
            <text x="179" y="185" transform="rotate(-18 179 185)">140</text>
          </g>
        </svg>
        <span className={styles.mapTitle} aria-hidden="true">探索地图</span>
        {starts.map(({ id, title, className }) => (
          <span className={`${styles.pin} ${className}`} key={id}>
            <span className={styles.marker} aria-hidden="true" />
            <span className={styles.pinLabel}>{title}</span>
          </span>
        ))}
      </div>
      <figcaption className={styles.caption}>
        <span><i aria-hidden="true" /> 探索起点示意</span>
        <span className={styles.mapIndex}>每个标记，都是一个问题。</span>
      </figcaption>
    </figure>
  );
}

export default function Hero() {
  return (
    <section className={`${chapter.chapter} ${motion.scene}`} id="intro" data-pl-stage="hero" aria-labelledby="pathlab-hero-title">
      <div className={`${chapter.rail} ${chapter.body} ${styles.hero} ${motion.stage}`}>
        <div className={motion.opening} aria-hidden="true">
          <span className={motion.openingLabel}>路径实验室</span>
          <span className={motion.openingTitle}><span>{title[0]}</span><span>{title[1]}</span></span>
          <span className={motion.openingDescription}>{intro}</span>
        </div>
        <div className={`${styles.copy} ${motion.copy}`}>
          <div className={motion.copyText}>
            <div className={styles.eyebrow}><span />路径实验室</div>
            <h1 id="pathlab-hero-title" className={styles.title}><span>{title[0]}</span><span>{title[1]}</span></h1>
            <p className={styles.intro}>{intro}</p>
            <p className={styles.marginNote}>别急着找一个答案。先看看还有哪些走法。</p>
          </div>
        </div>
        <TopoMap />
      </div>
    </section>
  );
}
