import chapter from './chapter.module.css';
import { Icon } from '@/components/ui/icons';
import FeatureChapter from './feature-chapter';
import JourneyCanvas from './journey-canvas';
import JourneyReference, { researchPlanHref } from './journey-reference';
import s from './journey.module.css';

const chosen = '做了五年的题，被Claude解了。接下来呢？';
const mapTitle = '半年研究计划';
const cityPlan = '换城前的一周试住清单';
const projectPlan = '项目停下后的成果清单';
const journeySections = {
  ask: { id: 'start-exploring', label: '从问题开始' },
  work: { id: 'demo', label: '读别人的经历' },
  plan: { id: 'takeaway', label: '带走一份计划' },
  map: { id: 'continue', label: '回到地图，接着看' },
} as const;
const starters = [
  ['学习', '线代题会算，可总觉得没学懂，怎么补？'],
  ['研究 · 黎曼猜想', chosen],
  ['关系', '朋友慢慢走散了，要挽回吗？'],
  ['换城', '想换个城市，怎么先试住一周？'],
  ['工作', '项目停了，做的东西还能用在哪？'],
  ['当下', '喜欢的事总半途而废，怎么坚持下来？'],
] as const;

function Envelope() {
  return (
    <div className={s.envelope} aria-label="输入框示意">
      <div className={s.pocketRim} aria-hidden="true" />
      <div className={s.compose}>
        <span className={s.placeholder}>写下你正在想的事…</span>
        <p className={s.draft}>{chosen}</p>
        <div className={s.composeBar} aria-hidden="true">
          <span>DeepSeek</span>
          <span>思考强度 · 高</span>
          <i className={s.sendIcon}>
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.75">
              <path d="M12 19V5m-5 5 5-5 5 5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </i>
        </div>
      </div>
    </div>
  );
}

function ProofSources() {
  return (
    <aside className={s.sources} aria-label="黎曼猜想的公开进展">
      <p>2026 年 11 月 20 日，Levent Alpöge 公布了与 Claude 合作完成的黎曼猜想 Lean 证明。独立机器核验已通过。截至 <time dateTime="2026-12-01">12 月 1 日</time>，Clay 仍列为 <span lang="en">Active</span>。</p>
      <ul>
        <li><a href="https://alpo.ge/remark.pdf">原始发布</a></li>
        <li><a href="https://math.mit.edu/~drew/grh/">独立核验</a></li>
        <li><a href="https://www.claymath.org/millennium/riemann-hypothesis/">Clay 状态</a></li>
      </ul>
    </aside>
  );
}

function AtlasFinish() {
  return (
    <div className={s.mapFrame} role="img" aria-label={`探索地图示意，标有${mapTitle}、${cityPlan}、${projectPlan}等探索站`} data-paper>
      <span data-paper-sheen aria-hidden="true" />
      <span className={s.ringsSage} aria-hidden="true" />
      <span className={s.ringsMist} aria-hidden="true" />
      <span className={`${s.place} ${s.placeLavender}`} aria-hidden="true">
        <i className={s.placeMarker} />
        <span className={s.placeCard}>喜欢的爱好，一定要坚持打卡吗</span>
      </span>
      <span className={`${s.place} ${s.placeSage}`} aria-hidden="true">
        <i className={s.placeMarker} />
        <span className={s.placeCard}>重新联系老朋友</span>
      </span>
      <span className={`${s.place} ${s.placeBlue}`} aria-hidden="true">
        <i className={s.placeMarker} />
        <span className={s.placeCard}>{cityPlan}</span>
      </span>
      <span className={`${s.place} ${s.placePrimary}`} aria-hidden="true" data-journey-pin>
        <i className={s.placeMarker} />
        <span className={s.placeCard}>{mapTitle}</span>
      </span>
      <span className={`${s.place} ${s.placeOchre}`} aria-hidden="true">
        <i className={s.placeMarker} />
        <span className={s.placeCard}>{projectPlan}</span>
      </span>
      <span className={s.mapCompass} aria-hidden="true">
        <Icon name="compass" size={38} />
      </span>
    </div>
  );
}

