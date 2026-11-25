import chapter from './chapter.module.css';
import styles from './problem.module.css';

export default function Problem() {
  return (
    <section className={`${chapter.chapter} ${styles.problem}`} id="problem" aria-labelledby="problem-title">
      <div className={`${chapter.rail} ${chapter.body} ${styles.spread}`}>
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
              <svg viewBox="0 0 540 240" preserveAspectRatio="none" className={styles.lines} fill="none">
                <path d="M35 176C105 145 131 178 202 158S276 90 362 83 471 92 529 60M23 199C109 169 150 201 218 179S294 111 373 103 479 111 531 83" stroke="#77896e" strokeOpacity=".34" />
                <path d="M119 54C173 54 177 101 247 115M119 122C172 124 200 111 247 115M119 183C170 184 186 130 247 115" stroke="#77896e" strokeWidth="1.35" strokeDasharray="2 5" strokeLinecap="round" />
                <path d="M247 115C300 113 319 56 427 54M247 115C309 118 333 164 458 175" stroke="#506d53" strokeWidth="1.7" strokeLinecap="round" />
                <circle cx="247" cy="115" r="7" fill="#f6f3ec" stroke="#9d4837" strokeWidth="1.7" />
                <circle cx="247" cy="115" r="2.3" fill="#9d4837" />
                <circle cx="427" cy="54" r="4.5" fill="#506d53" />
                <circle cx="458" cy="175" r="4.5" fill="#9d4837" />
              </svg>
              <span className={`${styles.leaf} ${styles.leafOne}`}><i /><i /></span>
              <span className={`${styles.leaf} ${styles.leafTwo}`}><i /><i /></span>
              <span className={`${styles.leaf} ${styles.leafThree}`}><i /><i /></span>
              <span className={styles.shared}>相近的处境</span>
              <span className={styles.branch}>不同的选择</span>
            </div>
            <figcaption>从散落的亲历里，看见处境和选择之间的关系。</figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}
