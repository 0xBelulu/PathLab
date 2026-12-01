import { Icon } from '@/components/ui/icons';
import JourneyWork from './journey-work';
import s from './journey-canvas.module.css';

function GuideCursor() {
  return (
    <span className={s.guide} aria-hidden="true" data-journey-cursor>
      <svg width="23" height="27" viewBox="0 0 23 27" fill="none">
        <path d="M2 2v19l5-4 3.6 7.6 3.4-1.6-3.5-7.6 6.9-.6Z" fill="#fffdf6" stroke="#263731" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export default function JourneyCanvas({ question }: { question: string }) {
  return (
    <figure className={s.canvas} aria-label="探索画布示意">
      <div className={s.paper} data-paper>
        <span data-paper-sheen aria-hidden="true" />
        <div className={s.body}>
          <div className={s.titleRow}>
            <p className={s.kicker}>探索示意</p>
            <h3>{question}</h3>
          </div>

          <div className={s.thought}>
            <h4 className={s.kicker}>THOUGHT · 换个角度想</h4>
            <p>把「非做不可的事」和「想留给自己的小事」分开。先看看，今晚能不能给自己留出一段空档。</p>
            <div className={s.thoughtActions}>
              <ul className={s.choices} aria-label="探索方向">
                <li className={`${s.choice} ${s.direction}`} data-journey-target="direction">
                  <span className={s.choiceFace}><i aria-hidden="true"><Icon name="check" size={10} /></i>留给自己的固定空档</span>
                  <GuideCursor />
                </li>
                <li className={s.choice}><span className={s.choiceFace}><i aria-hidden="true" />先停掉一件消耗的事</span></li>
              </ul>
              <span className={s.directionSent}><Icon name="check" size={12} />想法已发送</span>
            </div>
          </div>

          <div className={s.resultsSlot}>
            <div className={s.work}><JourneyWork /></div>
            <div className={s.results} data-journey-results>
              <h4 className={s.resultsTitle}>他们的经历</h4>
              <ul className={s.tiles} aria-label="知乎亲历示意">
                <li className={`${s.tile} ${s.mirror}`}>
                  <span>相似处境</span>
                  <strong>一刷手机，整晚就过去了</strong>
                  <p>周行 · 下班后想歇一会，常常刷到睡觉。</p>
                </li>
                <li className={`${s.tile} ${s.solution}`}>
                  <span>后来怎么做</span>
                  <strong>晚饭后，把手机留在客厅</strong>
                  <p>周行 · 腾出的这段时间，先翻几页书。</p>
                </li>
              </ul>
            </div>
          </div>

          <div className={s.alignmentSlot}>
            <section className={s.alignment} data-journey-alignment>
              <h4 className={s.kicker}>对齐条件</h4>
              <p>工作日晚饭后，你能给自己留多久？</p>
              <div className={s.alignmentActions}>
                <ul className={s.choices} aria-label="可用时间">
                  <li className={s.choice}><span className={s.choiceFace}><i aria-hidden="true" />10 分钟</span></li>
                  <li className={`${s.choice} ${s.answer}`}><span className={s.choiceFace}><i aria-hidden="true"><Icon name="check" size={10} /></i>20 分钟</span></li>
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
                <p className={s.kicker}>一份参考</p>
                <h4>一周留白试行表</h4>
                <p>周一、周三晚饭后各留 <strong>20 分钟</strong>。手机放客厅，读几页书或坐一会儿。<br />周五回看哪一次最容易被打断。</p>
              </div>
            </article>
            <p className={s.continuation}><span>接着往下探</span>试一周后回来复盘<Icon name="arrow" size={15} /></p>
          </div>
        </div>
      </div>
    </figure>
  );
}
