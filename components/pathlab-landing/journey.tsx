import chapter from './chapter.module.css';
import { Icon } from '@/components/ui/icons';
import JourneyWork from './journey-work';
import JourneyCanvas from './journey-canvas';
import s from './journey.module.css';

const chosen = '每天很忙，怎么找回节奏？';
const starters = [
  ['学习', '线代题会算，可总觉得没学懂，怎么补？'],
  ['生活', chosen],
  ['关系', '朋友慢慢走散了，要挽回吗？'],
  ['选择', '换个城市，会不会更像自己？'],
  ['以后', '没什么大目标，也能过得很好吗？'],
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

function AtlasFinish() {
  return (
    <div className={s.mapFrame} role="img" aria-label="探索地图示意，标有每天很忙，怎么找回节奏？、换个城市、重新联系老朋友等探索站" data-paper>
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
        <span className={s.placeCard}>换个城市，会不会更像自己</span>
      </span>
      <span className={`${s.place} ${s.placePrimary}`} aria-hidden="true" data-journey-pin>
        <i className={s.placeMarker} />
        <span className={s.placeCard}>{chosen}</span>
      </span>
      <span className={`${s.place} ${s.placeOchre}`} aria-hidden="true">
        <i className={s.placeMarker} />
        <span className={s.placeCard}>一个人住以后怎么照顾自己</span>
      </span>
      <span className={s.mapCompass} aria-hidden="true">
        <Icon name="compass" size={38} />
      </span>
    </div>
  );
}

export default function Journey() {
  return (
    <div className={s.wash} data-pl-stage="journey">
      <div className={s.journey}>
        <section id="questions" className={`${s.chapter} ${s.askChapter}`} aria-labelledby="questions-title">
          <div className={s.copy}>
            <p className={s.eyebrow}>从一个问题开始</p>
            <h2 id="questions-title">什么都可以问。<br />没想清楚也可以。</h2>
            <p>不用先想好关键词。写下那个让你反复停住的念头。</p>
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

        <section id="demo" className={`${s.chapter} ${s.workChapter}`} aria-labelledby="pathlab-demo-title">
          <div className={s.copy}>
            <p className={s.eyebrow}>和小山一起探索</p>
            <h2 id="pathlab-demo-title">不是等一个答案。<br />是把问题摊开看。</h2>
            <p>AI 搭档小山去知乎找带出处的亲历，停下来问你关键条件，也能一起搭个小实验——线索全都留在画布上。</p>
          </div>
        </section>

        <div className={`${s.visual} ${s.workVisual}`} data-journey-view="work"><JourneyWork question={chosen} /></div>
        <div className={`${s.visual} ${s.canvasVisual}`} data-journey-view="canvas">
          <div className={s.canvasPlane} data-journey-canvas><JourneyCanvas question={chosen} /></div>
        </div>

        <section id="continue" className={`${s.chapter} ${s.mapChapter}`} aria-labelledby="continue-title">
          <div className={s.copy}>
            <p className={s.eyebrow}>下一站，由你选</p>
            <h2 id="continue-title">这一轮结束了，<br />探索还没结束。</h2>
            <dl className={s.resume}>
              <div><dt>回到探索地图</dt><dd>每张画布都是地图上的一站，点开就能接着看。</dd></div>
              <div><dt>在画布上继续</dt><dd>点「好，继续」，或写下自己的想法，在同一张画布上接着走。</dd></div>
            </dl>
          </div>
        </section>
        <div className={`${s.visual} ${s.mapVisual}`} data-journey-view="map"><AtlasFinish /></div>
      </div>
    </div>
  );
}
