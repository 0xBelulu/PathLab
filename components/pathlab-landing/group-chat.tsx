import { Fragment, type CSSProperties } from 'react';
import chapter from './chapter.module.css';
import panel from './agent-panel.module.css';
import { AgentReveal, agentTiming } from './agent-reveal';
import GuideCursor from './guide-cursor';
import cursor from './guide-cursor.module.css';
import { Icon } from '@/components/ui/icons';
import s from './group-chat.module.css';

// 面板文案逐句取自 lib/client/tutorial-scripts/group-chat.ts 与
// components/favorites/group-chat-view.tsx 的官方教程录制。
// 落地页只做静态示意：不引入工作台组件，也不调用任何接口。

type Candidate = {
  id: string;
  name: string;
  avatar: string;
  tone: 'sage' | 'apricot' | 'mist' | 'clay';
  title: string;
  available: boolean;
  pickAt?: number;
  seatAt?: number;
  cursorTarget?: boolean;
};

const candidates: readonly Candidate[] = [
  {
    id: '1',
    name: '米春',
    avatar: '/pathlab/group-chat/avatars/glasses.webp',
    tone: 'sage',
    title: '白天种地，晚上写流水账',
    available: true,
    pickAt: .025,
    seatAt: .045,
  },
  {
    id: '2',
    name: '阿砚',
    avatar: '/pathlab/group-chat/avatars/beanie.webp',
    tone: 'apricot',
    title: '三十多岁才想找天赋，先把「热爱」这套说辞拆了一遍',
    available: true,
    pickAt: .085,
    seatAt: .1,
  },
  {
    id: '3',
    name: '杨毅',
    avatar: '/pathlab/group-chat/avatars/headphones.webp',
    tone: 'mist',
    title: '如愿做了喜欢的策划，栽在创意那一半',
    available: true,
    pickAt: .168,
    seatAt: .176,
    cursorTarget: true,
  },
  {
    id: '4',
    name: '唐禾',
    avatar: '/pathlab/group-chat/avatars/scarf.webp',
    tone: 'clay',
    title: '缺少原文材料',
    available: false,
  },
];

const seats = candidates.filter((person) => person.available);

type SeatStage = { count: string; notice: string; from: number; to: number; fadeOutAt?: number };

const seatStages: readonly SeatStage[] = [
  { count: '0 / 4 位', notice: '先选 2–4 位想一起聊的分身。', from: -.05, to: .045, fadeOutAt: .045 },
  { count: '1 / 4 位', notice: '米春', from: .052, to: .065, fadeOutAt: .1 },
  { count: '2 / 4 位', notice: '米春、阿砚', from: .108, to: .121, fadeOutAt: .175 },
  { count: '3 / 4 位', notice: '米春、阿砚、杨毅', from: .182, to: .195 },
];

function TimedLabel({ text, stage, first }: { text: string; stage: SeatStage; first: boolean }) {
  if (stage.fadeOutAt === undefined) {
    return <span className={panel.fadeIn} style={agentTiming(stage.from, stage.to)}>{text}</span>;
  }
  return (
    <span className={panel.fadeOut} style={agentTiming(stage.fadeOutAt, stage.fadeOutAt + .013)}>
      {first ? text : <span className={panel.fadeIn} style={agentTiming(stage.from, stage.to)}>{text}</span>}
    </span>
  );
}

type IdentityCard = {
  id: string;
  name: string;
  avatar: string;
  duration: string;
  experience: string;
  voice: string;
  appearAt: number;
  savedAt: number;
  sayFrom: number;
  sayTo: number;
  say2From?: number;
  say2To?: number;
};

