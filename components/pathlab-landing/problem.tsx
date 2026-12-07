import chapter from './chapter.module.css';
import { featureChapters } from './feature-chapter';
import SolvingMap, { type SolvingPlay } from './solving-map';
import styles from './problem.module.css';

const painPoints = [
  { id: 'one', className: styles.cardOne, label: '高赞先被看见' },
  { id: 'two', className: styles.cardTwo, label: '读到一个人，触及不到' },
  { id: 'three', className: styles.cardThree, label: '找不到探索的方向' },
] as const;

// 顺序对齐下方四章（01 探索主干 -> 02 写信 / 03 群聊衍生 -> 04 下一站前置入口）。
const plays: readonly SolvingPlay[] = [
  {
    ...featureChapters.explore,
    role: 'core',
    badge: '主线',
    when: '你带着一个问题来',
    how: '按你的前提筛知乎亲历，摊在同一张画布上对照当时的想法与后来的走法。',
    beats: ['1. 写下问题与前提', '2. 画布对照亲历', '3. 计划落上地图'],
    verb: '获得',
    take: '一份有知乎出处的参考文档，与可继续的地图一站',
  },
  {
    ...featureChapters.letter,
    role: 'letter',
    badge: '顺着人',
    when: '你读到一个人，想请教',
    how: '结合你的经历和原文，把话问到点上。',
    verb: '带走',
    take: '一条贴着原文的请教消息',
  },
  {
    ...featureChapters.groupChat,
    role: 'group',
    badge: '围桌聊',
    when: '几种走法各有道理，拿不准听谁的',
    how: '请几位不同处境的分身同桌思考，在彼此接话与反问里撞出各自的前提。',
    verb: '获得',
    take: '一番多处境撞出来的判断',
  },
  {
    ...featureChapters.next,
    role: 'entry',
    badge: '另一起点',
    when: '你连问题都没有',
    how: '聊几句近况，收出能找亲历的问题。',
    verb: '出发',
    take: '两道点一下就能进「探索」的题',
  },
];

export default function Problem() {
  return (
    <>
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
              <p>问答流按热度排序，不按你的处境排序。</p>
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
            </div>
          </div>
        </div>
      </section>

      <section
        className={`${chapter.chapter} ${styles.solving}`}
        id="solving"
        data-pl-stage="solving"
        data-pl-pin
        aria-labelledby="solving-title"
      >
        <div className={`${chapter.rail} ${chapter.body} ${styles.solvingSpread}`}>
          <header className={styles.solvingHead}>
            <p className={styles.label}>PathLab 里</p>
            <h2 id="solving-title">
              不替你给出结论，<br />
              而是陪你走到能动手的那一步。
            </h2>
          </header>

          <SolvingMap plays={plays} />

          <footer className={styles.solvingClose}>
            <p>每张经历卡都带知乎出处，不替你编故事。</p>
            <p className={styles.solvingKeep}>问题、经历和草稿都留着，下次打开还在。</p>
          </footer>
        </div>
      </section>
    </>
  );
}
