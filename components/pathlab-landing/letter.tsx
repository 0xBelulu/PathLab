import { Fragment, type CSSProperties } from 'react';
import chapter from './chapter.module.css';
import panel from './agent-panel.module.css';
import { AgentOptions, AgentReply, AgentReveal, agentTiming } from './agent-reveal';
import { Icon } from '@/components/ui/icons';
import LetterAnnotation from './letter-annotation';
import { letterRevision } from './letter-timing';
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
    from: .14, to: .18, click: [.181, .351],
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
    from: .354, to: .388, click: [.389, .559],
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

const draftTimings = [[.574, .588], [.588, .645], [.645, .67], [.67, .725], [.725, .742]] as const;
const draftReply = receiptDrafted.map(text => ({ text }));
const revisedReply = receiptRevised.map(text => ({ text }));

export default function Letter() {
  const { playbackEnd, sentAt, messageEnd, rewriteFrom, rewriteTo, replyFrom, replyTo } = letterRevision;
  return (
    <section data-pl-stage="letter" data-pl-pin data-pl-dialogue className={`${chapter.chapter} ${panel.dialogue} ${s.section}`} style={{ '--letter-end': playbackEnd } as CSSProperties} aria-labelledby="letter-title">
      <div className={panel.pin}>
        <div className={`${chapter.rail} ${chapter.body} ${panel.spread}`}>
          <div className={panel.copy}>
            <p className={panel.eyebrow}>给作者写信</p>
            <h3 id="letter-title">读到一个人，<br />把想问的话写下来。</h3>
            <p>说清想问哪一段、自己的经历写多少，小山会帮你起草。不满意的段落，可以划出来请它改。写好后，复制草稿，自己去知乎发送。</p>
            <p className={panel.take}><b>带走</b>一条可复制的请教消息</p>
          </div>

          <div className={panel.view} data-pl-view>
            <div className={`${panel.panel} ${s.playback}`}>
              <header className={panel.panelHead}>
                <h4 className={panel.panelTitle}>{title}</h4>
                <span className={panel.panelClose}><Icon name="close" size={15} /></span>
              </header>

              <div className={panel.panelBody}>
                <section className={`${panel.column} ${panel.paper}`} aria-label="草稿">
                  <header className={panel.paperHead}>
                    <h4 className={panel.paperTitle}>{draftTitle}</h4>
                    <span className={panel.version}>
                      <span className={panel.fadeOut} style={agentTiming(rewriteTo, rewriteTo + .019)}>
                        <span className={panel.fadeIn} style={agentTiming(.742, .755)}>第 1 版</span>
                      </span>
                      <span className={panel.fadeIn} style={agentTiming(rewriteTo, rewriteTo + .019)}>第 2 版</span>
                    </span>
                  </header>
                  <div className={panel.paperBody}>
                    <AgentReveal from={.554} to={.574} dismiss>
                      <p className={panel.placeholder}>{draftPlaceholder}</p>
                    </AgentReveal>
                    {draft.map((paragraph, index) => {
                      const [from, to] = draftTimings[index];
                      return index === 1
                        ? <div className={`${panel.swap} ${s.annotationAnchor}`} key={paragraph}>
                          <div className={panel.fadeOut} style={agentTiming(rewriteFrom - .018, rewriteFrom)}>
                            <AgentReveal from={from} to={to} output>
                              <p className={`${panel.draftParagraph} ${s.selectionParagraph}`} data-letter-selection>
                                <span className={s.selectionInk} data-letter-selection-ink aria-hidden="true" />
                                <span data-letter-selection-text>{paragraph}</span>
                                <span className={s.selectionPointer} data-letter-selection-pointer aria-hidden="true" hidden />
                              </p>
                            </AgentReveal>
                          </div>
                          <AgentReveal from={rewriteFrom} to={rewriteTo} output>
                            <p className={panel.draftParagraph}>
                              <span className={s.revisedText} style={{ '--rewrite-done': rewriteTo, '--reply-start': replyFrom, '--reply-end': replyTo } as CSSProperties}>{revised}</span>
                            </p>
                          </AgentReveal>
                          <LetterAnnotation comment={quoteComment} />
                        </div>
                        : <AgentReveal from={from} to={to} output key={paragraph}><p className={panel.draftParagraph}>{paragraph}</p></AgentReveal>;
                    })}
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
                  <div className={panel.thread}>
                    <div className={`${panel.fadeOut} ${panel.threadIntro}`} style={agentTiming(.027, .052)}>
                      <div className={panel.context}>
                        <h4>以下内容会被直接参考</h4>
                        <dl>
                          {context.map(([term, detail]) => <Fragment key={term}><dt>{term}</dt><dd>{detail}</dd></Fragment>)}
                        </dl>
                        <p className={panel.contextNote}>聊过的背景可以略过，直接提问。</p>
                      </div>
                    </div>
                    <div className={panel.threadFlow}>
                      <AgentReveal from={.052} to={.075}><p className={panel.msgUser}>{composerText}</p></AgentReveal>
                      <AgentReply from={.082} to={.135} lines={[{ text: intro }]} />
                      {questions.map(({ from, to, click, label, question, chosen, options }) => (
                        <AgentReveal from={from} to={to} key={question}>
                          <div className={panel.ask}>
                            <span className={panel.askLabel}>{label}</span>
                            <span className={panel.askQuestion}>{question}</span>
                            <AgentOptions options={options} chosen={chosen} click={click} />
                          </div>
                        </AgentReveal>
                      ))}
                      <AgentReply from={.742} to={.806} lines={draftReply} />
                      <AgentReveal from={sentAt} to={messageEnd}>
                        <div className={panel.quote} data-letter-annotation-sent>
                          <span className={panel.quoteComment}>{quoteComment}</span>
                          <span className={panel.quoteText}>{quoteText}</span>
                        </div>
                      </AgentReveal>
                      <AgentReply from={replyFrom} to={replyTo} lines={revisedReply} />
                    </div>
                  </div>
                  <div className={panel.composer}>
                    <div className={panel.composerInput}>
                      <span className={panel.swap}>
                        <span className={panel.fadeOut} style={agentTiming(.044, .065)}>{composerText}</span>
                        <span className={`${panel.placeholder} ${panel.fadeIn}`} style={agentTiming(.056, .075)}>{composerPlaceholder}</span>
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