// 经历与口吻拆自 lib/client/tutorial-scripts/group-chat.ts L9、L17、L25。
const identities: readonly IdentityCard[] = [
  {
    id: '1',
    name: '米春',
    avatar: '/pathlab/group-chat/avatars/glasses.webp',
    duration: '2.5 秒',
    experience: '白天干农活，晚上传图写流水账；后来图文被夸，也想着有机会出去打工。',
    voice: '常带「开心」「带劲」，聊写作最在意被看见与被鼓励。',
    appearAt: .295,
    savedAt: .345,
    sayFrom: .505,
    sayTo: .585,
    say2From: .855,
    say2To: 1.05,
  },
  {
    id: '2',
    name: '阿砚',
    avatar: '/pathlab/group-chat/avatars/beanie.webp',
    duration: '2.1 秒',
    experience: '三十多岁每周拿五小时试好奇的事：上陶艺课、写观察、帮朋友做访谈。',
    voice: '说话爱先拆概念，追问你愿不愿意忍受枯燥重复。',
    appearAt: .36,
    savedAt: .41,
    sayFrom: .585,
    sayTo: .675,
  },
  {
    id: '3',
    name: '杨毅',
    avatar: '/pathlab/group-chat/avatars/headphones.webp',
    duration: '2.3 秒',
    experience: '自学进咨询公司做品牌策划，几年后因创意极慢而辞职。',
    voice: '习惯拆成「策略」和「创意」两半，在意想法能不能落地。',
    appearAt: .425,
    savedAt: .475,
    sayFrom: .675,
    sayTo: .758,
  },
];

const steps = [
  { id: '1', code: '01', title: '选人入座', hint: '挑 2–4 位不同处境的人' },
  { id: '2', code: '02', title: '立好分身', hint: '按原文写经历与说话口吻' },
  { id: '3', code: '03', title: '同桌碰撞', hint: '彼此接话反问，随时 @ 点名' },
] as const;

const messages = [
  {
    id: '1',
    name: '米春',
    avatar: '/pathlab/group-chat/avatars/glasses.webp',
    reason: '按入群顺序打招呼',
    workFrom: .505,
    workTo: .522,
    from: .522,
    to: .58,
    text: '大家好，我是米春。昨晚把地里摘的豆角照片一张张传上去，配了几行字，写完心里挺带劲的。',
  },
  {
    id: '2',
    name: '阿砚',
    avatar: '/pathlab/group-chat/avatars/beanie.webp',
    reason: '按入群顺序打招呼',
    workFrom: .585,
    workTo: .602,
    from: .602,
    to: .67,
    text: '我是阿砚。米春说的“带劲”我想拆一下——是传照片那会儿，还是写完最后几个字那一下？我自己写东西只有憋完才有点劲，前面四小时纯熬。',
  },
  {
    id: '3',
    name: '杨毅',
    avatar: '/pathlab/group-chat/avatars/headphones.webp',
    reason: '按入群顺序打招呼',
    workFrom: .675,
    workTo: .692,
    from: .692,
    to: .755,
    text: '我是杨毅，做品牌策划的。阿砚那四小时我懂——策略我很快，轮到创意就卡住，一个点能磨一整天，还未必能用。',
  },
] as const;

const followUpQuestion = '那天要是没拍照片，你还会想把摘豆角这件事写下来吗？';
const followUpReply = '没照片我大概也写，但会写得潦草——图在那儿，字才有处落。麻烦是摘豆角时手上没空拍，那份热乎劲只能晚上靠回忆补。';

