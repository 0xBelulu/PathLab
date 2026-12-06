"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { ShareDialog } from "@/components/shares/canvas-preview-dialog";
import { Icon } from "@/components/ui/icons";
import { TutorialNote } from "@/components/ui/tutorial-note";
import type { TutorialChapter } from "@/lib/client/tutorial";
import { kanshanAvatarSrc } from "@/lib/person-avatars";

type PaperTone = "sage" | "apricot" | "mist" | "clay";

type Chapter = {
  id: TutorialChapter;
  code: string;
  tone: PaperTone;
  situation: string;
  title: string;
  scope: string;
  summary: string;
  route: readonly string[];
  cover: string;
  trail: { cx: number; cy: number };
};

const chapters: readonly Chapter[] = [
  {
    id: "interview",
    code: "01",
    tone: "sage",
    situation: "不知问什么时",
    title: "让小山认识你",
    scope: "地图 · 小山采访",
    summary: "和小山聊几句近况，看看怎么把闲聊收成两道可探索的问题。",
    route: ["进地图点采访", "聊近况与想试的事", "收下下一站题卡"],
    cover: "/pathlab/tutorial/interview.webp",
    trail: { cx: 18, cy: 14 },
  },
  {
    id: "intro",
    code: "02",
    tone: "apricot",
    situation: "带着问题出发",
    title: "核心篇",
    scope: "开始 · 画布 · 地图",
    summary: "从一个问题开始，体验思考档位、画布读经历与整理地图。",
    route: ["发出示例问题", "画布读真实经历", "整理地图文件夹"],
    cover: "/pathlab/tutorial/intro.webp",
    trail: { cx: 72, cy: 10 },
  },
  {
    id: "message",
    code: "03",
    tone: "mist",
    situation: "想向某人请教",
    title: "写消息给作者",
    scope: "工作室 · 写信",
    summary: "在工作室找回一段经历，划选引用并改出一条请教消息。",
    route: ["找回看过的经历", "对齐细节起草", "引用改第 2 版"],
    cover: "/pathlab/tutorial/message.webp",
    trail: { cx: 128, cy: 12 },
  },
  {
    id: "group-chat",
    code: "04",
    tone: "clay",
    situation: "想和几个人一起聊",
    title: "分身群聊",
    scope: "工作室 · 分身群聊",
    summary: "选几位看过的人，等分身设定写好，再加入他们的聊天。",
    route: ["选人建群", "看分身写入设定", "点名接话"],
    cover: kanshanAvatarSrc("glasses"),
    trail: { cx: 182, cy: 8 },
  },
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

export function TutorialCatalog({ onStart, onInterview, onMessage, onGroupChat, onClose }: {
  onStart: () => void; onInterview: () => void; onMessage: () => void; onGroupChat: () => void; onClose: () => void;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [motion, setMotion] = useState<"forward" | "back">();
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const panelRef = useRef<HTMLElement>(null);
  const heightMotion = useRef<{ fromHeight: number; targetId: TutorialChapter } | undefined>(undefined);
  const heightAnim = useRef<Animation | undefined>(undefined);
  const active = chapters[activeIndex] ?? chapters[0];

  function chooseChapter(nextIndex: number, focusTab = false) {
    if (nextIndex === activeIndex) return;
    const nextChapter = chapters[nextIndex];
    if (!nextChapter) return;
    if (typeof window !== "undefined" && panelRef.current) {
      heightMotion.current = {
        fromHeight: panelRef.current.getBoundingClientRect().height,
        targetId: nextChapter.id,
      };
    }
    setMotion(nextIndex > activeIndex ? "forward" : "back");
    setActiveIndex(nextIndex);
    if (focusTab) {
      const tab = tabs.current[nextIndex];
      tab?.focus({ preventScroll: true });
      tab?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    }
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | undefined;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      nextIndex = (index + 1) % chapters.length;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      nextIndex = (index - 1 + chapters.length) % chapters.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = chapters.length - 1;
    }
    if (nextIndex === undefined) return;
    event.preventDefault();
    chooseChapter(nextIndex, true);
  }

  // 切换章节时记录旧高度，排版后从旧高度平滑过渡到新高度，避免卡片跳动。
  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    const pending = heightMotion.current;
    const panel = panelRef.current;
    if (!pending || pending.targetId !== active.id || !panel) return;
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      typeof panel.animate !== "function"
    ) {
      heightMotion.current = undefined;
      return;
    }

    heightAnim.current?.cancel();
    const nextHeight = panel.getBoundingClientRect().height;
    if (Math.abs(nextHeight - pending.fromHeight) < 1) {
      heightMotion.current = undefined;
      return;
    }

    const style = getComputedStyle(panel);
    const duration = Number(style.getPropertyValue("--page-resize-ms")) || 340;
    const easing = style.getPropertyValue("--ease-page").trim() || "cubic-bezier(.22, .86, .34, 1)";
    panel.style.overflow = "hidden";
    const animation = panel.animate(
      [{ height: `${pending.fromHeight}px` }, { height: `${nextHeight}px` }],
      { duration, easing },
    );
    heightAnim.current = animation;
    let disposed = false;
    const finish = () => {
      if (heightAnim.current === animation) {
        heightAnim.current = undefined;
        panel.style.overflow = "";
      }
      if (!disposed && heightMotion.current === pending) {
        heightMotion.current = undefined;
      }
    };
    void animation.finished.then(finish, finish);

    return () => {
      disposed = true;
      if (heightAnim.current === animation) {
        heightAnim.current = undefined;
        animation.cancel();
        panel.style.overflow = "";
      }
    };
  }, [active.id]);

  function startSelected() {
    ({ intro: onStart, interview: onInterview, message: onMessage, "group-chat": onGroupChat })[active.id]();
  }

  return <ShareDialog className="tutorial-catalog paper-inset" title="新手教程"
    closeLabel="关闭新手教程" onClose={onClose}>
    <div className="tutorial-catalog-body">
      <div className="tutorial-catalog-rail">
        <div className="tutorial-catalog-tabs" role="tablist" aria-label="教程章节">
          {chapters.map((item, index) => {
            const selected = index === activeIndex;
            return <button
              key={item.id}
              ref={(node) => { tabs.current[index] = node; }}
              type="button"
              role="tab"
              id={`tutorial-tab-${item.id}`}
              aria-selected={selected}
              aria-controls="tutorial-chapter-panel"
              tabIndex={selected ? 0 : -1}
              data-chapter={item.id}
              data-paper={item.tone}
              className="tutorial-chapter-tab paper-tone paper-index-item"
              onClick={() => chooseChapter(index)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
            >
              <span className="tutorial-chapter-tab-meta">
                <span className="tutorial-chapter-code">
                  <span className="tutorial-chapter-dot" aria-hidden="true" />
                  {item.code}
                </span>
                <span className="tutorial-chapter-situation">{item.situation}</span>
              </span>
              <strong className="tutorial-chapter-tab-title">{item.title}</strong>
            </button>;
          })}
        </div>

        <svg className="tutorial-rail-trail" viewBox="0 0 200 22" fill="none" aria-hidden="true">
          <path
            className="tutorial-rail-path"
            d="M18 14Q46 6 72 10T128 12T182 8"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeDasharray="2 5"
            strokeLinecap="round"
          />
          {chapters.map((item, index) => <circle
            key={item.id}
            className="tutorial-rail-stop"
            data-active={index === activeIndex || undefined}
            cx={item.trail.cx}
            cy={item.trail.cy}
            r={index === activeIndex ? 3 : 2.3}
          />)}
          <circle
            className="tutorial-rail-halo"
            cx={0}
            cy={0}
            r={6.5}
            style={{ transform: `translate(${active.trail.cx}px, ${active.trail.cy}px)` }}
          />
        </svg>
      </div>

      <section
        ref={panelRef}
        id="tutorial-chapter-panel"
        role="tabpanel"
        aria-labelledby={`tutorial-tab-${active.id}`}
        className="tutorial-chapter-preview paper-card paper-tone"
        data-paper={active.tone}
      >
        <div key={active.id} className="tutorial-chapter-stage" data-motion={motion}>
          <svg className="tutorial-preview-contours" viewBox="0 0 260 130" fill="none" aria-hidden="true">
            <path
              className="tutorial-contour-lines"
              d="M40 14C108 38 162 16 250 40M20 48C96 72 170 42 258 66"
              stroke="#6e7f67"
              strokeOpacity=".22"
              strokeWidth="1"
            />
            <path
              className="tutorial-contour-route"
              d="M126 60C172 44 206 38 236 42"
              stroke="var(--accent)"
              strokeOpacity=".44"
              strokeWidth="1.25"
              strokeDasharray="2 5"
              strokeLinecap="round"
            />
            <circle className="tutorial-contour-pin" cx="236" cy="42" r="3" fill="var(--accent)" fillOpacity=".76" />
            <circle className="tutorial-contour-halo" cx="236" cy="42" r="7" stroke="var(--accent)" strokeOpacity=".24" strokeWidth="1" />
          </svg>

          <div className="tutorial-chapter-cover">
            <div className="tutorial-chapter-copy">
              <span className="tutorial-chapter-scope">{active.scope}</span>
              <h3>{active.title}</h3>
              <p className="tutorial-chapter-summary">{active.summary}</p>
            </div>

            <div className="tutorial-chapter-photo paper-card paper-tone paper-inset" data-paper={active.tone} aria-hidden="true">
              <span className="about-tape is-hero" />
              <div className="tutorial-chapter-photo-frame">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={active.cover} alt="" width={240} height={240} />
              </div>
            </div>
          </div>

          <ol className="tutorial-chapter-route" aria-label="本节步骤">
            {active.route.map((step, index) => <li
              key={step}
              style={{ "--step-index": index } as CSSProperties}
            >
              <span className="tutorial-route-num">{index + 1}.</span>
              <span>{step}</span>
            </li>)}
          </ol>
        </div>

        <div className="tutorial-chapter-actions">
          <p className="tutorial-catalog-footnote">离线演示，不改动账号记录</p>
          <button className="paper-action tutorial-catalog-start" type="button" onClick={startSelected}>
            <span>开始教程</span>
            <Icon name="arrow" className="arrow-nudge" />
          </button>
        </div>
      </section>
    </div>
  </ShareDialog>;
}
