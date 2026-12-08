import { Fragment } from 'react';
import chapter from './chapter.module.css';
import panel from './agent-panel.module.css';
import { AgentOptions, AgentReply, AgentReveal, agentTiming } from './agent-reveal';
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
  from: number;
  to: number;
} & ({ user: string } | { work: number } | {
  reply: readonly Line[];
  choices?: {
    from: number;
    options: readonly string[];
    chosen: number;
    click: readonly [from: number, to: number];
  };
});

const turns: readonly Turn[] = [
  {
    from: -.05, to: 0,
    reply: [{ text: '想先聊你的哪一面，好让小山帮你找到下一站？' }], // lib/atlas-interview.ts L86
    choices: {
      from: -.02,
      options: ['我走过的路', '我喜欢做的事', '我做选择时在意的事', '我接下来想试的事'], // L79-L82
      chosen: 3,
      click: [.017, .147],
    },
  },
  { from: .148, to: .162, user: '我接下来想试的事' }, // interview.ts L14
  { from: .165, to: .176, work: 4 }, // L21 elapsedMs 3551
  {
    from: .18, to: .224,
    reply: [
      { text: '「想试的事」范围挺大，先挑一个离你最近的切入面。' },
      { text: '有没有哪件事你已经想过几次，最近想先试上一小步？' },
    ], // L17
    choices: {
      from: .225,
      options: ['一项想了很久还没学的手艺', '把囤着的想法做成一个小作品', '先动手改善作息或身体状态', '去接触一批平时碰不到的人'], // L18
      chosen: 3,
      click: [.245, .375],
    },
  },
  { from: .376, to: .39, user: '去接触一批平时碰不到的人' }, // L29
  { from: .392, to: .404, work: 6 }, // L43 elapsedMs 6151
  {
    from: .405, to: .532,
    reply: [
      { lead: '① 兴趣现场', text: '——挑一个你本来就有兴趣的活动（徒步、桌游、书法都行），报名去一次本地活动。上手的事：到场一次，主动和 3 个人各聊两句，算不上熟也没关系。' },
      { lead: '② 借助熟人认识新朋友', text: '——让一位朋友带你去他的聚会，或者自己凑个小组，两三个人，每人再带一个新朋友。上手的事：办一次“朋友的朋友局”。' },
      { lead: '③ 深度交流局', text: '——去一次读书会或主题分享会，带上一本想推荐的书或一个自己的看法。上手的事：在一次分享会上开口说一次。' },
      { text: '这三类需要的时间和舒适度不太一样：①靠兴趣本身托着，最容易开口；②有熟人介绍，破冰最快；③聊得最深，但要准备一点东西。' },
      { text: '你更想先试哪一类？' },
    ], // L33-L39
    choices: {
      from: .532,
      options: ['先试兴趣活动，去一次现场', '靠朋友带，办一次小聚会', '去一次读书会，我开口分享', '换一批方向'], // L40
      chosen: 0,
      click: [.552, .682],
    },
  },
  { from: .683, to: .695, user: '先试兴趣活动，去一次现场' }, // L55
  { from: .698, to: .709, work: 6 }, // L62 elapsedMs 5542
  {
    from: .712, to: .741,
    reply: [
      { text: '去现场这一步有了。再问一句，好把下一站定得更准。' },
      { text: '第一次去这种兴趣活动，你更希望带走什么？' },
    ], // L58
    choices: {
      from: .742,
      options: ['先熟悉气氛，不勉强说话', '认识一两个能再联系的人', '找到愿意长期混的圈子'], // L59
      chosen: 1,
      click: [.762, .892],
    },
  },
  { from: .893, to: .905, user: '认识一两个能再联系的人' }, // L70
  { from: .908, to: .917, work: 3 }, // L74 elapsedMs 2764
  { from: .92, to: .942, reply: [{ text: '我把适合你的「下一站」放到右边了。' }] }, // L72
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

export default function NextStop() {
  return (
    <section data-pl-stage="next-stop" data-pl-pin data-pl-dialogue className={`${chapter.chapter} ${panel.dialogue} ${s.section}`} aria-labelledby="next-stop-title">
      <div className={panel.pin}>
        <div className={`${chapter.rail} ${chapter.body} ${panel.spread}`}>
          <div className={panel.copy}>
            <p className={panel.eyebrow}>聊出一个方向</p>
            <h3 id="next-stop-title">没有具体问题，<br />就先聊两句。</h3>
            <p>说说你在意什么、想试什么。它问几句，把方向收成两道题。</p>
            <p className={panel.take}><b>出发</b>两道点一下就能开始探索的问题</p>
          </div>

          <div className={panel.view} data-pl-view>
            <div className={`${panel.panel} ${s.playback}`}>
              <header className={panel.panelHead}>
                <h4 className={panel.panelTitle}>{title}</h4>
                <div className={panel.panelActions}>
                  <span className={panel.panelAction}>Agent 状态</span>
                  <span className={panel.panelAction}>重新寻找</span>
                  <span className={panel.panelClose}><Icon name="close" size={15} /></span>
                </div>
              </header>

              <div className={panel.panelBody}>
                <section className={`${panel.column} ${s.interview}`} aria-label="采访对话">
                  <div className={panel.thread}>
                    <div className={panel.threadFlow}>
                      {turns.map(turn => {
                        const { from, to } = turn;
                        if ('user' in turn) return <AgentReveal from={from} to={to} key={from}><p className={panel.msgUser}>{turn.user}</p></AgentReveal>;
                        if ('work' in turn) return <AgentReveal from={from} to={to} key={from}>
                          <span className={panel.work}>已工作 {turn.work} 秒<Icon name="chevron" size={12} /></span>
                        </AgentReveal>;
                        const { choices } = turn;
                        return <Fragment key={from}>
                          <AgentReply from={from} to={to} lines={turn.reply} />
                          {choices && <AgentReveal from={choices.from} to={choices.from + .019}>
                            <AgentOptions options={choices.options} chosen={choices.chosen} click={choices.click} />
                          </AgentReveal>}
                        </Fragment>;
                      })}
                    </div>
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
                  <div className={s.recommendations}>
                    <p className={`${panel.sideEmpty} ${panel.fadeOut}`} style={agentTiming(.835, .865)}>{sideEmpty}</p>
                    <ul className={`${panel.cards} ${panel.sideBody}`}>
                      {cards.map(({ question, reason }, index) => (
                        <li className={`${panel.card} ${s.recommendationCard}`} style={agentTiming(.86 + index * .038, .939 + index * .038)} key={question}>
                          <span className={panel.cardCopy}>
                            <span className={panel.cardQuestion}>{question}</span>
                            <span className={panel.cardReason}>{reason}</span>
                          </span>
                          <Icon name="arrow" size={15} className={`${panel.cardArrow} ${s.recommendationArrow}`} />
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
