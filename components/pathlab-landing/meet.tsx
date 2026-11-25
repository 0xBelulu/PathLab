import chapter from './chapter.module.css';
import styles from './meet.module.css';

export default function MeetKanshan() {
  return (
    <section className={`${chapter.chapter} ${chapter.seamFade} ${styles.meet}`} id="meet" data-pl-stage="meet" aria-labelledby="meet-title">
      <div className={`${chapter.rail} ${chapter.body} ${styles.spread}`} data-depth-field>
        <div className={styles.entrance}>
          <div className={styles.copy}>
            <p className={styles.label}>所以，我们…</p>
            <h2 id="meet-title">带来小山与 <span lang="en">PathLab</span></h2>
            <p>小山是陪你找线索的 AI 搭档。<span lang="en">PathLab</span> 是你们一起探索的画布。</p>
            <p className={styles.detail}>知乎上的亲历、你想到的新问题、想试一试的事，都能摊在同一张画布上。想换个方向，就从手边的线索接着走。</p>
          </div>
          <figure className={styles.figure}>
            <div className={styles.spot}>
              <svg className={styles.floor} viewBox="0 0 500 380" preserveAspectRatio="xMidYMid meet" fill="none" aria-hidden="true" data-depth-layer="translate">
                <ellipse cx="152" cy="341" rx="84" ry="11" fill="#6d7e64" fillOpacity=".15" />
                <path d="M45 333C126 303 184 352 254 328S370 288 459 310M32 346C134 320 184 365 258 340S381 300 468 324" stroke="#74866a" strokeOpacity=".36" />
              </svg>
              <div className={styles.mapActor} data-meet-actor="map" data-depth-layer="transform">
                <svg className={styles.canvas} viewBox="0 0 500 380" preserveAspectRatio="xMidYMid meet" fill="none" aria-hidden="true">
                  <g transform="rotate(-3.5 349 133)">
                    <rect x="244" y="54" width="228" height="170" rx="6" fill="#9fac94" fillOpacity=".42" />
                    <rect x="238" y="48" width="228" height="170" rx="6" fill="#fcfaf2" stroke="#6f8065" strokeWidth="1.45" />
                    <rect x="243" y="53" width="218" height="160" rx="4" stroke="#7f8f74" strokeOpacity=".26" strokeWidth=".9" />
                    <path d="M238 77H466M262 63h46" stroke="#6f8065" strokeOpacity=".55" strokeLinecap="round" />
                    <circle cx="251" cy="63" r="3" fill="#b3222a" />
                    <g stroke="#75866a" strokeWidth=".8" strokeOpacity=".2">
                      <path d="M250 96H454M250 116H454M250 136H454M250 156H454M250 176H454M250 196H454M264 85V206M284 85V206M304 85V206M324 85V206M344 85V206M364 85V206M384 85V206M404 85V206M424 85V206M444 85V206" />
                    </g>
                    <path d="M284 162C308 162 314 140 342 140C364 140 366 112 392 112M342 140C364 140 366 176 424 176" stroke="#5d7357" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M406 112C420 112 424 130 442 130" stroke="#b3222a" strokeOpacity=".75" strokeDasharray="2 4.5" strokeLinecap="round" />
                    <rect x="266" y="148" width="34" height="26" rx="2.5" fill="#e9f0e2" stroke="#5d7357" strokeWidth="1.15" />
                    <path d="M273 156H292M273 162H286" stroke="#5d7357" strokeLinecap="round" />
                    <circle cx="342" cy="140" r="5" fill="#507b91" stroke="#fcfaf2" strokeWidth="2.4" />
                    <rect x="382" y="102" width="28" height="21" rx="2.5" fill="#f7ebd8" stroke="#a6523f" strokeWidth="1.15" />
                    <path d="M388 109H403M388 115H399" stroke="#a6523f" strokeOpacity=".8" strokeLinecap="round" />
                    <circle cx="424" cy="176" r="6.5" stroke="#5d7357" strokeDasharray="2 2" />
                    <circle cx="443" cy="130" r="3.2" fill="#b3222a" />
                  </g>
                </svg>
                <span className={styles.mapName} lang="en" aria-hidden="true">PathLab</span>
              </div>
              <svg className={styles.connector} viewBox="0 0 500 380" preserveAspectRatio="xMidYMid meet" fill="none" aria-hidden="true" data-depth-layer="translate">
                <path d="M244 232C271 234 281 217 281 199" stroke="#8c674f" strokeWidth="1.75" strokeDasharray="2 6" strokeLinecap="round" />
              </svg>
              <div className={styles.mascot} data-meet-actor="mascot" data-depth-layer="transform">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/pathlab/meet-kanshan.webp" alt="小山举着一张线索纸，走向一块画着分岔路径的探索画布。" width={720} height={720} loading="lazy" decoding="async" />
                <span className={styles.mascotName} aria-hidden="true">小山</span>
              </div>
            </div>
            <figcaption className={styles.artNote}>一条线索，可以接出不止一条路。</figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}
