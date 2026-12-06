import motion from './atlas-motion.module.css';
import chapter from './chapter.module.css';
import { ArrowIcon } from './cartography';
import HeroTerrain from './hero-terrain';
import styles from './hero.module.css';

const starts = [
  { id: 'switch', title: '想换条路', className: styles.switchPin, focal: false },
  { id: 'hobby', title: '喜欢，但不擅长', className: styles.hobbyPin, focal: true },
  { id: 'goal', title: '没有大目标', className: styles.goalPin, focal: false },
] as const;

const title = ['让一个问题，', '长出更多可能。'] as const;
const intro = '让 AI 搭档去知乎找真实亲历，把线索摊上探索画布。';
// 四段索引，顺序与页面一致：探索、写信、下一站、分身群聊。
const stages = ['有一个放不下的问题', '读到一个人想请教', '不知道从哪开始', '想和几个人一起聊'] as const;

function TopoMap() {
  return (
    <figure className={`${styles.figure} ${motion.mapGroup}`}>
      <div className={`${styles.map} ${motion.mapCanvas}`}>
        <HeroTerrain className={styles.topography} canvasClassName={styles.contourCanvas} />
        <span className={styles.mapTitle} aria-hidden="true">探索地图 <i /> ATLAS 01</span>
        {starts.map(({ id, title: pinTitle, className, focal }) => (
          <span className={`${styles.pin} ${className}`} key={id}>
            <span className={`${styles.marker} ${focal ? styles.markerPulse : ''}`} aria-hidden="true" />
            <span className={styles.pinLabel}>{pinTitle}</span>
          </span>
        ))}
      </div>
      <figcaption className={`${styles.caption} ${motion.mapCaption}`}>
        <span><i aria-hidden="true" /> 探索起点</span>
        <span className={styles.mapIndex}>每个标记，都是一个问题。</span>
      </figcaption>
    </figure>
  );
}

export default function Hero({ workspaceHref }: { workspaceHref?: string }) {
  const entryHref = workspaceHref ?? '#demo';
  const entryLabel = workspaceHref ? '进入 PathLab' : '看看探索画布';

  return (
    <section className={`${chapter.chapter} ${motion.scene}`} id="intro" data-pl-stage="hero" aria-labelledby="pathlab-hero-title">
      <div className={`${chapter.rail} ${chapter.body} ${styles.hero} ${motion.stage}`}>
        <div className={motion.opening}>
          <span className={motion.openingTitle} aria-hidden="true"><span>{title[0]}</span><span>{title[1]}</span></span>
          <span className={motion.openingDescription}>
            <span aria-hidden="true">{intro}</span>
            <a className={styles.openingEnter} href={entryHref} data-hero-entry>
              {entryLabel}
              <ArrowIcon size={12} className="arrow-nudge" />
            </a>
          </span>
        </div>
        <div className={`${styles.copy} ${motion.copy}`}>
          <div className={motion.copyText}>
            <div className={styles.eyebrow}><span />路径实验室 · AI 探索工作台</div>
            <h1 id="pathlab-hero-title" className={styles.title}><span>{title[0]}</span><span>{title[1]}</span></h1>
            <p className={styles.intro}>{intro}</p>
            <p className={styles.marginNote}>先不急着找答案。</p>
            <ul className={styles.stages} aria-label="PathLab 帮你处理的四种处境">
              {stages.map((stage) => <li key={stage}>{stage}</li>)}
            </ul>
            <a className={styles.enter} href={entryHref} data-hero-entry>
              <span>{entryLabel}</span>
              <ArrowIcon size={15} className="arrow-nudge" />
            </a>
          </div>
        </div>
        <TopoMap />
        <div className={motion.scrollCue} aria-hidden="true">
          <span>向下滚动，展开探索</span>
          <i />
        </div>
      </div>
    </section>
  );
}
