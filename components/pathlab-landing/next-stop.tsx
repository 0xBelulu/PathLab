import type { CSSProperties } from 'react';
import chapter from './chapter.module.css';
import panel from './agent-panel.module.css';
import { Icon } from '@/components/ui/icons';
import s from './next-stop.module.css';

// 面板文案逐句取自 lib/atlas-interview.ts 与 lib/client/tutorial-scripts/interview.ts 的官方教程录制，
// 注释里的行号指向来源。落地页只做静态示意：不引入工作台组件，也不调用任何接口。

const title = '找到下一站'; // components/atlas/atlas-interview.tsx L93
const composerPlaceholder = '想继续聊的话就写在这里…'; // L305
const sideTitle = '下一站'; // components/atlas/atlas-topics.tsx L76
const sideEmpty = '聊清想探索的方向后，小山会把推荐放在这里。'; // L83

type Line = { lead?: string; text: string };
type Turn = {
  /** 在章节进度里的出现位置；0 表示一开始就在。 */
  at: number;
  user?: string;
  /** 已工作秒数，取自教程录制的 work.elapsedMs。 */
  work?: number;
  reply?: readonly Line[];
  options?: readonly string[];
  chosen?: number;
  pickAt?: number;
};

const turns: readonly Turn[] = [
  {
    at: 0,
    reply: [{ text: '想先聊你的哪一面，好让小山帮你找到下一站？' }], // lib/atlas-interview.ts L86
    options: ['我走过的路', '我喜欢做的事', '我做选择时在意的事', '我接下来想试的事'], // L79-L82
    chosen: 3,
    pickAt: 0.06,
  },
  { at: 0.06, user: '我接下来想试的事' }, // interview.ts L14
  { at: 0.1, work: 4 }, // L21 elapsedMs 3551
  {
    at: 0.12,
    reply: [
      { text: '「想试的事」范围挺大，先挑一个离你最近的切入面。' },
      { text: '有没有哪件事你已经想过几次，最近想先试上一小步？' },
    ], // L17
    options: ['一项想了很久还没学的手艺', '把囤着的想法做成一个小作品', '先动手改善作息或身体状态', '去接触一批平时碰不到的人'], // L18
    chosen: 3,
    pickAt: 0.26,
  },
  { at: 0.3, user: '去接触一批平时碰不到的人' }, // L29
  { at: 0.34, work: 6 }, // L43 elapsedMs 6151
  {
    at: 0.36,
    reply: [
      { lead: '① 兴趣现场', text: '——挑一个你本来就有兴趣的活动（徒步、桌游、书法都行），报名去一次本地活动。上手的事：到场一次，主动和 3 个人各聊两句，算不上熟也没关系。' },
      { lead: '② 借助熟人认识新朋友', text: '——让一位朋友带你去他的聚会，或者自己凑个小组，两三个人，每人再带一个新朋友。上手的事：办一次“朋友的朋友局”。' },
      { lead: '③ 深度交流局', text: '——去一次读书会或主题分享会，带上一本想推荐的书或一个自己的看法。上手的事：在一次分享会上开口说一次。' },
      { text: '这三类需要的时间和舒适度不太一样：①靠兴趣本身托着，最容易开口；②有熟人介绍，破冰最快；③聊得最深，但要准备一点东西。' },
      { text: '你更想先试哪一类？' },
    ], // L33-L39
    options: ['先试兴趣活动，去一次现场', '靠朋友带，办一次小聚会', '去一次读书会，我开口分享', '换一批方向'], // L40
    chosen: 0,
    pickAt: 0.52,
  },
  { at: 0.54, user: '先试兴趣活动，去一次现场' }, // L55
  { at: 0.57, work: 6 }, // L62 elapsedMs 5542
  {
    at: 0.59,
    reply: [
      { text: '去现场这一步有了。再问一句，好把下一站定得更准。' },
      { text: '第一次去这种兴趣活动，你更希望带走什么？' },
    ], // L58
    options: ['先熟悉气氛，不勉强说话', '认识一两个能再联系的人', '找到愿意长期混的圈子'], // L59
    chosen: 1,
    pickAt: 0.7,
  },
  { at: 0.72, user: '认识一两个能再联系的人' }, // L70
  { at: 0.75, work: 3 }, // L74 elapsedMs 2764
  { at: 0.77, reply: [{ text: '我把适合你的「下一站」放到右边了。' }] }, // L72
];

