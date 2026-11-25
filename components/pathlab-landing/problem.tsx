import chapter from './chapter.module.css';
import { MotionScene } from './motion-scene';
import styles from './problem.module.css';

const painPoints = [
  { id: 'one', className: styles.cardOne, label: '高赞先被看见' },
  { id: 'two', className: styles.cardTwo, label: '细节散在长文角落' },
  { id: 'three', className: styles.cardThree, label: '读完无法替你试错' },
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
            <p>问答流按热度排序，不按你的处境排序。</p>
            <p className={styles.turn}>需要的不是再多刷几条，而是把线索摊在桌面上。</p>
          </div>
          <ul className={styles.cards} aria-label="知乎问答流中的常见卡点">
            {painPoints.map(({ id, className, label }) => (
              <li key={id} className={`${styles.card} ${className}`} data-paper>
                <span data-paper-sheen aria-hidden="true" />
                <span className={styles.cardDot} aria-hidden="true" />
                <span className={styles.cardText}>{label}</span>
              </li>
            ))}
          </ul>
        </div>
      </MotionScene>
    </section>
  );
}
