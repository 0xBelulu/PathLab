import type { CSSProperties } from 'react';
import chapter from './chapter.module.css';
import panel from './agent-panel.module.css';
import { Icon } from '@/components/ui/icons';
import s from './letter.module.css';

// 面板文案逐句取自 components/favorites/consultation-dialog.tsx 与
// lib/client/tutorial-scripts/consultation.ts 的官方教程录制，注释里的行号指向来源。
// 落地页只做静态示意：不引入工作台组件，也不调用任何接口。

const title = '写消息给作者'; // consultation-dialog.tsx L563
const draftTitle = '草稿'; // L567
const draftPlaceholder = '草稿会写在这里，也可以直接编辑。'; // L612
const composerText = '想向这篇原文的作者请教'; // consultation.ts L14
const composerPlaceholder = '想问什么，或想怎么改？'; // consultation-dialog.tsx L718

const context = [
  ['人物经历', '各阶段的经历和原文摘录'],
  ['原探索对话', '最初的问题和近三轮对话'],
  ['画布索引', '当前画布上的卡片目录'],
] as const; // L661-L665

const intro = '这篇里可问的地方不少，先对上你想请她讲哪一段，我好把问题收得住。'; // consultation.ts L41

const questions = [
  {
    label: '问哪一段',
    question: '你更想请她讲哪一段？',
    chosen: 0,
    options: [
      '被抢发正好撞在「最怀疑要不要继续读博」那阵，她当时怎么决定继续',
      '「做到这份上，往下做呗」之后，往深里做的方向具体是怎么定下来的',
      '那个导师认为无法稳定存在的化合物，从做出来到卡在提纯这一段怎么过来的',
    ],
  },
  {
    label: '你自己的处境',
    question: '你自己的经历要写进去多少？',
    chosen: 0,
    options: [
      '只提一句：我这五年做的题被别人先解了',
      '不提自己，只问她的经历',
      '多写一点我现在的动摇和她的相似之处',
    ],
  },
] as const; // consultation.ts L41

// 草稿第 1 版，consultation.ts L112。
const draft = [
  '钟无艳你好，',
  '我在一篇讲论文被抢先发表的文章里读到你的回答，有一处记得很清楚：那篇抢先发的论文只做了你计划里相对简单的几个化合物，却把你们原先构思的故事主线讲完了；而你按发表时间推算，自己做出同样的结果应该还比对方早几个月。它偏偏发在你最怀疑自己应不应该继续读博的时候。',
  '我自己这五年盯着的题，前不久也被别人先解掉了，所以读到这里特别想问一句。',
  '你的处理写得很轻：「也没办法，做到这份上，往下做呗。」后面就一路往深里做。我想请教的是，这句话当时是怎么落到你心里的——是手里的东西已经沉到不好放手，是组里一贯往深里做的路给了你一个现成的方向，还是别的什么？回头看，你觉得真正让你决定不换题的那一点是什么？',
  '打扰你了，谢谢你愿意把这段写下来。',
];

// 第 2 版只改第二段，consultation.ts L144。
const revised = '我在一篇讲论文被抢先发表的文章里读到你的回答。那篇先发的论文只做了你计划里相对简单的几个化合物，却把你们原先构思的故事主线讲完了；你按发表时间推算，自己做出同样的结果其实还比对方早几个月。更难受的是，它偏偏发在你最怀疑自己该不该继续读博的时候。';

const quoteText = draft[1]; // consultation.ts L130
const quoteComment = '把这段顺成两三句，读起来像在跟作者说话。'; // L130

const receiptDrafted = [
  '草稿已经写好了（第 1 版），语气是诚恳的私信口吻，主要请你以自己的经历回答：那句「也没办法，做到这份上，往下做呗」在说时，你心里是怎么想的，回头看，真正让你没有换题的是哪一点。',
  '你只提一句自己的经历，已放在第二段：这五年盯着的题刚被别人先解掉。',
  '需要调整的话告诉我：比如她那篇「只做了相对简单的几个化合物」这个细节要不要留，或者想更简短、更郑重一些。',
]; // L115-L123

const receiptRevised = [
  '已经顺好了，现在这段分三句，读起来更像在当面说话，结尾那句「更难受的是，它偏偏发在…」放在最需要强调的位置。',
  '后面两段没动。',
  '如果还想再压缩，或者觉得「更难受的是」这三个字把她的感受说重了，我可以换成更中性的说法。',
]; // L147-L151

/** 元素在章节进度里的出现位置，--k 决定过渡带宽。 */
const at = (value: number, k = 14): CSSProperties => ({ '--at': value, '--k': k }) as CSSProperties;
const pick = (value: number): CSSProperties => ({ '--pick-at': value }) as CSSProperties;

