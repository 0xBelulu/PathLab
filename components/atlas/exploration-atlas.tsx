import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from "react";
import { newExplorationTitle } from "@/lib/experiences";
import type { ConversationPreview, ConversationSummary } from "@/lib/probe-events";
import { useAtlasCanvas } from "@/hooks/use-atlas-canvas";
import { CanvasZoom } from "@/components/ui/canvas-zoom";
import { AtlasPlaceDetail } from "@/components/atlas/atlas-place-detail";
import { AtlasPreview, atlasPreviewConfirmId, placePosition, positions, useAtlasPreview } from "@/components/atlas/atlas-preview";
import { Icon } from "@/components/ui/icons";
import { KanshanGreeting } from "@/components/ui/kanshan";
import { TutorialNote } from "@/components/ui/tutorial-note";

const topics = [
  "人一定要找到自己热爱的事情吗？",
  "为什么我们总觉得错过了另一种人生？",
  "如果不再追求更成功，怎样才算过得好？",
  "人为什么怀念那些从未经历过的生活？",
  "普通的生活，需要一个宏大的目标吗？",
];

type Place = ConversationSummary & { atlas: NonNullable<ConversationSummary["atlas"]> };

const surveyRoute = "M-30 398C88 372 150 306 268 310S406 352 470 274S596 148 706 186S782 214 830 196";
const surveyPins = [[268, 310], [470, 274], [706, 186]] as const;

function AtlasSurveying() {
  return <div className="atlas-survey" role="status">
    <svg className="atlas-survey-map" viewBox="0 0 800 480" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path className="atlas-survey-route is-base" vectorEffect="non-scaling-stroke" d={surveyRoute} />
      <path className="atlas-survey-route is-drawing" pathLength={1} vectorEffect="non-scaling-stroke" d={surveyRoute} />
      {surveyPins.map(([x, y], index) => <g key={x} className="atlas-survey-pin"
        style={{ "--pin-delay": `${index * .7}s` } as CSSProperties}>
        <circle className="atlas-survey-ping" cx={x} cy={y} r="8" />
        <circle className="atlas-survey-dot" cx={x} cy={y} r="3" />
      </g>)}
    </svg>
    <div className="atlas-survey-legend">
      <span className="atlas-survey-kicker" aria-hidden="true">SURVEYING · 测绘中</span>
      <p>正在读取探索地图…</p>
      <span className="atlas-survey-bar" aria-hidden="true"><i /></span>
    </div>
    <span className="atlas-survey-compass" aria-hidden="true"><Icon name="compass" size={42} /></span>
  </div>;
}

