import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from "react";
import { atlasPlacePosition, type AtlasFolder } from "@/lib/atlas";
import { newExplorationTitle } from "@/lib/experiences";
import type { ConversationPreview, ConversationSummary } from "@/lib/probe-events";
import { useAtlasCanvas, type AtlasMergeTarget } from "@/hooks/use-atlas-canvas";
import { useAtlasLayout } from "@/hooks/use-atlas-layout";
import { CanvasZoom } from "@/components/ui/canvas-zoom";
import { AtlasFolderDetail } from "@/components/atlas/atlas-folder-detail";
import { AtlasPlaceDetail } from "@/components/atlas/atlas-place-detail";
import { AtlasPreview, atlasPreviewConfirmId, positions, useAtlasPreview } from "@/components/atlas/atlas-preview";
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

type Selection =
  | { kind: "place"; id: string }
  | { kind: "folder"; id: string; itemId?: string };

type Renaming =
  | { kind: "place"; id: string; draft: string }
  | { kind: "folder"; id: string; draft: string }
  | { kind: "folderChild"; folderId: string; id: string; draft: string };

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
  const [selected, setSelected] = useState<Selection>();
  const [selectedTopic, setSelectedTopic] = useState<string>();
  const [topicOrder, setTopicOrder] = useState(topics);
  const [renaming, setRenaming] = useState<Renaming>();
  const [renameWorking, setRenameWorking] = useState(false);
  const [renameError, setRenameError] = useState("");
  // 等首帧真正绘制后再启动淡入，避免挂载耗时把动画时间吃掉，导致反复切换时偶尔看不到动画。
  const [reveal, setReveal] = useState<"pending" | "playing">("pending");
  const selectedTrigger = useRef<HTMLButtonElement>(null);
  const topicTrigger = useRef<HTMLButtonElement>(null);
  const previewLabels = useRef(new Map<number, HTMLButtonElement>());
  const renameField = useRef<HTMLTextAreaElement>(null);
  const placeLabels = useRef(new Map<string, HTMLButtonElement>());

  const places = useMemo(() => items
    .filter((item): item is Place => item.atlas !== undefined)
    .sort((a, b) => a.atlas.slot - b.atlas.slot), [items]);
  const layout = useAtlasLayout(accountId, !offline, places);

  const wasLoading = useRef(loading);
  useEffect(() => {
    const finishedLoading = wasLoading.current && !loading;
    wasLoading.current = loading;
    if (finishedLoading && !offline) void layout.refresh();
  }, [loading, offline, layout.refresh]);

  const placePositionsMap = useMemo(() => new Map(
    layout.standalone.map(({ item, anchorSlot, offset }) => [item.id, { anchorSlot, offset }]),
  ), [layout.standalone]);
  const foldersMap = useMemo(() => new Map<string, AtlasFolder>(
    layout.folders.map(({ folder }) => [folder.id, folder]),
  ), [layout.folders]);
  const folderEntryById = useMemo(() => new Map(
    layout.folders.map((entry) => [entry.folder.id, entry]),
  ), [layout.folders]);

  function handleMerge(draggedConversationId: string, target: AtlasMergeTarget) {
    setSelectedTopic(undefined);
    setRenaming(undefined);
    setRenameError("");
    const folderId = layout.mergeIntoTarget(draggedConversationId, target);
    setSelected((current) => {
      if (!current) return undefined;
      if (current.kind === "place" && (current.id === draggedConversationId || (target.kind === "place" && current.id === target.id))) {
        return folderId ? { kind: "folder", id: folderId } : undefined;
      }
      if (current.kind === "folder" && target.kind === "folder" && current.id === target.id) return current;
      return undefined;
    });
  }

  function handleExtractToMap(folderId: string, conversationId: string, anchorSlot: number, offset: { x: number; y: number }) {
    setRenaming(undefined);
    setRenameError("");
    layout.extractToMap(folderId, conversationId, { anchorSlot, offset });
  }

  function handleExtractToMerge(folderId: string, conversationId: string, target: AtlasMergeTarget) {
    setRenaming(undefined);
    setRenameError("");
    void folderId;
    layout.mergeIntoTarget(conversationId, target);
  }

  const { offsetStyle, dragGhostRef, reveal: revealOnCanvas, resetView, viewportProps, fitPlaces, scale, zoom } = useAtlasCanvas({
    accountId,
    places: placePositionsMap,
    folders: foldersMap,
    onMovePlace: layout.movePlace,
    onMoveFolder: layout.moveFolder,
    onMerge: handleMerge,
    onExtractToMap: handleExtractToMap,
    onExtractToMerge: handleExtractToMerge,
  });

  const activePlaceId = selected?.kind === "place" && placePositionsMap.has(selected.id) ? selected.id : undefined;
  const activeFolderEntry = selected?.kind === "folder" ? folderEntryById.get(selected.id) : undefined;
  const activeFolderItemId = activeFolderEntry && selected?.kind === "folder" && selected.itemId &&
    activeFolderEntry.items.some(({ id }) => id === selected.itemId) ? selected.itemId : undefined;
  const activeCanvasKey = activePlaceId ? `place:${activePlaceId}`
    : activeFolderEntry ? `folder:${activeFolderEntry.folder.id}`
      : undefined;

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

  const maxAnchorSlot = Math.max(
    ...layout.standalone.map(({ anchorSlot }) => anchorSlot),
    ...layout.folders.map(({ folder }) => folder.anchorSlot),
    ...previews.map(({ slot }) => slot),
    -1,
  );
  const lastRegion = Math.max(0, Math.floor(maxAnchorSlot / positions.length));
  const regions = Array.from({ length: lastRegion + 1 }, (_, index) => ({
    standalone: layout.standalone.filter(({ anchorSlot }) => Math.floor(anchorSlot / positions.length) === index),
    folders: layout.folders.filter(({ folder }) => Math.floor(folder.anchorSlot / positions.length) === index),
    previews: previews.filter((item) => Math.floor(item.slot / positions.length) === index),
  }));

  const hasPlaces = places.length > 0;
  const surveying = loading && !hasPlaces;
  const tutorialPlace = tutorial && places.find(({ id }) => id === tutorial.id);
  const tutorialFolder = tutorialPlace && layout.inFolder.get(tutorialPlace.id);
  const tutorialTargetKey = tutorialFolder ? `folder:${tutorialFolder.id}` : tutorialPlace ? `place:${tutorialPlace.id}` : undefined;
  const tutorialPlaceOpen = Boolean(tutorialPlace && (activePlaceId === tutorialPlace.id || activeFolderItemId === tutorialPlace.id));
  const tutorialPlacePos = tutorialFolder
    ? positions[tutorialFolder.anchorSlot % positions.length]
    : tutorialPlace ? positions[tutorialPlace.atlas.slot % positions.length] : undefined;
  const avoidLowerLeft = Boolean(tutorialPlacePos && tutorialPlacePos.x < 45 && tutorialPlacePos.y >= 65);
  const inspectTutorial = useEffectEvent(() => tutorial?.onInspect());

  useEffect(() => {
    if (tutorial && !tutorial.done && tutorialPlaceOpen) inspectTutorial();
  }, [Boolean(tutorial), tutorial?.done, tutorialPlaceOpen]);

  function locateTutorialPlace() {
    if (!tutorialTargetKey) return;
    const label = placeLabels.current.get(tutorialTargetKey);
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
    if (!activeCanvasKey) return;
    const label = placeLabels.current.get(activeCanvasKey);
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
  }, [activeCanvasKey, activeFolderItemId, renaming?.id, revealOnCanvas, viewportProps.ref]);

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
      if (event.target.closest(".atlas-place-rename, .atlas-detail-rename-done, .atlas-detail-inline-rename")) return;
      setRenaming(undefined);
      setRenameError("");
    }
    document.addEventListener("click", cancelOnOutside);
    return () => document.removeEventListener("click", cancelOnOutside);
  }, [renaming?.kind, renaming?.id, renameWorking]);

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

  function focusCanvasLabel(key: string) {
    window.requestAnimationFrame(() => placeLabels.current.get(key)?.focus());
  }

  function startRenamePlace(item: ConversationSummary) {
    setSelected({ kind: "place", id: item.id });
    setRenameError("");
    setRenameWorking(false);
    setRenaming({ kind: "place", id: item.id, draft: item.title });
  }

  function startRenameFolder(folder: AtlasFolder) {
    setSelected({ kind: "folder", id: folder.id });
    setRenameError("");
    setRenameWorking(false);
    setRenaming({ kind: "folder", id: folder.id, draft: folder.title });
  }

  function startRenameFolderChild(folderId: string, item: ConversationSummary) {
    setRenameError("");
    setRenameWorking(false);
    setRenaming({ kind: "folderChild", folderId, id: item.id, draft: item.title });
  }

  function cancelRename() {
    if (!renaming) return;
    const key = renaming.kind === "place" ? `place:${renaming.id}`
      : renaming.kind === "folder" ? `folder:${renaming.id}`
        : undefined;
    setRenaming(undefined);
    setRenameError("");
    if (key) focusCanvasLabel(key);
  }

  async function commitRename() {
    if (!renaming || renameWorking) return;
    const title = renaming.draft.trim();
    if (!title) return;
    if (renaming.kind === "folder") {
      const folderId = renaming.id;
      layout.renameFolder(folderId, title);
      setRenaming(undefined);
      setRenameError("");
      focusCanvasLabel(`folder:${folderId}`);
      return;
    }
    const { id, kind } = renaming;
    setRenameWorking(true);
    setRenameError("");
    try {
      await onRename(id, title);
      setRenaming(undefined);
      if (kind === "place") focusCanvasLabel(`place:${id}`);
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : "操作失败，请稍后重试。");
    } finally {
      setRenameWorking(false);
    }
  }

  function ejectItemFromFolder(folder: AtlasFolder, conversationId: string) {
    const position = atlasPlacePosition(folder.anchorSlot);
    const side = position["data-side"];
    layout.extractToMap(folder.id, conversationId, {
      anchorSlot: folder.anchorSlot,
      offset: {
        x: folder.offset.x + (side === "left" ? -18 : 18),
        y: folder.offset.y + 44,
      },
    });
  }

  async function deleteConversationFromAtlas(id: string) {
    await onDelete(id);
    if (!offline) void layout.refresh();
    setSelected((current) => {
      if (!current) return undefined;
      if (current.kind === "place" && current.id === id) return undefined;
      if (current.kind === "folder" && current.itemId === id) return { kind: "folder", id: current.id };
      return current;
    });
  }

  return <main className="exploration-atlas" id="exploration-atlas" aria-labelledby="atlas-title" inert={managing}
    data-reveal={reveal}
    onClick={(event) => {
      if (opening || (!selected && !pendingTopic)) return;
      if (!(event.target instanceof Element) || event.target.closest(".atlas-place, button, a")) return;
      setSelected(undefined);
      setSelectedTopic(undefined);
    }}
    onKeyDown={(event) => {
      if (event.key !== "Escape" || opening) return;
      if (renaming) {
        event.stopPropagation();
        cancelRename();
      } else if (pendingTopic) {
        event.stopPropagation();
        cancelTopic();
      } else if (selected?.kind === "folder" && selected.itemId) {
        event.stopPropagation();
        setSelected({ kind: "folder", id: selected.id });
      } else if (selectedTrigger.current) {
        event.stopPropagation();
        setSelected(undefined);
        selectedTrigger.current.focus();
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
                    setSelected(undefined);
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
            <p id="atlas-canvas-help">拖动空白处平移，滚轮或双指捏合缩放，把便签拖到一起可叠成文件夹。<span className="visually-hidden">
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
                const regionLastSlot = Math.max(
                  ...region.standalone.map(({ anchorSlot }) => anchorSlot),
                  ...region.folders.map(({ folder }) => folder.anchorSlot),
                  ...region.previews.map(({ slot }) => slot),
                  0,
                );
                const { narrowY } = positions[regionLastSlot % positions.length];
                const narrowHeight = index === lastRegion ? narrowY + 82 : 662;
                return <div className="atlas-region" key={index}
                  style={{ "--atlas-narrow-height": `${narrowHeight}px` } as CSSProperties}>
                  {index === 0 && !surveying && <span className="atlas-compass" aria-hidden="true"><Icon name="compass" size={46} /></span>}
                  {index === 0 && surveying && <AtlasSurveying />}
                  {!hasPlaces && previews.length === 0 && !loading && <p className="atlas-empty">选一个问题，留下你的第一个地点。</p>}
                  {region.standalone.map(({ item, anchorSlot, offset }) => {
                    const { id, title, atlas: { slot, question }, status } = item;
                    const label = title && title !== newExplorationTitle ? title : question;
                    const expanded = id === activePlaceId;
                    const editing = renaming?.kind === "place" && renaming.id === id;
                    const canvasId = `place:${id}`;
                    const panelId = `atlas-place-detail-${slot}`;
                    const { style: placement, ...position } = atlasPlacePosition(anchorSlot);
                    return <div key={id} className="atlas-place" {...position} data-tone={slot % 5} data-canvas-item={canvasId}
                      data-tutorial-place={tutorial && !tutorial.done && tutorialTargetKey === canvasId && !expanded || undefined}
                      style={{ ...placement, ...offsetStyle(offset),
                        "--atlas-place-delay": `${Math.min(placeOrder.get(id) ?? 0, 8) * 90}ms` } as CSSProperties}
                      data-expanded={expanded || editing || undefined} data-renaming={editing || undefined}>
                      {editing ? <form className="atlas-place-rename"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void commitRename();
                        }}>
                        <span className="atlas-marker" aria-hidden="true" />
                        <textarea ref={renameField} rows={1} aria-label="探索名称" value={renaming.draft} maxLength={100}
                          disabled={renameWorking} autoFocus
                          onChange={(event) => setRenaming({ kind: "place", id, draft: event.target.value })}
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
                          if (node) placeLabels.current.set(canvasId, node);
                          else placeLabels.current.delete(canvasId);
                          if (expanded) selectedTrigger.current = node;
                        }}
                        disabled={opening} title={label} aria-expanded={expanded} aria-controls={expanded ? panelId : undefined}
                        onClick={() => {
                          setSelectedTopic(undefined);
                          setSelected(expanded ? undefined : { kind: "place", id });
                        }}>
                        <span className="atlas-marker" aria-hidden="true"><i className="atlas-marker-ping" /></span>
                        <span className="atlas-place-text">{label}</span>
                        {status === "running" && <span className="atlas-place-status">探索中</span>}
                      </button>}
                      <span className="atlas-merge-hint" aria-hidden="true">合并为新文件夹</span>
                      {(expanded || editing) && <AtlasPlaceDetail panelId={panelId} item={item} question={question} accountId={accountId}
                        offline={offline} opening={opening}
                        renaming={editing} renameBusy={renameWorking} renameReady={Boolean(renaming?.draft.trim())}
                        onLoad={onLoadDetail} onOpen={onOpen} onShare={onShare}
                        onStartRename={() => startRenamePlace(item)} onFinishRename={() => void commitRename()}
                        onDelete={deleteConversationFromAtlas} />}
                    </div>;
                  })}
                  {region.folders.map(({ folder, items: folderItems }) => {
                    const expanded = activeFolderEntry?.folder.id === folder.id;
                    const editingFolder = renaming?.kind === "folder" && renaming.id === folder.id;
                    const editingChildId = renaming?.kind === "folderChild" && renaming.folderId === folder.id ? renaming.id : undefined;
                    const canvasId = `folder:${folder.id}`;
                    const panelId = `atlas-folder-detail-${folder.id}`;
                    const { style: placement, ...position } = atlasPlacePosition(folder.anchorSlot);
                    const minOrder = folderItems.reduce((min, child) => Math.min(min, placeOrder.get(child.id) ?? 0), 8);
                    return <div key={folder.id} className="atlas-place" {...position} data-folder="" data-canvas-item={canvasId}
                      data-tutorial-place={tutorial && !tutorial.done && tutorialTargetKey === canvasId && !expanded || undefined}
                      style={{ ...placement, ...offsetStyle(folder.offset),
                        "--atlas-place-delay": `${Math.min(minOrder, 8) * 90}ms` } as CSSProperties}
                      data-expanded={expanded || editingFolder || undefined} data-renaming={editingFolder || undefined}>
                      <span className="atlas-folder-stack" aria-hidden="true">
                        {folderItems.slice(1, 3).map((child, layerIndex) => (
                          <span key={child.id} className="atlas-folder-sheet" data-tone={child.atlas.slot % 5} data-layer={layerIndex + 1} />
                        ))}
                      </span>
                      {editingFolder ? <form className="atlas-place-rename"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void commitRename();
                        }}>
                        <span className="atlas-marker" aria-hidden="true" />
                        <textarea ref={renameField} rows={1} aria-label="文件夹名称" value={renaming.draft} maxLength={100}
                          autoFocus
                          onChange={(event) => setRenaming({ kind: "folder", id: folder.id, draft: event.target.value })}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              event.stopPropagation();
                              cancelRename();
                            } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                              event.preventDefault();
                              void commitRename();
                            }
                          }} />
                      </form> : <button type="button" className="atlas-place-label"
                        ref={(node) => {
                          if (node) placeLabels.current.set(canvasId, node);
                          else placeLabels.current.delete(canvasId);
                          if (expanded) selectedTrigger.current = node;
                        }}
                        disabled={opening} title={folder.title} aria-expanded={expanded} aria-controls={expanded ? panelId : undefined}
                        onClick={() => {
                          setSelectedTopic(undefined);
                          setSelected(expanded ? undefined : { kind: "folder", id: folder.id });
                        }}>
                        <span className="atlas-marker" aria-hidden="true"><i className="atlas-marker-ping" /></span>
                        <span className="atlas-folder-meta">
                          <Icon name="folder" size={13} />
                          <span>{folderItems.length} 条</span>
                          <span className="atlas-folder-dots" aria-hidden="true">
                            {folderItems.slice(0, 5).map((child) => <i key={child.id} data-tone={child.atlas.slot % 5} />)}
                          </span>
                        </span>
                        <span className="atlas-place-text">{folder.title}</span>
                      </button>}
                      <span className="atlas-merge-hint" aria-hidden="true">放进「{folder.title}」</span>
                      {(expanded || editingFolder) && <AtlasFolderDetail
                        panelId={panelId}
                        folder={folder}
                        items={folderItems}
                        activeItemId={activeFolderItemId}
                        accountId={accountId}
                        offline={offline}
                        opening={opening}
                        renamingFolder={editingFolder}
                        renameFolderReady={Boolean(renaming?.draft.trim())}
                        renamingChildId={editingChildId}
                        childRename={renaming?.kind === "folderChild" ? {
                          draft: renaming.draft,
                          error: renameError,
                          onChange: (draft) => setRenaming({ kind: "folderChild", folderId: folder.id, id: renaming.id, draft }),
                          onCancel: cancelRename,
                        } : undefined}
                        renameBusy={renameWorking}
                        renameReady={Boolean(renaming?.draft.trim())}
                        onSelectItem={(itemId) => {
                          setRenaming(undefined);
                          setRenameError("");
                          setSelected({ kind: "folder", id: folder.id, itemId });
                        }}
                        onBackToFolder={() => {
                          setRenaming(undefined);
                          setRenameError("");
                          setSelected({ kind: "folder", id: folder.id });
                        }}
                        onEjectItem={(conversationId) => ejectItemFromFolder(folder, conversationId)}
                        onStartRenameFolder={() => startRenameFolder(folder)}
                        onFinishRenameFolder={() => void commitRename()}
                        onDissolveFolder={() => {
                          setRenaming(undefined);
                          setSelected(undefined);
                          layout.dissolveFolder(folder.id);
                        }}
                        onLoadDetail={onLoadDetail}
                        onOpen={onOpen}
                        onShare={onShare}
                        onStartRenameChild={(item) => startRenameFolderChild(folder.id, item)}
                        onFinishRenameChild={() => void commitRename()}
                        onDeleteChild={deleteConversationFromAtlas}
                      />}
                    </div>;
                  })}
                  {region.previews.map((item) => <AtlasPreview key={item.key} item={item} offline={offline} opening={opening}
                    canvasId={`preview:${item.topic}`} offsetStyle={offsetStyle(undefined, `preview:${item.topic}`)}
                    onStart={() => onTopic(item.topic)} onCancel={cancelTopic}
                    labelRef={(node) => {
                      if (node) previewLabels.current.set(item.key, node);
                      else previewLabels.current.delete(item.key);
                    }} />)}
                </div>;
              })}
              <div ref={dragGhostRef} className="atlas-place atlas-drag-ghost" hidden aria-hidden="true">
                <div className="atlas-place-label">
                  <span className="atlas-marker" />
                  <span className="atlas-place-text" />
                </div>
              </div>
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