const cards = [
  {
    question: '第一次去兴趣活动怎么开口搭话？',
    reason: '按你选的兴趣活动首次到场的场景，参考同样第一次去的人怎么破冰。',
  },
  {
    question: '活动上加的人之后怎么再约？',
    reason: '你想认识一两个能再联系的人，这道题看别人怎么把一面之缘接下去。',
  },
] as const; // L82-L83

/** 元素在章节进度里的出现位置，--k 决定过渡带宽。 */
const at = (value: number, k = 14): CSSProperties => ({ '--at': value, '--k': k }) as CSSProperties;
const pick = (value: number): CSSProperties => ({ '--pick-at': value }) as CSSProperties;

export default function NextStop() {
  return (
    <section id="next-stop" data-pl-stage="next-stop" data-pl-pin className={`${chapter.chapter} ${s.nextStop}`} aria-labelledby="next-stop-title">
      <div className={s.pin}>
        <div className={`${chapter.rail} ${chapter.body} ${s.spread}`}>
          <div className={s.copy}>
            <p className={s.eyebrow}>下一站</p>
            <h2 id="next-stop-title">没有具体问题，<br />就先聊两句。</h2>
            <p>说说你在意什么、想试什么。它问几句，把方向收成两道题。</p>
            <p className={s.take}><b>出发</b>两道点一下就能开始探索的问题</p>
          </div>

          <div className={s.stage} data-pl-view>
            <div className={`${panel.panel} ${s.panel}`}>
              <header className={panel.panelHead}>
                <h3 className={panel.panelTitle}>{title}</h3>
                <div className={panel.panelActions}>
                  <span className={panel.panelAction}>Agent 状态</span>
                  <span className={panel.panelAction}>重新寻找</span>
                  <span className={panel.panelClose}><Icon name="close" size={15} /></span>
                </div>
              </header>

              <div className={panel.panelBody}>
                <section className={panel.column} aria-label="采访对话">
                  <div className={`${panel.thread} ${s.thread}`}>
                    {turns.map((turn, index) => {
                      const reveal = turn.at > 0 ? panel.reveal : undefined;
                      const style = turn.at > 0 ? at(turn.at) : undefined;
                      return <div className={s.turn} key={index}>
                        {turn.user && <p className={`${panel.msgUser} ${reveal ?? ''}`} style={style}>{turn.user}</p>}
                        {turn.work !== undefined && <span className={`${panel.work} ${reveal ?? ''}`} style={style}>
                          已工作 {turn.work} 秒<Icon name="chevron" size={12} />
                        </span>}
                        {turn.reply && <div className={`${panel.msg} ${s.msg} ${reveal ?? ''}`} style={style}>
                          {turn.reply.map(({ lead, text }) => <p key={text}>{lead && <strong>{lead}</strong>}{text}</p>)}
                        </div>}
                        {turn.options && <div className={`${panel.options} ${reveal ?? ''}`} style={style}>
                          {turn.options.map((option, optionIndex) => (
                            <span
                              className={panel.option}
                              data-chosen={optionIndex === turn.chosen ? '' : undefined}
                              style={optionIndex === turn.chosen ? pick(turn.pickAt ?? 0) : undefined}
                              key={option}
                            >{option}</span>
                          ))}
                        </div>}
                      </div>;
                    })}
                  </div>
                  <div className={panel.composer}>
                    <div className={`${panel.composerInput} ${panel.placeholder}`} data-placeholder>{composerPlaceholder}</div>
                    <div className={panel.composerBar}>
                      <span className={panel.chip}>DeepSeek</span>
                      <span className={panel.chip}>思考强度 <b>高</b></span>
                      <span className={panel.send} data-idle><Icon name="send" size={14} /></span>
                    </div>
                  </div>
                </section>

                <section className={panel.column} aria-label="下一站">
                  <h4 className={panel.sideHead}>{sideTitle}</h4>
                  <p className={`${panel.sideEmpty} ${panel.dismiss}`} style={at(0.8)}>{sideEmpty}</p>
                  <ul className={`${panel.cards} ${panel.sideBody}`}>
                    {cards.map(({ question, reason }, index) => (
                      <li className={`${panel.card} ${panel.reveal}`} style={at(0.82 + index * 0.07)} key={question}>
                        <span className={panel.cardCopy}>
                          <span className={panel.cardQuestion}>{question}</span>
                          <span className={panel.cardReason}>{reason}</span>
                        </span>
                        <Icon name="arrow" size={15} className={`${panel.cardArrow} arrow-nudge`} />
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