export default function GroupChat() {
  return (
    <section data-pl-stage="group-chat" data-pl-pin data-pl-dialogue className={`${chapter.chapter} ${panel.dialogue} ${s.section}`} aria-labelledby="group-chat-title">
      <div className={panel.pin}>
        <div className={`${chapter.rail} ${chapter.body} ${panel.spread} ${s.playback}`} data-pl-view>
          <div className={panel.copy}>
            <p className={panel.eyebrow}>围桌对谈</p>
            <h3 id="group-chat-title">不同处境的人，<br />同桌撞个明白。</h3>
            <p>每条经验在各自的处境里都成立。让不同经历的分身在一起思考、彼此接话与反问，看清分歧背后的前提，再由你随时点名拉回自己的处境。</p>

            <ol className={s.steps} aria-label="分身群聊三步流程">
              {steps.map(({ id, code, title, hint }) => (
                <li key={id} className={s.step} data-step={id}>
                  <span className={s.stepCode}>{code}</span>
                  <span className={s.stepBody}>
                    <span className={s.stepTitle}>{title}</span>
                    <span className={s.stepHint}>{hint}</span>
                  </span>
                </li>
              ))}
            </ol>

            <p className={panel.take}><b>获得</b>一番多处境撞出来的判断</p>
          </div>

          <div className={panel.panel}>
            <header className={panel.panelHead}>
              <div className={s.headerSwap}>
                <div className={`${s.headerSlot} ${panel.fadeOut}`} style={agentTiming(.263, .285)}>
                  <div className={s.headerPhase}>
                    <h4 className={panel.panelTitle}>选人建群</h4>
                    <span className={s.headerMeta}>手选 2–4 位看过的人</span>
                  </div>
                </div>
                <div className={`${s.headerSlot} ${panel.fadeIn}`} style={agentTiming(.275, .299)}>
                  <div className={s.headerPhase}>
                    <h4 className={panel.panelTitle}>米春、阿砚、杨毅的群聊</h4>
                    <span className={s.headerMeta}>3 位分身</span>
                  </div>
                </div>
              </div>
              <span className={panel.panelClose}><Icon name="close" size={15} /></span>
            </header>

            <div className={s.stageDeck}>
              {/* 第一幕：从我看过的人选人入座，点击确认建群 */}
              <div className={`${s.stageCard} ${s.stagePicker}`}>
                <div className={s.pickerScene}>
                  <div className={s.pickerGrid}>
                    <div>
                      <div className={s.groupHeading}>
                        <h5>我看过的人</h5>
                        <span>有原文才能开聊</span>
                      </div>
                      <ul className={s.candidateGrid} aria-label="可选分身示例">
                        {candidates.map((person) => {
                          const style = person.pickAt !== undefined
                            ? { '--pick-at': person.pickAt } as CSSProperties
                            : undefined;
                          const targetClass = person.cursorTarget ? `${s.candidateTarget} ${cursor.target}` : '';
                          return (
                            <li
                              key={person.id}
                              className={`${s.candidateCard} ${targetClass}`}
                              data-tone={person.tone}
                              data-picked={person.available || undefined}
                              data-disabled={!person.available || undefined}
                              data-pick-at={person.pickAt}
                              style={style}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={person.avatar} alt="" className={s.avatar} width={88} height={88} loading="lazy" decoding="async" />
                              <span className={s.candidateCopy}>
                                <strong>{person.name}</strong>
                                <span>{person.title}</span>
                              </span>
                              <span className={s.checkCircle} aria-hidden="true">
                                <span className={s.checkLayer}>
                                  <Icon name="plus" size={12} className={s.iconPlus} />
                                  <Icon name="check" size={12} className={s.iconCheck} />
                                </span>
                              </span>
                              {person.cursorTarget && <GuideCursor />}
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <aside className={s.tableBox} aria-label="这张桌子">
                      <div className={s.groupHeading}>
                        <h5>这张桌子</h5>
                        <span className={s.countStack}>
                          {seatStages.map((stage, idx) => (
                            <span key={stage.count}>
                              <TimedLabel text={stage.count} stage={stage} first={idx === 0} />
                            </span>
                          ))}
                        </span>
                      </div>

                      <div className={s.seatsRow} aria-hidden="true">
                        {Array.from({ length: 4 }, (_, index) => {
                          const member = seats[index];
                          return (
                            <span key={index} className={s.seatSlot}>
                              <Icon name="user" size={15} />
                              {member && (
                                <span
                                  className={s.seatOccupied}
                                  style={{ '--seat-at': member.seatAt } as CSSProperties}
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={member.avatar} alt="" width={80} height={80} loading="lazy" decoding="async" />
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </div>

                      <div className={s.seatNoticeStack}>
                        {seatStages.map((stage, idx) => (
                          <span key={stage.count}>
                            <TimedLabel text={stage.notice} stage={stage} first={idx === 0} />
                          </span>
                        ))}
                      </div>

                      <span className={`${s.confirmBtn} ${cursor.target}`}>
                        <span>确认建群</span>
                        <Icon name="arrow" size={14} />
                        <GuideCursor />
                      </span>
                    </aside>
                  </div>
                </div>
              </div>

              {/* 第二、三幕：分身写入设定 + 顺序打招呼与 @ 点名 */}
              <div className={`${s.stageCard} ${s.stageRoom}`}>
                <div className={s.roomScene}>
                  <section className={s.rosterCol} aria-label="分身设定">
                    <div className={s.rosterHead}>
                      <h5>分身设定</h5>
                      <span>按选人顺序整理</span>
                    </div>
                    <ol className={s.identityList}>
                      {identities.map((person) => (
                        <li
                          key={person.id}
                          className={s.identityCard}
                          style={{
                            '--appear-at': person.appearAt,
                            '--saved-at': person.savedAt,
                            '--say-from': person.sayFrom,
                            '--say-to': person.sayTo,
                            '--say2-from': person.say2From ?? 9,
                            '--say2-to': person.say2To ?? 9,
                          } as CSSProperties}
                        >
                          <div className={s.identityCardTop}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={person.avatar} alt="" className={s.avatar} width={64} height={64} loading="lazy" decoding="async" />
                            <span className={s.identityName}>{person.name}</span>
                            <span className={s.identityBadge}>
                              <span className={s.badgeWriting}>写入设定中…</span>
                              <span className={s.badgeSaved}>
                                <Icon name="check" size={11} />
                                已写入 · {person.duration}
                              </span>
                            </span>
                          </div>
                          <div className={s.identityLines}>
                            <p><b>原文</b>{person.experience}</p>
                            <p><b>口吻</b>{person.voice}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </section>

                  <section className={s.chatCol} aria-label="群聊对话">
                    <div className={panel.thread}>
                      <div className={`${panel.fadeOut} ${panel.threadIntro}`} style={agentTiming(.485, .51)}>
                        <div className={s.roomIntro}>
                          <h5>先立好人设，再开聊</h5>
                          <p>每位分身的记忆和语气都先根据知乎原文整理写清，再按入群顺序互相打招呼。</p>
                          <span className={s.startChatPill}>
                            <span>开始聊天</span>
                            <Icon name="arrow" size={13} />
                          </span>
                        </div>
                      </div>

                      <div className={panel.threadFlow}>
                        {messages.map((msg) => (
                          <Fragment key={msg.id}>
                            <AgentReveal from={msg.workFrom} to={msg.workTo}>
                              <span className={panel.work}>
                                {msg.name} · 已工作（{msg.reason}）
                                <Icon name="chevron" size={12} />
                              </span>
                            </AgentReveal>
                            <AgentReveal from={msg.from} to={msg.to} output>
                              <div className={s.chatEntry}>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={msg.avatar} alt="" className={s.avatar} width={60} height={60} loading="lazy" decoding="async" />
                                <div className={s.chatEntryBody}>
                                  <div className={s.chatMeta}>
                                    <strong>{msg.name}</strong>
                                    <span>第 1 版设定</span>
                                  </div>
                                  <p className={s.chatBubble}>{msg.text}</p>
                                </div>
                              </div>
                            </AgentReveal>
                          </Fragment>
                        ))}

                        <AgentReveal from={.832} to={.852}>
                          <p className={s.userMessage}>
                            <span className={s.mention}>@米春</span>
                            {followUpQuestion}
                          </p>
                        </AgentReveal>

                        <AgentReveal from={.855} to={.87}>
                          <span className={panel.work}>
                            米春 · 已工作（被你点名）
                            <Icon name="chevron" size={12} />
                          </span>
                        </AgentReveal>

                        <AgentReveal from={.87} to={.94} output>
                          <div className={s.chatEntry}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/pathlab/group-chat/avatars/glasses.webp" alt="" className={s.avatar} width={60} height={60} loading="lazy" decoding="async" />
                            <div className={s.chatEntryBody}>
                              <div className={s.chatMeta}>
                                <strong>米春</strong>
                                <span>回应你的点名</span>
                              </div>
                              <p className={s.chatBubble}>{followUpReply}</p>
                            </div>
                          </div>
                        </AgentReveal>
                      </div>
                    </div>

                    <div className={panel.composer}>
                      <div className={panel.composerInput}>
                        <span className={panel.swap}>
                          <span className={`${panel.placeholder} ${panel.fadeOut}`} style={agentTiming(.755, .77)}>
                            输入 @ 可随时点名某位分身…
                          </span>
                          <span className={panel.fadeIn} style={agentTiming(.755, .775)}>
                            <span className={panel.fadeOut} style={agentTiming(.83, .848)}>
                              <span className={s.mention}>@米春</span>
                              {followUpQuestion}
                            </span>
                          </span>
                          <span className={`${panel.placeholder} ${panel.fadeIn}`} style={agentTiming(.835, .855)}>
                            继续插话，或再点名一位…
                          </span>
                        </span>
                      </div>
                      <div className={panel.composerBar}>
                        <span className={panel.chip}>DeepSeek</span>
                        <span className={panel.chip}>思考强度 <b>低</b></span>
                        <span className={`${panel.send} ${s.sendButton} ${cursor.target}`}>
                          <Icon name="send" size={14} />
                          <GuideCursor />
                        </span>
                      </div>
                    </div>
                  </section>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
