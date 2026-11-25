import JourneyWork from './journey-work';
import JourneyCanvas from './journey-canvas';
import s from './journey.module.css';

const chosen = '不想一直往上爬，可以吗？';
const starters = [
  ['工作','喜欢的事，一定要变成工作吗？'],
  ['生活', chosen],
  ['关系','朋友慢慢走散了，要挽回吗？'],
  ['选择','换个城市，会不会更像自己？'],
  ['以后','没什么大目标，也能过得很好吗？'],
  ['当下','每天都很忙，为什么还是觉得没进展？'],
] as const;

function Envelope() {
  return (
    <div className={s.envelope} aria-label="输入框示意">
      <div className={s.compose}>
        <span className={s.placeholder}>写下你正在想的事…</span>
        <p className={s.draft}>{chosen}</p>
        <div className={s.composeBar} aria-hidden="true">
          <span>DeepSeek</span><span>思考强度 · 高</span><i className={s.sendIcon}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.65"><path d="M12 19V5m-5 5 5-5 5 5" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </i>
        </div>
      </div>
    </div>
  );
}

function AtlasFinish() {
  return (
    <div className={s.mapFrame} role="img" aria-label="探索地图示意，标有不想一直往上爬、换个城市和重新联系老朋友">
      <svg viewBox="0 0 680 420" preserveAspectRatio="none" className={s.contours} fill="none" aria-hidden="true">
        <path d="M-20 335C93 294 146 351 264 284S400 294 512 205 617 178 702 120V441H-20Z" fill="#a8baa0" opacity=".36"/>
        <path d="M-20 284C99 246 148 306 241 244S378 250 479 170 591 145 700 90M-20 310C103 273 148 328 252 265S397 276 497 188 615 166 702 108M-20 337C109 298 158 359 266 290S405 296 518 214 637 192 704 138M-20 365C108 326 161 384 279 315S424 323 538 239 636 222 710 165M-24 220C82 184 131 233 217 171S367 194 459 112 586 98 704 36M-24 247C86 216 130 267 226 199S367 219 465 143 585 127 705 63M-20 177C92 143 133 191 206 135S348 151 439 85 565 70 703 13M-20 150C81 117 125 162 199 107S341 124 426 61 559 47 684 -13" stroke="#71896e" strokeOpacity=".67"/>
        <path d="M96 262c57-16 80 22 127-3 55-29 70-62 117-49 75 21 137-38 233-44" stroke="#846652" strokeOpacity=".55" strokeWidth="1.5" strokeDasharray="2 8" strokeLinecap="round"/>
      </svg>
      <span className={s.mapTitle} aria-hidden="true">探索地图 <i /> PATHLAB</span>
      <span className={`${s.pin} ${s.pinA}`} aria-hidden="true"><i />换个城市</span>
      <span className={`${s.pin} ${s.pinB}`} aria-hidden="true"><i />重新联系老朋友</span>
      <span className={`${s.pin} ${s.pinC}`} aria-hidden="true"><i />把喜欢的事留给自己</span>
      <span className={`${s.pin} ${s.primaryPin}`} aria-hidden="true" data-journey-pin><i />{chosen}</span>
      <span className={s.mapFoot} aria-hidden="true">探索记录 · 示意</span>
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
            <p>不用先想好关键词，也不用把心事说成一个标准问题。先写下那个让你反复停住的念头。</p>
            <p className={s.aside}>有时，你在找的不是一个答案，而是另一种问法。</p>
          </div>
        </section>

        <div className={`${s.visual} ${s.askVisual}`} data-journey-view="ask">
          <div className={s.pickStage}>
            <ul className={s.notes} aria-label="探索问题示例">
              {starters.map(([kind, question]) => (
                <li key={question} className={question === chosen ? s.chosen : undefined}><small>{kind}</small><span>{question}</span></li>
              ))}
            </ul>
            <div className={s.composition}><Envelope /></div>
          </div>
        </div>

        <section id="demo" className={`${s.chapter} ${s.workChapter}`} aria-labelledby="pathlab-demo-title">
          <div className={s.copy}>
            <p className={s.eyebrow}>和小山一起探索</p>
            <h2 id="pathlab-demo-title">不是等一个答案。<br />是把问题摊开看。</h2>
            <p>小山会去知乎找带出处的亲历。遇到会改变方向的条件，它可以停下来问你；有些想法，还能做成一个小实验。</p>
            <p className={s.aside}>不同的经历和新问题，都留在同一张画布上。不急着得出结论，先看看自己还有哪些走法。</p>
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
              <div><dt>回到探索地图</dt><dd>每张画布都是地图上的一站。哪天想回来，点开那个地点就能接着看。</dd></div>
              <div><dt>在画布上继续</dt><dd>小山提出下一步时，可以点「好，继续」，也可以写下自己的想法，在同一张画布上接着走。</dd></div>
            </dl>
          </div>
        </section>
        <div className={`${s.visual} ${s.mapVisual}`} data-journey-view="map"><AtlasFinish /></div>
      </div>
    </div>
  );
}
