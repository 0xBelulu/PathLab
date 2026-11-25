import chapter from './chapter.module.css';
import styles from './zhihu-section.module.css';

const people = [
  { name: 'walker', className: styles.walker },
  { name: 'reader', className: styles.reader },
  { name: 'writer', className: styles.writer },
] as const;

const experiences = [
  {
    index: '01',
    title: '在小城开店的第一年',
    story: '有些下雨天等不到一个客人。后来我学会了给自己煮碗面，不再把这一天算作白过。',
  },
  {
    index: '02',
    title: '搬回老家以后',
    story: '我和爸一起改了阳台。以前半年打一次电话，现在天天为哪盆该浇水拌嘴。',
  },
  {
    index: '03',
    title: '下夜班那条路',
    story: '我把回家的小巷画了下来。有次白天走过去，才发现那扇窗原来是蓝的。',
  },
] as const;

export default function ZhihuSection() {
  return (
    <section id="zhihu" data-pl-stage="zhihu" className={`${chapter.chapter} ${chapter.seamFade} ${styles.zhihu}`} aria-labelledby="zhihu-title">
      <div className={`${chapter.rail} ${chapter.body} ${styles.plate}`} data-depth-field>
        <header className={styles.copy}>
          <p className={styles.eyebrow}><span />真实经历库</p>
          <h2 id="zhihu-title">知乎，<span>是一枚人间探针。</span></h2>
          <p>有人把亲身走过的路写在知乎上。带着你的问题，就能在人群里找到这些经历。</p>
          <p className={styles.detail}>有人记下自己怎么选，也有人隔了几年才回头讲，那一步为什么想错了。真正有参考价值的，往往是他们当时的处境。</p>
        </header>
        <figure className={styles.stage}>
          <div className={styles.composition}>
            <svg className={styles.terrain} viewBox="0 0 620 385" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true" data-depth-layer="translate">
              <g stroke="currentColor" strokeWidth="1">
                <path d="M22 305c50-22 73-1 120-9 55-10 73-52 121-58 60-7 85 27 135 20 56-8 90-65 181-48" opacity=".42" />
                <path d="M49 325c50-12 102 3 144-13 53-20 55-43 98-42 49 1 69 21 124 12 48-8 82-37 145-31" opacity=".36" />
                <path d="M81 343c67-2 102-3 132-16 33-14 55-27 100-24 56 4 72 18 126 5 32-7 53-23 99-28" opacity=".24" />
                <path d="M96 291l5-10m-5 10-6-4m15 8 4-6m205-62 3-7m-3 7-4-5m190 38 4-8m-4 8-4-5m10 2 5-4M369 319l5-8m-5 8-4-4" opacity=".52" />
              </g>
            </svg>
            <div className={styles.people} aria-hidden="true">
              {people.map(({ name, className }) => (
                <div className={`${styles.person} ${className}`} data-pl-layer={name} data-depth-layer="transform" key={name}>
                  {/* These transparent plates are already cropped for the composition. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/pathlab/motion/person-${name}.webp`}
                    alt=""
                    width={680}
                    height={680}
                    loading="lazy"
                    decoding="async"
                  />
                </div>
              ))}
            </div>
            <div className={styles.paperField} aria-label="虚构的个人经历片段">
              {experiences.map(({ index, title, story }) => (
                <article className={styles.paper} key={title} data-paper>
                  <span data-paper-sheen aria-hidden="true" />
                  <span className={styles.paperCode} aria-hidden="true">NOTE · {index}</span>
                  <h3>{title}</h3>
                  <p>{story}</p>
                </article>
              ))}
            </div>
          </div>
          <figcaption className={styles.artNote}>经历片段为虚构示意。</figcaption>
        </figure>
      </div>
    </section>
  );
}