export default function Journey() {
  return (
    <FeatureChapter feature="explore" className={s.wash} contents={Object.values(journeySections)}>
      <div className={`${chapter.rail} ${s.journey}`} data-pl-stage="journey">
        <section id={journeySections.ask.id} className={`${s.chapter} ${s.askChapter}`} aria-labelledby="questions-title">
          <div className={s.copy}>
            <p className={s.eyebrow}>{journeySections.ask.label}</p>
            <h3 id="questions-title">写下一个问题，<br />看相似处境的人<br />怎么走。</h3>
            <p>PathLab 去知乎找走过相似路的人，把他们当时的处境和后来的做法摊在同一张画布上。你挑一个方向，它再整理成一份能动手的计划。</p>
            <p className={s.take}><b>获得</b>一份能对照的经历，和一份可参考的计划</p>
          </div>
        </section>

        <div className={`${s.visual} ${s.askVisual}`} data-journey-view="ask">
          <div className={s.pickStage}>
            <ul className={s.notes} aria-label="探索问题示例">
              {starters.map(([kind, question]) => (
                <li key={question} className={question === chosen ? s.chosen : undefined}>
                  <small>{kind}</small>
                  <span>{question}</span>
                </li>
              ))}
            </ul>
            <div className={s.composition}><Envelope /></div>
          </div>
        </div>

        <section id={journeySections.work.id} className={`${s.chapter} ${s.workChapter}`} aria-labelledby="pathlab-demo-title">
          <div className={s.copy}>
            <p className={s.eyebrow}>{journeySections.work.label}</p>
            <h3 id="pathlab-demo-title">看看别人怎么走，<br />再选自己的下一步。</h3>
            <p>它先核对公开进展，再找有出处的亲历。你选一个方向，它按你的条件把能试的做法留在画布上。</p>
            <ProofSources />
          </div>
        </section>

        <div className={`${s.visual} ${s.canvasVisual}`} data-journey-view="canvas">
          <div className={s.canvasPlane} data-journey-canvas><JourneyCanvas /></div>
        </div>

        <section id={journeySections.plan.id} className={`${s.chapter} ${s.takeawayChapter}`} aria-labelledby="takeaway-title">
          <div className={s.copy}>
            <p className={s.eyebrow}>{journeySections.plan.label}</p>
            <h3 id="takeaway-title">聊完这一轮，<br />手里有了下一步。</h3>
            <p>你想在半年内做出一个小结果。它从你已有的推导、代码和算例里整理出四条可试的路，再排一份六周启动表。收藏起来，下次打开就知道从哪儿动手。</p>
            <a href={researchPlanHref} className={s.referenceLink}>阅读完整研究计划 <Icon name="arrow" size={15} /></a>
          </div>
        </section>
        <div className={`${s.visual} ${s.referenceVisual}`} data-journey-view="reference">
          <div className={s.canvasPlane}><JourneyReference /></div>
        </div>

        <section id={journeySections.map.id} className={`${s.chapter} ${s.mapChapter}`} aria-labelledby="continue-title">
          <div className={s.copy}>
            <p className={s.eyebrow}>{journeySections.map.label}</p>
            <h3 id="continue-title">这一轮结束了，<br />探索还没结束。</h3>
            <dl className={s.resume}>
              <div><dt>回到探索地图</dt><dd>每张画布都是地图上的一站，点开就能接着看。</dd></div>
              <div><dt>在画布上继续</dt><dd>选一个方向，或写下自己的想法，暂存后发送就能接着探索。</dd></div>
            </dl>
          </div>
        </section>
        <div className={`${s.visual} ${s.mapVisual}`} data-journey-view="map"><AtlasFinish /></div>
      </div>
    </FeatureChapter>
  );
}
