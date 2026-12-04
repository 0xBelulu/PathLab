"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ShareDialog } from "@/components/shares/canvas-preview-dialog";
import { Icon, type IconName } from "@/components/ui/icons";
import { TutorialNote } from "@/components/ui/tutorial-note";
import type { TutorialChapter } from "@/lib/client/tutorial";

type Chapter = { id: TutorialChapter; title: string; summary: string; icon: IconName };

const chapters: readonly Chapter[] = [
  { id: "interview", title: "让小山认识你", summary: "聊聊近况，看看小山推荐的下一站", icon: "comment" },
  { id: "intro", title: "核心篇", summary: "从一个问题开始，走一遍探索流程", icon: "document" },
  { id: "message", title: "写消息给作者", summary: "从一篇经历出发，起草一条请教消息", icon: "edit" },
];

export function TutorialInvitation({ onOptOut, onClose }: {
  onOptOut: () => void; onClose: () => void;
}) {
  return <TutorialNote className="tutorial-invitation" title="欢迎来到 PathLab" onClose={onClose}
    targetSelector='[data-tutorial-highlight="target"]' scrollTarget={false}
    actions={
      <button className="paper-action is-quiet" type="button" onClick={onOptOut}>不再提示</button>
    }>
    <p>打开顶栏的「更多」，再选「新手教程」。</p>
  </TutorialNote>;
}

export function TutorialCatalog({ onStart, onInterview, onMessage, onClose }: {
  onStart: () => void; onInterview: () => void; onMessage: () => void; onClose: () => void;
}) {
  const [chapter, setChapter] = useState<Chapter>();
  const from = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const isIntro = chapter?.id === "intro";
  const isInterview = chapter?.id === "interview";

  useLayoutEffect(() => {
    if (chapter) {
      if (body.current) body.current.scrollTop = 0;
      heading.current?.focus({ preventScroll: true });
    } else {
      from.current?.focus();
    }
  }, [chapter]);

  return <ShareDialog className="tutorial-catalog paper-inset" title={chapter?.title ?? "新手教程"}
    closeLabel="关闭新手教程" onClose={onClose} headerStart={chapter &&
      <button className="paper-action is-quiet tutorial-catalog-back" type="button" onClick={() => setChapter(undefined)}>
        <Icon name="arrow" />返回目录
      </button>}>
    <div className="tutorial-catalog-body" ref={body}>
      {/* 保留目录的高度，窄屏换页时纸张和关闭按钮不移动。 */}
      <div className="tutorial-catalog-index" aria-hidden={chapter ? true : undefined} inert={Boolean(chapter)}>
        {chapters.map((item) => <button key={item.id} type="button" className="tutorial-chapter-row" data-chapter={item.id}
          onClick={(event) => { from.current = event.currentTarget; setChapter(item); }}>
          <span className="tutorial-chapter-icon"><Icon name={item.icon} /></span>
          <span className="tutorial-chapter-label">
            <strong>{item.title}</strong>
            <span>{item.summary}</span>
          </span>
          <Icon name="chevron" size={14} />
        </button>)}
      </div>
      {chapter && <div className="tutorial-chapter-page" key={chapter.id}>
        <div className="tutorial-chapter-cover">
          <div>
            <p className="tutorial-chapter-kicker">新手教程</p>
            <h2 ref={heading} tabIndex={-1}>{chapter.title}</h2>
            <p className="tutorial-chapter-summary">{isIntro ? "带着一个问题出发，跟小山读经历、找线索。"
              : isInterview ? "看看小山怎么把一段闲聊变成两个可以探索的问题。" : "从回看找回一段经历，写一条想请教作者的消息。"}</p>
          </div>
          <div className="tutorial-chapter-photo paper-card paper-tone paper-inset" data-paper="sage" aria-hidden="true">
            <span className="about-tape is-hero" />
            <span className="tutorial-chapter-mascot" />
          </div>
        </div>
          <ul className="tutorial-chapter-route" aria-label="本节内容">
            {isIntro ? <><li>发出问题</li><li>阅读经历</li><li>回看探索</li></>
              : isInterview ? <><li>聊聊想试的事</li><li>看看下一站</li></> : <><li>回看经历</li><li>起草消息</li><li>引用改稿</li></>}
          </ul>
          <div className="tutorial-chapter-actions">
            <button className="paper-action tutorial-catalog-start" type="button" onClick={isIntro ? onStart : isInterview ? onInterview : onMessage}>
              开始教程<Icon name="arrow" />
            </button>
          </div>
      </div>}
    </div>
  </ShareDialog>;
}
