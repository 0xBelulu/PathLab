import chapter from './chapter.module.css';
import { MotionScene } from './motion-scene';
import styles from './problem.module.css';

const slips = [
  { id: 'one', className: styles.leafOne, label: '工作四年后转行' },
  { id: 'two', className: styles.leafTwo, label: '回小城开了书店' },
  { id: 'three', className: styles.leafThree, label: '不再只看晋升表' },
] as const;

export default function Problem() {
  return (
    <section className={`${chapter.chapter} ${chapter.seamFade} ${styles.problem}`} id="problem" aria-labelledby="problem-title">
      <MotionScene className={`${chapter.rail} ${chapter.body} ${styles.spread}`}>
        <header className={styles.head}>
          <p className={styles.label}>然而…</p>
          <h2 id="problem-title">
            一篇，读见一个人。<br />
            <span className={styles.phrase}>放在一起，</span><span className={styles.phrase}>才看得见不同的走法。</span>
          </h2>
        </header>

        <div className={styles.reading}>
          <div className={styles.copy}>
            <p>知乎上的亲历散在不同的回答里。把起点相近的人放在一起，才看得见他们怎么选，又各自付出了什么。</p>
            <p className={styles.turn}>不必把故事压成一个答案。把它们摊开，就有路可比。</p>
          </div>
          <figure className={styles.drawing}>
            <div className={styles.sketch} aria-hidden="true">
              <svg viewBox="0 0 540 260" preserveAspectRatio="xMidYMid meet" className={styles.lines} fill="none">
                <g stroke="#77896e" strokeOpacity=".26">
                  <path d="M24 190C102 156 138 190 212 168S284 96 372 88 474 96 530 62" />
                  <path d="M16 216C106 184 152 216 226 192S300 120 384 110 482 118 532 88" />
                </g>
                <g className={styles.convergeGroup} stroke="#6d8267" strokeWidth="1.4" strokeLinecap="round">
                  <path pathLength={1} className={styles.convergePath} d="M148 56C198 58 202 112 268 128" />
                  <path pathLength={1} className={styles.convergePath} d="M148 130C198 132 222 124 268 128" />
                  <path pathLength={1} className={styles.convergePath} d="M148 204C198 204 210 144 268 128" />
                </g>
                <path pathLength={1} className={`${styles.branchPath} ${styles.branchNorth}`} d="M268 128C324 126 346 64 456 62" stroke="#4a6b4e" strokeWidth="1.9" strokeLinecap="round" />
                <path pathLength={1} className={`${styles.branchPath} ${styles.branchSouth}`} d="M268 128C330 132 356 184 476 196" stroke="#b3222a" strokeWidth="1.9" strokeLinecap="round" />
                <g className={styles.nodeGroup}>
                  <circle cx="268" cy="128" r="14" stroke="#b3222a" strokeOpacity=".28" strokeWidth="1" />
                  <circle cx="268" cy="128" r="7" fill="#f5efe4" stroke="#b3222a" strokeWidth="2" />
                  <circle cx="268" cy="128" r="2.6" fill="#b3222a" />
                  <circle cx="456" cy="62" r="4.5" fill="#4a6b4e" />
                  <circle cx="476" cy="196" r="4.5" fill="#b3222a" />
                </g>
              </svg>
              {slips.map(({ id, className, label }) => (
                <span key={id} className={`${styles.leaf} ${className}`}>
                  <i className={styles.leafDot} />
                  <span>{label}</span>
                </span>
              ))}
              <span className={styles.shared}>相近的处境</span>
              <span className={styles.branch}>不同的选择</span>
            </div>
            <figcaption>从散落的亲历里，看见处境和选择之间的关系。</figcaption>
          </figure>
        </div>
      </MotionScene>
    </section>
  );
}
