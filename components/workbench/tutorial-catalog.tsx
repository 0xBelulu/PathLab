"use client";

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { ShareDialog } from "@/components/shares/canvas-preview-dialog";
import { Icon } from "@/components/ui/icons";
import { TutorialNote } from "@/components/ui/tutorial-note";
import type { TutorialChapter } from "@/lib/client/tutorial";
import {
  animateBodyResize,
  animateDetailChrome,
  animateFlipCards,
  animatePathOpening,
  animatePathReturnChrome,
  computeTutorialPathGeometry,
  type TutorialEdgeId,
  type TutorialPathGeometry,
} from "@/lib/client/tutorial-catalog-motion";

type PaperTone = "sage" | "apricot" | "mist" | "clay";
type CatalogView = "path" | "detail";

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
    cover: "/pathlab/tutorial/group-chat.webp",
    trail: { cx: 182, cy: 8 },
  },
];

const chapterById: Record<TutorialChapter, Chapter> = {
  interview: chapters[0],
  intro: chapters[1],
  message: chapters[2],
  "group-chat": chapters[3],
};

const hoverConnections: Record<TutorialChapter, {
  edges: ReadonlySet<TutorialEdgeId | "234">;
  nodes: ReadonlySet<TutorialChapter>;
}> = {
  interview: { edges: new Set(["12"]), nodes: new Set(["interview", "intro"]) },
  intro: { edges: new Set(["12", "23", "24", "234"]), nodes: new Set(["interview", "intro", "message", "group-chat"]) },
  message: { edges: new Set(["23", "234"]), nodes: new Set(["intro", "message"]) },
  "group-chat": { edges: new Set(["24", "234"]), nodes: new Set(["intro", "group-chat"]) },
};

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
  const [view, setView] = useState<CatalogView>("path");
  const [activeIndex, setActiveIndex] = useState(0);
  const [motion, setMotion] = useState<"forward" | "back">();
  const [hoveredNode, setHoveredNode] = useState<TutorialChapter>();
  const [pathGeometry, setPathGeometry] = useState<TutorialPathGeometry>();

  const bodyRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const linksRef = useRef<SVGSVGElement>(null);
  const mapFooterRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<Partial<Record<TutorialChapter, HTMLButtonElement | null>>>({});
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const panelRef = useRef<HTMLElement>(null);
  const railTrailRef = useRef<SVGSVGElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);

  const runningAnimations = useRef<Animation[]>([]);
  const pendingOpening = useRef(true);
  const lastStageSize = useRef("");
  const pendingFlip = useRef<{
    toView: CatalogView;
    leadId: TutorialChapter;
    fromBodyHeight: number;
    fromRects: Map<TutorialChapter, DOMRect>;
  } | undefined>(undefined);
  const pendingFocus = useRef<"tab" | "node" | undefined>(undefined);
  const heightMotion = useRef<{ fromHeight: number; targetId: TutorialChapter } | undefined>(undefined);
  const heightAnim = useRef<Animation | undefined>(undefined);

  const active = chapters[activeIndex] ?? chapters[0];
  const activeConnection = hoveredNode ? hoverConnections[hoveredNode] : undefined;

  const cancelRunningAnimations = useCallback(() => {
    for (const anim of runningAnimations.current) anim.cancel();
    runningAnimations.current = [];
    if (bodyRef.current) {
      bodyRef.current.style.overflow = "";
      bodyRef.current.style.height = "";
    }
    stageRef.current?.classList.remove("is-flying");
    for (const node of Object.values(nodeRefs.current)) {
      if (node) node.style.zIndex = "";
    }
    for (const tab of tabs.current) {
      if (tab) tab.style.zIndex = "";
    }
  }, []);

  const syncPathGeometry = useCallback((force = false) => {
    const stage = stageRef.current;
    if (!stage) return;
    const geometry = computeTutorialPathGeometry(stage, nodeRefs.current);
    if (!geometry) return;
    if (!force && geometry.sizeKey === lastStageSize.current) return;
    lastStageSize.current = geometry.sizeKey;
    setPathGeometry(geometry);
  }, []);

  // 测量路线图节点坐标，并在窗口缩放时保持 SVG 轨迹对齐。
  useLayoutEffect(() => {
    if (typeof window === "undefined" || view !== "path") return;
    let active = true;
    syncPathGeometry(true);
    const stage = stageRef.current;
    if (!stage) return;

    const onResize = () => {
      if (active) syncPathGeometry(false);
    };
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver === "function") {
      observer = new ResizeObserver(onResize);
      observer.observe(stage);
    }
    window.addEventListener("resize", onResize);
    void document.fonts?.ready.then(onResize);
    return () => {
      active = false;
      observer?.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [view, syncPathGeometry]);

  // 路径图首帧开场，或从详情退回路径图时的 FLIP 散开编排。
  useLayoutEffect(() => {
    if (typeof window === "undefined" || view !== "path" || !pathGeometry) return;
    const flip = pendingFlip.current;
    if (flip?.toView === "path") {
      pendingFlip.current = undefined;
      pendingOpening.current = false;
      const registry = runningAnimations.current;
      const toBodyHeight = bodyRef.current?.getBoundingClientRect().height ?? 0;
      animateBodyResize(registry, bodyRef.current, flip.fromBodyHeight, toBodyHeight);
      animateFlipCards(
        registry,
        chapters.map((item) => ({ id: item.id, element: nodeRefs.current[item.id] ?? null })),
        flip.fromRects,
        flip.leadId,
        { duration: 400, baseDelay: 22, stage: stageRef.current },
      );
      animatePathReturnChrome(registry, linksRef.current, nodeRefs.current.intro, mapFooterRef.current);
      if (pendingFocus.current === "node") {
        pendingFocus.current = undefined;
        nodeRefs.current[flip.leadId]?.focus({ preventScroll: true });
      }
      return;
    }

    if (pendingOpening.current) {
      pendingOpening.current = false;
      animatePathOpening(runningAnimations.current, stageRef.current, linksRef.current, nodeRefs.current);
    }
  }, [view, pathGeometry]);

  // 从路径图点入详情时的 FLIP 收拢编排。
  useLayoutEffect(() => {
    if (typeof window === "undefined" || view !== "detail") return;
    const flip = pendingFlip.current;
    if (flip?.toView !== "detail") return;
    pendingFlip.current = undefined;
    const registry = runningAnimations.current;
    const toBodyHeight = bodyRef.current?.getBoundingClientRect().height ?? 0;
    animateBodyResize(registry, bodyRef.current, flip.fromBodyHeight, toBodyHeight);
    animateFlipCards(
      registry,
      chapters.map((item, index) => ({ id: item.id, element: tabs.current[index] ?? null })),
      flip.fromRects,
      flip.leadId,
      { duration: 390, baseDelay: 20 },
    );
    animateDetailChrome(registry, panelRef.current, railTrailRef.current, backButtonRef.current);
    if (pendingFocus.current === "tab") {
      pendingFocus.current = undefined;
      const targetIndex = chapters.findIndex((item) => item.id === flip.leadId);
      if (targetIndex >= 0) tabs.current[targetIndex]?.focus({ preventScroll: true });
    }
  }, [view]);

  useLayoutEffect(() => () => cancelRunningAnimations(), [cancelRunningAnimations]);

  function openChapterFromPath(chapterId: TutorialChapter, keyboard: boolean) {
    const nextIndex = chapters.findIndex((item) => item.id === chapterId);
    if (nextIndex < 0) return;

    cancelRunningAnimations();
    heightMotion.current = undefined;
    setHoveredNode(undefined);

    if (typeof window !== "undefined" && bodyRef.current) {
      const fromRects = new Map<TutorialChapter, DOMRect>();
      for (const item of chapters) {
        const el = nodeRefs.current[item.id];
        if (el) fromRects.set(item.id, el.getBoundingClientRect());
      }
      pendingFlip.current = {
        toView: "detail",
        leadId: chapterId,
        fromBodyHeight: bodyRef.current.getBoundingClientRect().height,
        fromRects,
      };
    }

    pendingFocus.current = keyboard ? "tab" : undefined;
    pendingOpening.current = false;
    lastStageSize.current = "";
    setPathGeometry(undefined);
    setMotion(undefined);
    setActiveIndex(nextIndex);
    setView("detail");
  }

  function returnToPath(keyboard: boolean) {
    cancelRunningAnimations();
    heightMotion.current = undefined;

    if (typeof window !== "undefined" && bodyRef.current) {
      const fromRects = new Map<TutorialChapter, DOMRect>();
      chapters.forEach((item, index) => {
        const el = tabs.current[index];
        if (el) fromRects.set(item.id, el.getBoundingClientRect());
      });
      pendingFlip.current = {
        toView: "path",
        leadId: active.id,
        fromBodyHeight: bodyRef.current.getBoundingClientRect().height,
        fromRects,
      };
    }

    pendingFocus.current = keyboard ? "node" : undefined;
    lastStageSize.current = "";
    setPathGeometry(undefined);
    setHoveredNode(undefined);
    setView("path");
  }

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

  // 详情页切换章节时记录旧高度，排版后从旧高度平滑过渡到新高度，避免卡片跳动。
  useLayoutEffect(() => {
    if (typeof window === "undefined" || view !== "detail") return;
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
  }, [active.id, view]);

  function startSelected() {
    ({ intro: onStart, interview: onInterview, message: onMessage, "group-chat": onGroupChat })[active.id]();
  }

  const routeEdges: readonly { id: TutorialEdgeId; d: string; fork?: boolean }[] = pathGeometry ? [
    { id: "12", d: pathGeometry.d12 },
    { id: "23", d: pathGeometry.d23, fork: true },
    { id: "24", d: pathGeometry.d24, fork: true },
  ] : [];

  function renderPathNode(chapter: Chapter, hub = false) {
    const dimmed = Boolean(activeConnection && !activeConnection.nodes.has(chapter.id));
    return (
      <button
        ref={(node) => { nodeRefs.current[chapter.id] = node; }}
        id={`tutorial-node-${chapter.id}`}
        type="button"
        data-node={chapter.id}
        data-paper={chapter.tone}
        className={`tutorial-map-node paper-card paper-tone paper-inset${hub ? " is-hub" : ""}${dimmed ? " is-dimmed" : ""}`}
        onMouseEnter={() => setHoveredNode(chapter.id)}
        onFocus={() => setHoveredNode(chapter.id)}
        onMouseLeave={() => setHoveredNode(undefined)}
        onBlur={() => setHoveredNode(undefined)}
        onClick={(event?: MouseEvent<HTMLButtonElement>) => openChapterFromPath(chapter.id, event?.detail === 0)}
      >
        {hub && <span className="tutorial-node-tape" aria-hidden="true" />}
        <span className="tutorial-chapter-tab-meta">
          <span className="tutorial-chapter-code">
            <span className="tutorial-chapter-dot" aria-hidden="true" />
            {chapter.code}
          </span>
          <span className="tutorial-chapter-situation">{chapter.situation}</span>
        </span>
        <strong className="tutorial-chapter-tab-title">{chapter.title}</strong>
      </button>
    );
  }

  return <ShareDialog
    className="tutorial-catalog paper-sheet-dialog paper-inset"
    title="新手教程"
    closeLabel="关闭新手教程"
    onClose={onClose}
    headerActions={view === "detail" ? (
      <button
        ref={backButtonRef}
        type="button"
        className="paper-action tutorial-catalog-back"
        aria-label="返回路径图"
        onClick={(event?: MouseEvent<HTMLButtonElement>) => returnToPath(event?.detail === 0)}
      >
        <span className="tutorial-back-arrow" aria-hidden="true">
          <Icon name="arrow" size={14} />
        </span>
        <span>返回</span>
      </button>
    ) : undefined}
  >
    <div className="tutorial-catalog-body" ref={bodyRef}>
      {view === "path" ? (
        <div className="tutorial-catalog-map">
          <div className="tutorial-map-stage" ref={stageRef}>
            <svg className="tutorial-map-contours" viewBox="0 0 700 320" fill="none" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              <path d="M-20 74C98 38 190 92 310 56S530 18 720 68" stroke="currentColor" strokeWidth="1" />
              <path d="M-10 258C124 220 228 274 358 238S556 196 716 244" stroke="currentColor" strokeWidth="1" />
              <path d="M220 12C298 110 388 184 482 308" stroke="currentColor" strokeOpacity=".55" strokeWidth="1" strokeDasharray="3 6" />
            </svg>

            <svg
              ref={linksRef}
              className="tutorial-map-links"
              viewBox={pathGeometry ? `0 0 ${pathGeometry.width} ${pathGeometry.height}` : "0 0 1 1"}
              aria-hidden="true"
            >
              {routeEdges.map(({ id, d, fork }) => (
                <path
                  key={`line-${id}`}
                  data-edge={id}
                  d={d}
                  className={`tutorial-route-line${fork ? " is-fork" : ""}${activeConnection && !activeConnection.edges.has(id) ? " is-dimmed" : ""}`}
                />
              ))}
              {routeEdges.map(({ id, d }) => (
                <path
                  key={`ink-${id}`}
                  data-edge={id}
                  d={d}
                  className={`tutorial-route-ink${activeConnection?.edges.has(id) ? " is-active" : ""}`}
                />
              ))}
              {pathGeometry?.arrows.map((arrow) => {
                const hit = Boolean(activeConnection?.edges.has(arrow.edge));
                const dimmed = Boolean(activeConnection && !hit);
                return (
                  <path
                    key={`arrow-${arrow.edge}`}
                    data-edge={arrow.edge}
                    d={arrow.d}
                    className={`tutorial-route-arrow${arrow.fork ? " is-fork" : ""}${hit ? " is-active" : ""}${dimmed ? " is-dimmed" : ""}`}
                  />
                );
              })}
              {pathGeometry?.dots.map((dot, index) => (
                <circle
                  key={`dot-${dot.edge}-${index}`}
                  data-edge={dot.edge}
                  cx={dot.cx}
                  cy={dot.cy}
                  r={3.5}
                  className={`tutorial-route-dot${dot.fork ? " is-fork" : ""}${activeConnection?.edges.has(dot.edge) ? " is-active" : ""}`}
                />
              ))}
            </svg>

            <div className="tutorial-map-grid">
              <div>{renderPathNode(chapterById.interview)}</div>
              <div>{renderPathNode(chapterById.intro, true)}</div>
              <div className="tutorial-map-fork">
                {renderPathNode(chapterById.message)}
                {renderPathNode(chapterById["group-chat"])}
              </div>
            </div>
          </div>

          <div className="tutorial-map-footer" ref={mapFooterRef}>
            <p className="tutorial-catalog-footnote">点击任意一站查看介绍与步骤</p>
            <p className="tutorial-catalog-footnote">离线演示，不改动账号记录</p>
          </div>
        </div>
      ) : (
        <div className="tutorial-catalog-split">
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

            <svg ref={railTrailRef} className="tutorial-rail-trail" viewBox="0 0 200 22" fill="none" aria-hidden="true">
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
      )}
    </div>
  </ShareDialog>;
}
