import { Icon } from '@/components/ui/icons';
import JourneyReference from './journey-reference';
import JourneyWork from './journey-work';
import s from './journey-canvas.module.css';

const months = [1, 2, 3, 4, 5, 6];

function GuideCursor() {
  return (
    <span className={s.guide} aria-hidden="true" data-journey-cursor>
      <svg width="23" height="27" viewBox="0 0 23 27" fill="none">
        <path d="M2 2v19l5-4 3.6 7.6 3.4-1.6-3.5-7.6 6.9-.6Z" fill="#fffdf6" stroke="#263731" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export default function JourneyCanvas() {
  return (
    <figure className={s.canvas} aria-label="探索画布示意">
      <div className={s.paper} data-paper>
        <span data-paper-sheen aria-hidden="true" />
        <div className={s.body}>
          <div className={s.titleRow}>
            <p className={s.kicker}>情境示例</p>
            <h3>五年研究之后</h3>
          </div>

          <div className={s.dispatch}>
            <time dateTime="2026-11-20">2026 · 11 · 20</time>
            <span>Lean 证明公开，已通过独立机器核验</span>
          </div>

          <div className={s.thought}>
            <h4 className={s.kicker}>THOUGHT · 换个角度想</h4>
            <p>这五年积下来的方法，还能解什么题？</p>
            <div className={s.thoughtActions}>
              <ul className={s.choices} aria-label="探索方向">
                <li className={`${s.choice} ${s.direction}`} data-journey-target="direction">
                  <span className={s.choiceFace}><i aria-hidden="true"><Icon name="check" size={10} /></i>看看被抢先之后</span>
                  <GuideCursor />
                </li>
                <li className={s.choice}><span className={s.choiceFace}><i aria-hidden="true" />盘点还能用的方法</span></li>
              </ul>
              <span className={s.directionSent}><Icon name="check" size={12} />想法已发送</span>
            </div>
          </div>

          <div className={s.resultsSlot}>
            <div className={s.work}><JourneyWork /></div>
            <div className={s.results} data-journey-results>
              <h4 className={s.resultsTitle}>相似处境与走法示意</h4>
              <ul className={s.tiles}>
                <li className={`${s.tile} ${s.mirror}`}>
                  <span>相似处境</span>
                  <strong>盯了几年的课题，被同行先发</strong>
                  <p>研究计划要改，积下的算例还在手里。</p>
                </li>
                <li className={`${s.tile} ${s.solution}`}>
                  <span>后来怎么做</span>
                  <strong>同一道题被抢先，就往深一层做</strong>
                  <p>从做透的一环里找还可以推进的小题。</p>
                </li>
              </ul>
            </div>
          </div>

          <div className={s.alignmentSlot}>
            <section className={s.alignment} data-journey-alignment>
              <h4 className={s.kicker}>对齐条件</h4>
              <p>接下来半年，你想先做出什么？</p>
              <div className={s.alignmentActions}>
                <ul className={s.choices} aria-label="半年目标">
                  <li className={s.choice}><span className={s.choiceFace}><i aria-hidden="true" />先整理已有方法</span></li>
                  <li className={`${s.choice} ${s.answer}`}><span className={s.choiceFace}><i aria-hidden="true"><Icon name="check" size={10} /></i>半年内交一个可发表的小结果</span></li>
                </ul>
                <span className={s.alignmentSubmission}>
                  <span className={s.staged} aria-hidden="true">已暂存</span>
                  <span className={`${s.choice} ${s.submit}`} data-journey-target="submit">
                    <span className={s.submitFace}>
                      <span className={s.toSend} aria-hidden="true">发送<Icon name="send" size={13} /></span>
                      <span className={s.sent}>已发送<Icon name="check" size={13} /></span>
                    </span>
                    <GuideCursor />
                  </span>
                </span>
              </div>
            </section>
          </div>

          <div className={s.noteSlot}>
            <article className={s.note} data-journey-note>
              <div className={s.noteIcon}><Icon name="document" size={19} /></div>
              <div>
                <p className={s.kicker}>小实验 · 半年能做多少研究？</p>
                <h4><strong>623.5</strong> 小时核心研究时间</h4>
                <p>每周 40 小时 × 4.33 周/月 × 6 个月 × 60%</p>
                <ol className={s.months} aria-label="六个月的时间刻度">
                  {months.map(month => <li key={month}>第 {month} 月</li>)}
                </ol>
              </div>
            </article>
            <p className={s.continuation}><span>接着往下探</span>排一份六周启动表<Icon name="arrow" size={15} /></p>
          </div>
        </div>
        <JourneyReference />
      </div>
    </figure>
  );
}
