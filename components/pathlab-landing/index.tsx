import chapter from './chapter.module.css';
import ScrollChoreography from './scroll-choreography';
import './scroll-choreography.css';
import './desk-touch.css';
import LandingHeader from './landing-header';
import LandingPointer from './landing-pointer';
import { ArrowIcon } from './cartography';
import Hero from './hero';
import LiveStats from './live-stats';
import ZhihuSection from './zhihu-section';
import Problem from './problem';
import Journey from './journey';
import FeatureChapter from './feature-chapter';
import Letter from './letter';
import NextStop from './next-stop';
import GroupChat from './group-chat';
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
  mascotSrc = '/pathlab/closing-kanshan.webp',
}: PathLabLandingProps) {
  return (
    <div className={`${styles.landing} paper-desk`} id="top" data-pathlab>
      <a href="#landing-main" className={styles.skip}>跳到内容</a>
      <ScrollChoreography />
      <LandingPointer />
      <LandingHeader workspaceHref={workspaceHref} brandHref={brandHref} />
      <main id="landing-main">
        <Hero workspaceHref={workspaceHref} />
        <ZhihuSection />
        <Problem />
        <Journey />
        <FeatureChapter feature="letter"><Letter /></FeatureChapter>
        <FeatureChapter feature="groupChat"><GroupChat /></FeatureChapter>
        <FeatureChapter feature="next"><NextStop /></FeatureChapter>
        <LiveStats />
        <section className={`${chapter.chapter} ${styles.closing}`} id="closing" data-pl-stage="closing" aria-labelledby="closing-title">
          <div className={`${chapter.rail} ${chapter.body} ${styles.closingInner}`}>
            <div className={styles.closingText}>
              <p className={styles.eyebrow}><span /> 地图之外</p>
              <h2 id="closing-title">下一个问题，<br />可以是你的。</h2>
              <p>不用先想清楚。带一个放不下的念头来，就可以出发。</p>
              <blockquote className={styles.closingNote}>当两段经历说的是相反的事，不用急着选边。看看他们的处境哪里不同，那里可能就有新的走法。</blockquote>
              <a href={workspaceHref ?? '#demo'} className={styles.closingAction}>
                <span>{workspaceHref ? '进入 PathLab' : '看看探索画布'}</span>
                <ArrowIcon size={15} className="arrow-nudge" />
              </a>
            </div>
            <div className={styles.postcard} data-pl-layer="postcard" data-paper data-depth-field aria-hidden="true">
              <span data-paper-sheen aria-hidden="true" />
              <svg viewBox="0 0 440 272" preserveAspectRatio="xMidYMid slice" className={styles.postcardLines} fill="none" role="presentation" data-depth-layer="translate">
                <path d="M-30 226C31 197 84 239 135 221S191 158 262 141 360 182 467 94M-21 249C34 219 89 260 144 241S202 175 271 160 367 200 461 120M-32 201C23 167 78 216 126 196S177 135 252 120 354 161 459 70M-35 176C18 143 74 191 118 171S177 111 241 99 351 138 457 47" stroke="currentColor" strokeWidth="1" />
                <path d="M28 190C85 176 107 183 140 165S158 127 197 120" stroke="var(--accent)" strokeOpacity=".78" strokeWidth="2.2" strokeDasharray="1.5 7.5" strokeLinecap="round" />
                <circle cx="28" cy="190" r="4.5" fill="var(--accent)" />
                <circle cx="28" cy="190" r="9.5" stroke="var(--accent)" strokeOpacity=".28" strokeWidth="1" />
              </svg>
              <span className={styles.postmark} data-depth-layer="translate">PATHLAB · FIELD NOTES</span>
              <span className={styles.stampSeal} data-depth-layer="translate">探索<br />记录</span>
              {/* An ordinary local image keeps Next's static export independent of any optimizer. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={mascotSrc} alt="" className={styles.mascot} width="720" height="720" loading="lazy" decoding="async" data-depth-layer="translate" />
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
