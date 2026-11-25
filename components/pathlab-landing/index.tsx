import chapter from './chapter.module.css';
import ScrollChoreography from './scroll-choreography';
import './scroll-choreography.css';
import Hero from './hero';
import ZhihuSection from './zhihu-section';
import Journey from './journey';
import MeetKanshan from './meet';
import Problem from './problem';
import styles from './landing.module.css';

export interface PathLabLandingProps {
  /** Workbench/sign-in destination supplied by the integrating app. Omit in the private review. */
  workspaceHref?: string;
  brandHref?: string;
  mascotSrc?: string;
}

export default function PathLabLanding({
  workspaceHref,
  brandHref = '#top',
  mascotSrc = '/pathlab/kanshan.jpg',
}: PathLabLandingProps) {
  return (
    <div className={styles.landing} id="top" data-pathlab>
      <a href="#landing-main" className={styles.skip}>跳到内容</a>
      <ScrollChoreography />
      <main id="landing-main">
        <Hero />
        <ZhihuSection />
        <Problem />
        <MeetKanshan />
        <Journey />
        <section className={`${chapter.chapter} ${styles.closing}`} id="closing" data-pl-stage="closing" aria-labelledby="closing-title">
          <div className={`${chapter.rail} ${chapter.body} ${styles.closingInner}`}>
            <div className={styles.closingText}>
              <p className={styles.eyebrow}><span /> 地图之外</p>
              <h2 id="closing-title">下一个问题，<br />可以是你的。</h2>
              <p>不用先想清楚。带一个放不下的念头来，就可以出发。</p>
              <p className={styles.closingNote}>当两段经历说的是相反的事，不用急着选边。看看他们的处境哪里不同，那里可能就有新的走法。</p>
              <a href={workspaceHref ?? '#demo'} className={styles.closingAction}>{workspaceHref ? '进入 PathLab' : '看看探索画布'}</a>
            </div>
            <div className={styles.postcard} data-pl-layer="postcard" aria-hidden="true">
              <svg viewBox="0 0 440 260" className={styles.postcardLines} fill="none" role="presentation">
                <path d="M-30 220C31 191 84 233 135 215S191 152 262 135 360 176 467 88M-21 243C34 213 89 254 144 235S202 169 271 154 367 194 461 114M-20 269C43 239 97 273 150 256S208 191 275 174 365 217 475 134M-32 195C23 161 78 210 126 190S177 129 252 114 354 155 459 64M-35 170C18 137 74 185 118 165S177 105 241 93 351 132 457 41" stroke="currentColor" strokeWidth="1"/>
                <path d="M22 183C79 169 101 176 134 158S152 120 191 113" stroke="#9d4837" strokeWidth="2.5" strokeDasharray="1 8" strokeLinecap="round"/>
                <circle cx="22" cy="183" r="5" fill="#9d4837"/>
              </svg>
              {/* An ordinary local image keeps Next's static export independent of any optimizer. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={mascotSrc} alt="" className={styles.mascot} width="1280" height="1707" loading="lazy"/>
              <span className={styles.postmark}>PATHLAB FIELD NOTES</span>
            </div>
          </div>
          <footer className={`${chapter.rail} ${styles.footer}`}>
            <a href={brandHref} className={styles.footerWord} lang="en">PathLab<span>.</span></a>
            <span className={styles.footerName}>路径实验室</span>
            <a href="#top" className={styles.back}>回到页首</a>
          </footer>
        </section>
      </main>
    </div>
  );
}
