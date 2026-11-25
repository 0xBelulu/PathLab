import chapter from './chapter.module.css';
import styles from './meet.module.css';

export default function MeetKanshan() {
  return (
    <section className={`${chapter.chapter} ${styles.meet}`} id="meet" data-pl-stage="meet" aria-labelledby="meet-title">
      <div className={`${chapter.rail} ${chapter.body} ${styles.spread}`}>
        <div className={styles.entrance}>
          <div className={styles.copy}>
            <h2 id="meet-title">小山和它的 <span lang="en">PathLab</span></h2>
            <p>小山是陪你找线索的 AI 搭档。<span lang="en">PathLab</span> 是你们一起探索的画布。</p>
            <p className={styles.detail}>知乎上的亲历、你想到的新问题、想试一试的事，都能摊在同一张画布上。想换个方向，就从手边的线索接着走。</p>
          </div>
          <figure className={styles.figure}>
            <div className={styles.spot}>
              <svg className={styles.floor} viewBox="0 0 500 380" fill="none" aria-hidden="true">
                <path d="M45 331C126 299 184 351 254 325S370 283 459 307M32 345C134 318 184 365 258 339S381 297 468 322" stroke="#75866a" strokeOpacity=".42"/>
              </svg>
              <div className={styles.mapActor} data-meet-actor="map">
                <svg className={styles.canvas} viewBox="0 0 500 380" fill="none" aria-hidden="true">
                  <g transform="rotate(-4 349 133)">
                    <rect x="246" y="58" width="224" height="166" rx="6" fill="#afbaa3" fillOpacity=".54"/>
                    <rect x="242" y="52" width="224" height="166" rx="6" fill="#f5f3e8" stroke="#75866a" strokeWidth="1.55"/>
                    <path d="M242 80H466M266 66h41" stroke="#75866a" strokeOpacity=".62" strokeLinecap="round" />
                    <circle cx="255" cy="66" r="3" fill="#a25c47"/>
                    <g stroke="#75866a" strokeWidth=".85" strokeOpacity=".25">
                      <path d="M253 98H456M253 118H456M253 138H456M253 158H456M253 178H456M253 198H456M265 88V207M285 88V207M305 88V207M325 88V207M345 88V207M365 88V207M385 88V207M405 88V207M425 88V207M445 88V207"/>
                    </g>
                    <path d="M282 163C307 163 313 141 341 141C363 141 365 114 390 114M341 141C363 141 365 177 423 177" stroke="#64795e" strokeWidth="1.65" strokeLinecap="round"/>
                    <path d="M405 114C418 114 422 132 441 132" stroke="#9b5946" strokeDasharray="2 4" strokeLinecap="round"/>
                    <rect x="269" y="151" width="29" height="22" rx="2" fill="#e4ecdc" stroke="#64795e"/>
                    <path d="M276 158H290M276 164H285" stroke="#64795e" strokeLinecap="round"/>
                    <circle cx="341" cy="141" r="5" fill="#577f94" stroke="#f5f3e8" strokeWidth="2.4"/>
                    <rect x="383" y="105" width="23" height="17" rx="2" fill="#f2e8d8" stroke="#9b5946"/>
                    <circle cx="423" cy="177" r="6" stroke="#64795e" strokeDasharray="2 2"/>
                    <circle cx="442" cy="132" r="3" fill="#9b5946"/>
                  </g>
                </svg>
                <span className={styles.mapName} lang="en" aria-hidden="true">PathLab</span>
              </div>
              <svg className={styles.connector} viewBox="0 0 500 380" fill="none" aria-hidden="true">
                <path d="M244 232C271 234 281 217 281 199" stroke="#8c674f" strokeWidth="1.75" strokeDasharray="2 6" strokeLinecap="round"/>
              </svg>
              <div className={styles.mascot} data-meet-actor="mascot">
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