export default function Letter() {
  return (
    <section id="letter" data-pl-stage="letter" data-pl-pin className={`${chapter.chapter} ${s.letter}`} aria-labelledby="letter-title">
      <div className={s.pin}>
        <div className={`${chapter.rail} ${chapter.body} ${s.spread}`}>
          <div className={s.copy}>
            <p className={s.eyebrow}>写信</p>
            <h2 id="letter-title">读到一个人，<br />把想问的话发出去。</h2>
            <p>说清你想问哪一段、自己的经历写多少，PathLab 起草成一条私信。哪一段不满意，划出来说一句，它只改那一段。</p>
            <p className={s.take}><b>发出</b>一条复制就能发给作者的私信</p>
          </div>

          <div className={s.stage} data-pl-view>
            <div className={`${panel.panel} ${s.panel}`}>
              <header className={panel.panelHead}>
                <h3 className={panel.panelTitle}>{title}</h3>
                <span className={panel.panelClose}><Icon name="close" size={15} /></span>
              </header>

              <div className={panel.panelBody}>
                <section className={`${panel.column} ${panel.paper}`} aria-label="草稿">
                  <header className={panel.paperHead}>
                    <h4 className={panel.paperTitle}>{draftTitle}</h4>
                    <span className={panel.version}>
                      <span className={panel.reveal} style={at(0.36)}>第 1 版</span>
                      <span className={panel.reveal} style={at(0.82, 18)}>第 2 版</span>
                    </span>
                  </header>
                  <div className={`${panel.paperBody} ${s.paperBody}`}>
                    <p className={`${panel.placeholder} ${panel.dismiss}`} style={at(0.3)}>{draftPlaceholder}</p>
                    {draft.map((paragraph, index) => index === 1
                      ? <div className={`${panel.swap} ${panel.reveal}`} style={at(0.4)} key={paragraph}>
                        <p className={panel.dismiss} style={at(0.8, 18)}>{paragraph}</p>
                        <p className={panel.reveal} style={at(0.82, 18)}>{revised}</p>
                      </div>
                      : <p className={panel.reveal} style={at(0.32 + index * 0.07)} key={paragraph}>{paragraph}</p>)}
                  </div>
                  <footer className={panel.paperFoot}>
                    <span className={panel.paperAction}><Icon name="copy" size={14} />复制草稿</span>
                    <span className={`${panel.paperAction} ${panel.paperLink}`}><Icon name="external" size={14} />查看知乎原文</span>
                  </footer>
                </section>

                <section className={panel.column} aria-label="对话">
                  <div className={panel.threadHead}>
                    <span className={panel.segmented}>
                      <span className={panel.segment} data-active>对话</span>
                      <span className={panel.segment}>Agent 状态</span>
                    </span>
                  </div>
                  <div className={`${panel.thread} ${s.thread}`}>
                    <div className={`${panel.context} ${panel.dismiss}`} style={at(0.05)}>
                      <h4>以下内容会被直接参考</h4>
                      <dl>
                        {context.map(([term, detail]) => <><dt key={term}>{term}</dt><dd key={detail}>{detail}</dd></>)}
                      </dl>
                      <p className={panel.contextNote}>聊过的背景可以略过，直接提问。</p>
                    </div>
                    <p className={`${panel.msgUser} ${panel.reveal}`} style={at(0.06)}>{composerText}</p>
                    <div className={`${panel.msg} ${panel.reveal}`} style={at(0.1)}><p>{intro}</p></div>
                    {questions.map(({ label, question, chosen, options }, index) => (
                      <div className={`${panel.ask} ${panel.reveal}`} style={at(0.13 + index * 0.05)} key={question}>
                        <span className={panel.askLabel}>{label}</span>
                        <span className={panel.askQuestion}>{question}</span>
                        <div className={panel.options}>
                          {options.map((option, optionIndex) => (
                            <span
                              className={panel.option}
                              data-chosen={optionIndex === chosen ? '' : undefined}
                              style={optionIndex === chosen ? pick(0.3) : undefined}
                              key={option}
                            >{option}</span>
                          ))}
                        </div>
                      </div>
                    ))}
                    <div className={`${panel.msg} ${panel.reveal}`} style={at(0.64)}>
                      {receiptDrafted.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                    </div>
                    <div className={`${panel.msg} ${panel.reveal}`} style={at(0.86)}>
                      {receiptRevised.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                    </div>
                  </div>
                  <div className={panel.composer}>
                    <div className={`${panel.quote} ${panel.reveal}`} style={at(0.7)}>
                      <span className={panel.quoteComment}>{quoteComment}</span>
                      <span className={panel.quoteText}>{quoteText}</span>
                    </div>
                    <div className={panel.composerInput}>
                      <span className={panel.swap}>
                        <span className={panel.dismiss} style={at(0.05)}>{composerText}</span>
                        <span className={`${panel.placeholder} ${panel.reveal}`} style={at(0.07)}>{composerPlaceholder}</span>
                      </span>
                    </div>
                    <div className={panel.composerBar}>
                      <span className={panel.chip}>DeepSeek</span>
                      <span className={panel.chip}>思考强度 <b>高</b></span>
                      <span className={panel.send}><Icon name="send" size={14} /></span>
                    </div>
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
