import chapter from './chapter.module.css';
import { MotionScene } from './motion-scene';
import styles from './problem.module.css';

const slips = [
  { id: 'one', className: styles.leafOne, kind: '高赞', label: '“裸辞后太自由了”' },
  { id: 'two', className: styles.leafTwo, kind: '角落', label: '“其实提前攒了两年”' },
  { id: 'three', className: styles.leafThree, kind: '收藏', label: '“存了十篇，仍未开始”' },
] as const;

const routes = [
  { id: 'one', d: 'M188 54C234 56 244 114 294 132' },
  { id: 'two', d: 'M196 132C236 134 252 128 294 132' },
  { id: 'three', d: 'M192 208C236 208 248 148 294 132' },
] as const;

export default function Problem() {
  return (
    <section className={`${chapter.chapter} ${chapter.seamFade} ${styles.problem}`} id="problem" aria-labelledby="problem-title">
      <MotionScene className={`${chapter.rail} ${chapter.body} ${styles.spread}`}>
        <header className={styles.head}>
          <p className={styles.label}>然而…</p>
          <h2 id="problem-title">
            刷完几十个回答，<br />
            <span className={styles.phrase}>还是不知道</span><span className={styles.phrase}>自己从哪一步开始。</span>
          </h2>
        </header>

        <div className={styles.reading}>
          <div className={styles.copy}>
            <p>在问答流里，声量大的观点总是先被看见，真正贴近你处境的亲历却散在长文角落。收藏夹越攒越厚，困惑还停在原地——因为读完一个故事，没法替你试试另一种选择。</p>
            <p className={styles.turn}>需要的不是再多刷几条回答，而是把线索摊在自己的桌面上。</p>
          </div>
          <figure className={styles.drawing}>
            <div className={styles.sketch} aria-hidden="true">
              <svg viewBox="0 0 540 265" preserveAspectRatio="xMidYMid meet" className={styles.lines} fill="none">
                <g stroke="#77896e" strokeOpacity=".26">
                  <path d="M24 195C108 160 144 194 222 172S298 100 388 92 482 100 532 66" />
                  <path d="M16 220C112 188 158 220 236 196S314 124 398 114 488 122 534 92" />
                </g>
                <g className={styles.convergeGroup} stroke="#6d8267" strokeWidth="1.4" strokeLinecap="round">
                  {routes.map(({ id, d }) => (
                    <path key={id} pathLength={1} className={styles.convergePath} d={d} />
                  ))}
                </g>
                <g className={styles.traceGroup} aria-hidden="true">
                  {routes.map(({ id, d }) => (
                    <path key={id} pathLength={1} data-trace={id} className={styles.tracePath} d={d} />
                  ))}
                </g>
                <path pathLength={1} className={`${styles.branchPath} ${styles.branchNorth}`} d="M294 132C344 130 370 64 468 62" stroke="#4a6b4e" strokeWidth="1.9" strokeLinecap="round" />
                <path pathLength={1} className={`${styles.branchPath} ${styles.branchSouth}`} d="M294 132C348 136 376 192 478 202" stroke="#b3222a" strokeWidth="1.9" strokeLinecap="round" />
                <g className={styles.nodeGroup}>
                  <circle cx="294" cy="132" r="14" stroke="#b3222a" strokeOpacity=".28" strokeWidth="1" />
                  <circle cx="294" cy="132" r="7" fill="#f5efe4" stroke="#b3222a" strokeWidth="2" />
                  <circle cx="294" cy="132" r="2.6" fill="#b3222a" />
                  <circle cx="468" cy="62" r="4.5" fill="#4a6b4e" />
                  <circle cx="478" cy="202" r="4.5" fill="#b3222a" />
                </g>
              </svg>
              {slips.map(({ id, className, kind, label }) => (
                <span key={id} className={`${styles.leaf} ${className}`} data-leaf={id} data-paper>
                  <span data-paper-sheen aria-hidden="true" />
                  <i className={styles.leafDot} />
                  <em className={styles.leafKind}>{kind}</em>
                  <span>{label}</span>
                </span>
              ))}
              <span className={styles.shared}>对上处境</span>
              <span className={styles.branchNorthLabel}>前提与代价</span>
              <span className={styles.branch}>可试的一步</span>
            </div>
            <figcaption>把散在长文和收藏里的线索抽出来，摊在桌面上对照。</figcaption>
          </figure>
        </div>
      </MotionScene>
    </section>
  );
}