export function ExplorationAtlas({
  items, accountId, headingRef, manageRef, managing, loading, opening, error, offline,
  onManage, onLoadDetail, onOpen, onShare, onRename, onDelete, onTopic, tutorial,
}: {
  items: ConversationSummary[];
  accountId: string;
  headingRef: Ref<HTMLHeadingElement>;
  manageRef: Ref<HTMLButtonElement>;
  managing: boolean;
  loading: boolean;
  opening: boolean;
  error: string;
  offline: boolean;
  onManage: () => void;
  onLoadDetail: (id: string) => Promise<ConversationPreview>;
  onOpen: (id: string) => void;
  onShare: (id: string) => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onTopic: (question: string) => void;
  tutorial?: { id: string; done?: boolean; onInspect: () => void; onComplete: () => void; onClose: () => void; onRefresh: () => void };
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const [selectedTopic, setSelectedTopic] = useState<string>();
  const [topicOrder, setTopicOrder] = useState(topics);
  const [renaming, setRenaming] = useState<{ id: string; draft: string }>();
  const [renameWorking, setRenameWorking] = useState(false);
  const [renameError, setRenameError] = useState("");
  // 等首帧真正绘制后再启动淡入，避免挂载耗时把动画时间吃掉，导致反复切换时偶尔看不到动画。
  const [reveal, setReveal] = useState<"pending" | "playing">("pending");
  const selectedTrigger = useRef<HTMLButtonElement>(null);
  const topicTrigger = useRef<HTMLButtonElement>(null);
  const previewLabels = useRef(new Map<number, HTMLButtonElement>());
  const renameField = useRef<HTMLTextAreaElement>(null);
  const placeLabels = useRef(new Map<string, HTMLButtonElement>());
  const { offsetStyle, reveal: revealOnCanvas, resetView, viewportProps, forgetPlace, fitPlaces, scale, zoom } = useAtlasCanvas(accountId);
  const places = items.filter((item): item is Place => item.atlas !== undefined)
    .sort((a, b) => a.atlas.slot - b.atlas.slot);
  // 地点按探索先后逐个落位，切到地图时按这个顺序入场。
  const placeOrder = new Map(places.map((place, index) => [place.id, index]));
  const exploredQuestions = new Set(places.map(({ atlas }) => atlas.question));
  const remainingTopics = topicOrder.filter((question) => !exploredQuestions.has(question));
  const nextTopics = remainingTopics.slice(0, 2);
  const lastSlot = places.at(-1)?.atlas.slot ?? -1;
  const pendingTopic = selectedTopic && remainingTopics.includes(selectedTopic) ? selectedTopic : undefined;
  const previewSlot = lastSlot + 1;
  // 临时地点在出现、换题和收起时都留在地图上，直到动画播完才撤走。
  const previews = useAtlasPreview(pendingTopic, previewSlot);
  const activePreview = previews.find((item) => item.phase === "enter");
  const activeKey = activePreview?.key;
  const previewRegion = previews.reduce((max, item) => Math.max(max, Math.floor(item.slot / positions.length)), -1);
  const lastRegion = Math.max(0, Math.floor(lastSlot / positions.length), previewRegion);
  const regions: Place[][] = Array.from({ length: lastRegion + 1 }, () => []);
  for (const place of places) regions[Math.floor(place.atlas.slot / positions.length)].push(place);
  const hasPlaces = places.length > 0;
  const surveying = loading && !hasPlaces;
  const tutorialPlace = tutorial && places.find(({ id }) => id === tutorial.id);
  const tutorialPlaceOpen = Boolean(tutorialPlace && selectedId === tutorialPlace.id);
  const tutorialPlacePos = tutorialPlace ? positions[tutorialPlace.atlas.slot % positions.length] : undefined;
  const avoidLowerLeft = Boolean(tutorialPlacePos && tutorialPlacePos.x < 45 && tutorialPlacePos.y >= 65);
  const inspectTutorial = useEffectEvent(() => tutorial?.onInspect());

  useEffect(() => {
    if (tutorial && !tutorial.done && tutorialPlaceOpen) inspectTutorial();
  }, [Boolean(tutorial), tutorial?.done, tutorialPlaceOpen]);

  function locateTutorialPlace() {
    if (!tutorialPlace) return;
    const label = placeLabels.current.get(tutorialPlace.id);
    if (!label) return;
    label.focus({ preventScroll: true });
    revealOnCanvas(label);
    // Scroll the page to the viewport without shifting the map's own camera.
    viewportProps.ref.current?.scrollIntoView({ block: "nearest" });
  }

  useLayoutEffect(() => {
    if (activeKey === undefined) return;
    const label = previewLabels.current.get(activeKey);
    if (!label) return;
    const detail = label.parentElement?.querySelector<HTMLElement>(".atlas-place-detail");
    revealOnCanvas(label, detail ?? undefined);
    label.focus({ preventScroll: true });
    label.scrollIntoView({ block: "nearest" });
  }, [activeKey, revealOnCanvas]);

  useLayoutEffect(() => {
    if (!selectedId) return;
    const label = placeLabels.current.get(selectedId);
    const detail = label?.parentElement?.querySelector<HTMLElement>(".atlas-place-detail");
    if (!label || !detail) return;
    revealOnCanvas(label, detail);
    let height = detail.offsetHeight;
    const observer = new ResizeObserver(() => {
      const nextHeight = detail.offsetHeight;
      if (nextHeight === height) return;
      height = nextHeight;
      const viewport = viewportProps.ref.current?.getBoundingClientRect();
      const bounds = label.getBoundingClientRect();
      if (viewport && bounds.right > viewport.left && bounds.left < viewport.right &&
        bounds.bottom > viewport.top && bounds.top < viewport.bottom) revealOnCanvas(label, detail);
    });
    observer.observe(detail);
    return () => observer.disconnect();
  }, [selectedId, renaming?.id, revealOnCanvas, viewportProps.ref]);

  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setReveal("playing"));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);

  // 重命名时点其他地方即取消，只有卡片上的输入框和详情里的「完成」按钮除外。
  useEffect(() => {
    if (!renaming || renameWorking) return;
    function cancelOnOutside(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest(".atlas-place-rename, .atlas-detail-rename-done")) return;
      setRenaming(undefined);
      setRenameError("");
    }
    document.addEventListener("click", cancelOnOutside);
    return () => document.removeEventListener("click", cancelOnOutside);
  }, [renaming?.id, renameWorking]);

  // 输入框随标题换行增高，重命名时整段名字都可见，而不是省略尾部。
  useEffect(() => {
    const node = renameField.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight}px`;
  }, [renaming]);

  function cancelTopic() {
    setSelectedTopic(undefined);
    topicTrigger.current?.focus();
  }

  function focusPlaceLabel(id: string) {
    window.requestAnimationFrame(() => placeLabels.current.get(id)?.focus());
  }

  function startRename(item: ConversationSummary) {
    setSelectedId(item.id);
    setRenameError("");
    setRenameWorking(false);
    setRenaming({ id: item.id, draft: item.title });
  }

  function cancelRename() {
    const id = renaming?.id;
    setRenaming(undefined);
    setRenameError("");
    if (id) focusPlaceLabel(id);
  }

  async function commitRename() {
    if (!renaming || renameWorking) return;
    const { id } = renaming;
    const title = renaming.draft.trim();
    if (!title) return;
    setRenameWorking(true);
    setRenameError("");
    try {
      await onRename(id, title);
      setRenaming(undefined);
      focusPlaceLabel(id);
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : "操作失败，请稍后重试。");
    } finally {
      setRenameWorking(false);
    }
  }

  return <main className="exploration-atlas" id="exploration-atlas" aria-labelledby="atlas-title" inert={managing}
    data-reveal={reveal}
    onClick={(event) => {
      if (opening || (!selectedId && !pendingTopic)) return;
      if (!(event.target instanceof Element) || event.target.closest(".atlas-place, button, a")) return;
      setSelectedId(undefined);
      setSelectedTopic(undefined);
    }}
    onKeyDown={(event) => {
      if (event.key !== "Escape" || opening) return;
      if (pendingTopic) {
        event.stopPropagation();
        cancelTopic();
      } else if (selectedTrigger.current) {
        event.stopPropagation();
        setSelectedId(undefined);
        selectedTrigger.current.focus();
      } else if (renaming) {
        event.stopPropagation();
        cancelRename();
      }
    }}>
    <div className="atlas-content">
      <header className="atlas-heading">
        <h1 id="atlas-title" ref={headingRef} tabIndex={-1}>我的探索地图</h1>
        <button className="toolbar-button atlas-manage" type="button" ref={manageRef}
          aria-haspopup="dialog" aria-expanded={managing} aria-controls={managing ? "research-history" : undefined}
          disabled={opening} onClick={() => { setSelectedTopic(undefined); onManage(); }}>
          <Icon name="history" />管理记录
        </button>
      </header>
      {error && <p className="atlas-notice error" role="alert">{error}</p>}
      {opening && <p className="atlas-notice" role="status"><span className="ink-loader" aria-hidden="true" />正在打开画布…</p>}
      {offline && !loading && items.some(({ atlas }) => !atlas) &&
        <p className="atlas-notice" role="status">部分记录将在联网同步后显示在地图上。已缓存的画布可从「管理记录」打开。</p>}
      <div className="atlas-layout">
        <section className="atlas-topics" aria-labelledby="atlas-topics-title">
          <h2 id="atlas-topics-title">下一站</h2>
          {nextTopics.length > 0 ? <>
            <p>从一个感兴趣的问题出发。</p>
            <ul className="atlas-topic-list" id="atlas-topic-list" aria-live="polite">
              {nextTopics.map((question) => <li key={question}>
                <button type="button" disabled={opening} aria-expanded={question === pendingTopic}
                  aria-controls={question === pendingTopic && activePreview ? atlasPreviewConfirmId(activePreview.key) : undefined}
                  onClick={(event) => {
                    topicTrigger.current = event.currentTarget;
                    setSelectedId(undefined);
                    setSelectedTopic(question === pendingTopic ? undefined : question);
                  }}>
                  <span>{question}</span><Icon name="arrow" size={15} className="arrow-nudge" />
                </button>
              </li>)}
            </ul>
            {remainingTopics.length > nextTopics.length && <button type="button" className="atlas-topic-shuffle"
              aria-controls="atlas-topic-list" disabled={opening}
              onClick={() => {
                setSelectedTopic(undefined);
                setTopicOrder([...topicOrder.filter((question) => !nextTopics.includes(question)), ...nextTopics]);
              }}>
              换一换
            </button>}
          </> : <p>这组精选问题都探索过了。</p>}
          <KanshanGreeting pose="atlas" active={reveal === "playing"} />
        </section>
        <section className="atlas-map" aria-label="已走过的地方" aria-busy={opening || loading}>
          <div className="atlas-canvas-tools">
            <p id="atlas-canvas-help">拖动空白处平移，滚轮或双指捏合缩放。<span className="visually-hidden">
              聚焦画布后可用方向键平移，用加号和减号缩放。聚焦卡片后可按住 Shift 再用方向键移动卡片。
            </span></p>
            <div className="atlas-view-actions">
              <CanvasZoom label="探索地图" scale={scale} zoom={zoom} fit={fitPlaces} canFit={hasPlaces} />
              <button className="toolbar-button atlas-reset-view" type="button" onClick={resetView}><Icon name="compass" />回到起点</button>
            </div>
          </div>
          <div className="atlas-viewport" role="group" tabIndex={0} aria-label="探索画布" aria-describedby="atlas-canvas-help"
            {...viewportProps} onFocus={(event) => {
              if (!(event.target instanceof HTMLElement) || !event.target.matches(":focus-visible")) return;
              const card = event.target.closest<HTMLElement>(".atlas-place");
              if (!card) return;
              const label = card.querySelector<HTMLElement>(".atlas-place-label, .atlas-place-rename");
              if (label) revealOnCanvas(label, card.querySelector<HTMLElement>(".atlas-place-detail") ?? undefined);
            }}>
            <div className="atlas-pan-surface" aria-hidden="true"><div className="atlas-terrain-detail" /></div>
            <div className="atlas-world canvas-viewport-world">
              {regions.map((region, index) => {
                const regionPreviews = previews.filter((item) => Math.floor(item.slot / positions.length) === index);
                const regionLastSlot = regionPreviews.at(-1)?.slot ?? region.at(-1)?.atlas.slot ?? 0;
                const { narrowY } = positions[regionLastSlot % positions.length];
                const narrowHeight = index === lastRegion ? narrowY + 82 : 662;
                return <div className="atlas-region" key={index}
                  style={{ "--atlas-narrow-height": `${narrowHeight}px` } as CSSProperties}>
                  {index === 0 && !surveying && <span className="atlas-compass" aria-hidden="true"><Icon name="compass" size={46} /></span>}
                  {index === 0 && surveying && <AtlasSurveying />}
                  {!hasPlaces && previews.length === 0 && !loading && <p className="atlas-empty">选一个问题，留下你的第一个地点。</p>}
                  {region.map((item) => {
                    const { id, title, atlas: { slot, question }, status } = item;
                    const label = title && title !== newExplorationTitle ? title : question;
                    const expanded = id === selectedId;
                    const editing = renaming?.id === id;
                    const canvasId = `place:${id}`;
                    const panelId = `atlas-place-detail-${slot}`;
                    const { style: placement, ...position } = placePosition(slot);
                    return <div key={id} className="atlas-place" {...position} data-tone={slot % 5} data-canvas-item={canvasId}
                      data-tutorial-place={tutorial && !tutorial.done && id === tutorial.id && !expanded || undefined}
                      style={{ ...placement, ...offsetStyle(canvasId),
                        "--atlas-place-delay": `${Math.min(placeOrder.get(id) ?? 0, 8) * 90}ms` } as CSSProperties}
                      data-expanded={expanded || editing || undefined} data-renaming={editing || undefined}>
                      {renaming && renaming.id === id ? <form className="atlas-place-rename"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void commitRename();
                        }}>
                        <span className="atlas-marker" aria-hidden="true" />
                        <textarea ref={renameField} rows={1} aria-label="探索名称" value={renaming.draft} maxLength={100}
                          disabled={renameWorking} autoFocus
                          onChange={(event) => setRenaming({ id, draft: event.target.value })}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              event.stopPropagation();
                              cancelRename();
                            } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                              event.preventDefault();
                              void commitRename();
                            }
                          }} />
                        {renameError && <p role="alert">{renameError}</p>}
                      </form> : <button type="button" className="atlas-place-label"
                        ref={(node) => {
                          if (node) placeLabels.current.set(id, node);
                          else placeLabels.current.delete(id);
                          if (expanded) selectedTrigger.current = node;
                        }}
                        disabled={opening} title={label} aria-expanded={expanded} aria-controls={expanded ? panelId : undefined}
                        onClick={() => {
                          setSelectedTopic(undefined);
                          setSelectedId(expanded ? undefined : id);
                        }}>
                        <span className="atlas-marker" aria-hidden="true"><i className="atlas-marker-ping" /></span>
                        <span className="atlas-place-text">{label}</span>
                        {status === "running" && <span className="atlas-place-status">探索中</span>}
                      </button>}
                      {(expanded || editing) && <AtlasPlaceDetail panelId={panelId} item={item} question={question} accountId={accountId}
                        offline={offline} opening={opening} onLoad={onLoadDetail} onOpen={onOpen} onShare={onShare}
                        renaming={renaming?.id === id} renameBusy={renameWorking} renameReady={Boolean(renaming?.draft.trim())}
                        onStartRename={() => startRename(item)} onFinishRename={() => void commitRename()}
                        onDelete={async (id) => {
                          await onDelete(id);
                          forgetPlace(canvasId);
                          setSelectedId((current) => current === id ? undefined : current);
                        }} />}
                    </div>;
                  })}
                  {regionPreviews.map((item) => <AtlasPreview key={item.key} item={item} offline={offline} opening={opening}
                    canvasId={`preview:${item.topic}`} offsetStyle={offsetStyle(`preview:${item.topic}`)}
                    onStart={() => onTopic(item.topic)} onCancel={cancelTopic}
                    labelRef={(node) => {
                      if (node) previewLabels.current.set(item.key, node);
                      else previewLabels.current.delete(item.key);
                    }} />)}
                </div>;
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
    {tutorial && !managing && (tutorial.done
      ? <TutorialNote placement="map" tone="done" title="新手引导已完成" collapsible={false} avoidLeft={avoidLowerLeft} onClose={tutorial.onClose}
        actions={<button className="tutorial-action" type="button" onClick={tutorial.onClose}>开始自由探索</button>}>
        <p>这就是探索在地图上的档案卡。点「打开画布」随时回去继续，或拖动便签自由整理。</p>
      </TutorialNote>
      : <TutorialNote placement="map" step={3} avoidLeft={avoidLowerLeft}
        title={tutorialPlace ? "你的探索已经落在地图上" : loading ? "正在地图上标记位置" : "探索便签同步中"}
        onClose={tutorial.onClose}
        actions={<>
          {tutorialPlace
            ? <button className="tutorial-action secondary-tone" type="button" disabled={opening} onClick={locateTutorialPlace}>定位便签</button>
            : !loading && <button className="tutorial-action secondary-tone" type="button" onClick={tutorial.onRefresh}>重新同步</button>}
          <button className="tutorial-action" type="button" onClick={tutorial.onComplete}>完成引导</button>
        </>}>
        <p>{tutorialPlace
          ? "每次探索都会变成地图上的便签。点开高亮的便签看一眼预览，或逛逛右侧的「下一站」。"
          : loading
            ? "正在把刚才的探索放进地图里，请稍等…"
            : "刚才的探索还没同步到地图上，可以稍等或手动刷新一次。"}</p>
      </TutorialNote>)}
  </main>;
}
