import chapter from './chapter.module.css';
import styles from './problem.module.css';

const painPoints = [
  { id: 'one', className: styles.cardOne, label: '高赞先被看见' },
  { id: 'two', className: styles.cardTwo, label: '读到一个人，触及不到' },
  { id: 'three', className: styles.cardThree, label: '找不到探索的方向' },
] as const;

// 第二拍：三个卡点各由一个 agent 接住，一一对应。
const answers = [
  {
    name: '探索',
    picks: ['高赞先被看见'],
    text: '按你的处境找相似经历，不按热度排。',
  },
  {
    name: '写信',
    picks: ['读到一个人，触及不到'],
    text: '把想请教的话起草成一条能直接发给作者的消息。',
  },
  {
    name: '下一站',
    picks: ['找不到探索的方向'],
    text: '先和小山聊两句，把方向收成两张题卡。',
  },
] as const;

export default function Problem() {
  return (
    <section
      className={`${chapter.chapter} ${styles.problem}`}
      id="problem"
      data-pl-stage="problem"
      aria-labelledby="problem-title"
    >
      <div className={`${chapter.rail} ${chapter.body} ${styles.spread}`} data-depth-field>
        <header className={styles.head}>
          <p className={styles.label}>问答流里</p>
          <h2 id="problem-title">
            刷完几十个回答，<br />
            <span className={styles.phrase}>还是不知道</span><span className={styles.phrase}>自己从哪一步开始。</span>
          </h2>
        </header>

        <div className={styles.reading}>
          <div className={styles.copy}>
            <p className={styles.copyBeatOne}>问答流按热度排序，不按你的处境排序。</p>
            <p className={styles.copyBeatTwo}>三个卡点，PathLab 各有一个 agent 对着。</p>
          </div>

          <div className={styles.stage}>
            <ul className={styles.cards} aria-label="知乎问答流中的常见卡点">
              {painPoints.map(({ id, className, label }) => (
                <li key={id} className={`${styles.card} ${className}`} data-paper="dark">
                  <span data-paper-sheen aria-hidden="true" />
                  <span className={styles.cardDot} aria-hidden="true" />
                  <span className={styles.cardText}>{label}</span>
                </li>
              ))}
            </ul>

            <figure className={styles.puzzledStage} aria-hidden="true">
              <div className={styles.medallion}>
                <svg
                  className={styles.haloLines}
                  viewBox="0 0 360 360"
                  fill="none"
                  data-depth-layer="translate"
                >
                  <circle cx="180" cy="186" r="144" stroke="#9bb89b" strokeOpacity=".28" strokeDasharray="3 7" />
                  <circle cx="180" cy="186" r="168" stroke="#d4a964" strokeOpacity=".16" strokeWidth=".8" />
                </svg>

                <div className={styles.disc} />

                <div className={styles.portraitWrap} data-depth-layer="transform">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/pathlab/motion/person-puzzled.webp"
                    alt=""
                    width={680}
                    height={680}
                    loading="lazy"
                    decoding="async"
                    className={styles.portrait}
                  />
                </div>
              </div>
              <figcaption className={styles.puzzledNote}>越刷，越拿不准哪一条适合自己。</figcaption>
            </figure>

            <ul className={styles.answers} aria-label="对应的三个 agent">
              {answers.map(({ name, picks, text }) => (
                <li key={name} className={styles.answer}>
                  <span className={styles.answerName}>{name}</span>
                  <div className={styles.answerBody}>
                    <p className={styles.answerPicks}><b>接</b>{picks.map((pick) => `「${pick}」`).join('')}</p>
                    <p className={styles.answerText}>{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
