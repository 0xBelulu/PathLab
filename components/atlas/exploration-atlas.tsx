import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref, type RefObject } from "react";
import { atlasPlacePosition, atlasPositions, type AtlasChange, type AtlasFolder, type AtlasMergeTarget } from "@/lib/atlas";
import type { ConversationPreview, ConversationSummary } from "@/lib/probe-events";
import type { ModelCatalog, ModelSelection } from "@/lib/model-options";
import type { LocalAtlasLayout } from "@/lib/client/local-history";
import { useAtlasCanvas } from "@/hooks/use-atlas-canvas";
import { useAtlasLayout } from "@/hooks/use-atlas-layout";
import { CanvasZoom } from "@/components/ui/canvas-zoom";
import { AtlasDepartureActions, AtlasPreview, atlasPreviewConfirmId, useAtlasPreview } from "@/components/atlas/atlas-preview";
import { AtlasDragGhost, AtlasFolderCard, AtlasPlaceCard, type AtlasPlace } from "@/components/atlas/atlas-canvas-cards";
import { AtlasTopics, AtlasTutorialTopics, type AtlasInterviewGuide } from "@/components/atlas/atlas-topics";
import { AtlasInterviewTopics, type Interview } from "@/components/atlas/atlas-interview";
import { Icon } from "@/components/ui/icons";
import { SyncNotice } from "@/components/ui/sync-notice";
import { useCompactWorkbench } from "@/hooks/use-compact-workbench";

const atlasDate = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric" });

type AtlasGuide = {
  places?: readonly string[];
  folder?: { id: string; action?: "rename" | "extract"; itemId?: string };
  canMerge: (sourceId: string, target: AtlasMergeTarget) => boolean;
  allowChange: (change: AtlasChange) => boolean;
};

type Selection =
  | { kind: "place"; id: string }
  | { kind: "folder"; id: string; itemId?: string };

type Renaming =
  | { kind: "place"; id: string; draft: string }
  | { kind: "folder"; id: string; draft: string }
  | { kind: "folderChild"; folderId: string; id: string; draft: string };

export function ExplorationAtlas({
  items, accountId, headingRef, manageRef, managing, loading, loaded, opening, error, offline, historyReady, memoryLayout, suspended, guide, interview, interviewGuide,
  interviewLaunchFlash, onDismissInterviewLaunchFlash,
  onManage, onLoadDetail, onOpen, onShare, onRename, onDelete, onTopic,
}: {
  items: ConversationSummary[];
  accountId: string;
  headingRef: Ref<HTMLHeadingElement>;
  manageRef?: Ref<HTMLButtonElement>;
  managing: boolean;
  loading: boolean;
  loaded: boolean;
  opening: boolean;
  error: string;
  offline: boolean;
  historyReady?: boolean;
  onManage?: () => void;
  onLoadDetail: (id: string) => Promise<ConversationPreview>;
  onOpen: (id: string) => void;
  onShare?: (id: string) => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onTopic?: (question: string) => void;
  memoryLayout?: RefObject<LocalAtlasLayout>;
  suspended?: RefObject<boolean>;
  guide?: AtlasGuide;
  interview?: { interview: Interview; modelCatalog: ModelCatalog; defaultSelection?: ModelSelection };
  interviewGuide?: AtlasInterviewGuide;
  interviewLaunchFlash?: boolean;
  onDismissInterviewLaunchFlash?: () => void;
}) {
  const ephemeral = Boolean(memoryLayout);
  const compact = useCompactWorkbench() && !ephemeral;
  const [mapOpen, setMapOpen] = useState(false);
  const showOverview = compact && !mapOpen;
  const atlasRoot = useRef<HTMLElement>(null);
  const showMapButton = useRef<HTMLButtonElement>(null);
  const returnToOverview = useRef<HTMLButtonElement>(null);
  const overviewScroll = useRef<number | null>(null);
  const compactConfirmId = useId();
  const compactConfirm = useRef<HTMLElement>(null);
  const [selected, setSelected] = useState<Selection>();
  const [localTopic, setLocalTopic] = useState<string>();
  const selectedTopic = interviewGuide ? interviewGuide.previewTopic : localTopic;
  const setSelectedTopic = interviewGuide?.onPreviewChange ?? setLocalTopic;
  const [renaming, setRenaming] = useState<Renaming>();
  const [renameWorking, setRenameWorking] = useState(false);
  const [renameError, setRenameError] = useState("");
  // 等首帧真正绘制后再启动淡入，避免挂载耗时把动画时间吃掉，导致反复切换时偶尔看不到动画。
  const [reveal, setReveal] = useState<"pending" | "playing">("pending");
  const selectedTrigger = useRef<HTMLButtonElement>(null);
  const topicTrigger = useRef<HTMLButtonElement>(null);
  const previewLabels = useRef(new Map<number, HTMLButtonElement>());
  const placeLabels = useRef(new Map<string, HTMLButtonElement>());

  const places = useMemo(() => {
    const placed: (AtlasPlace & { temporaryAtlasSlot?: true })[] = items.filter((item): item is AtlasPlace => item.atlas !== undefined)
      .sort((a, b) => a.atlas.slot - b.atlas.slot);
    // 旧版的本机清单可能仍缺少落点，先显示便签，联网后采用服务端槽位。
    let nextSlot = (placed.at(-1)?.atlas.slot ?? -1) + 1;
    for (const item of [...items].reverse()) {
      if (!item.atlas) placed.push({ ...item, atlas: { slot: nextSlot++, question: "" }, temporaryAtlasSlot: true });
    }
    return placed;
  }, [items]);
  const layout = useAtlasLayout(accountId, !offline, places, { memory: memoryLayout, suspended, historyReady, allowMemoryChange: guide?.allowChange });
  const { refresh: refreshLayout } = layout;

  const wasLoading = useRef(loading);
  useEffect(() => {
    const finishedLoading = wasLoading.current && !loading;
    wasLoading.current = loading;
    if (finishedLoading && !offline) void refreshLayout();
  }, [loading, offline, refreshLayout]);

  // 同步时更新时间会变，按地图槽位和 ID 排列可避免卡片换序后重播入场。
  const orderedFolders = useMemo(() => [...layout.folders].sort(
    ({ folder: a }, { folder: b }) => a.anchorSlot - b.anchorSlot || a.id.localeCompare(b.id),
  ), [layout.folders]);
  const placePositionsMap = useMemo(() => new Map(
    layout.standalone.map(({ item, anchorSlot, offset }) => [item.id, { anchorSlot, offset }]),
  ), [layout.standalone]);
  const foldersMap = useMemo(() => new Map<string, AtlasFolder>(
    layout.folders.map(({ folder }) => [folder.id, folder]),
  ), [layout.folders]);
  const folderEntryById = useMemo(() => new Map(
    layout.folders.map((entry) => [entry.folder.id, entry]),
  ), [layout.folders]);
  // 入场按卡片在纸面上的先后错峰：文件夹只占一个节拍，条目多少不影响节奏。
  const entranceOrder = useMemo(() => new Map<string, number>(
    [
      ...layout.standalone.map(({ item, anchorSlot }) => ({ canvasId: `place:${item.id}`, anchorSlot })),
      ...orderedFolders.map(({ folder }) => ({ canvasId: `folder:${folder.id}`, anchorSlot: folder.anchorSlot })),
    ].sort((a, b) => a.anchorSlot - b.anchorSlot)
      .map(({ canvasId }, index) => [canvasId, index] as const),
  ), [layout.standalone, orderedFolders]);

  function handleMerge(draggedConversationId: string, target: AtlasMergeTarget) {
    const folderId = layout.mergeIntoTarget(draggedConversationId, target);
    if (!folderId) return false;
    setSelectedTopic(undefined);
    setRenaming(undefined);
    setRenameError("");
    setSelected((current) => {
      if (!current) return undefined;
      if (current.kind === "place" && (current.id === draggedConversationId || (target.kind === "place" && current.id === target.id))) {
        return { kind: "folder", id: folderId };
      }
      if (current.kind === "folder" && target.kind === "folder" && current.id === target.id) return current;
      return undefined;
    });
    return true;
  }

  function handleExtractToMap(folderId: string, conversationId: string, anchorSlot: number, offset: { x: number; y: number }) {
    if (!layout.extractToMap(folderId, conversationId, { anchorSlot, offset })) return;
    setRenaming(undefined);
    setRenameError("");
    if (guide?.folder?.action === "extract") setSelected(undefined);
  }

  function handleExtractToMerge(folderId: string, conversationId: string, target: AtlasMergeTarget) {
    setRenaming(undefined);
    setRenameError("");
    void folderId;
    layout.mergeIntoTarget(conversationId, target);
  }

  const latestPlace = places.at(-1);
  const latestFolder = latestPlace && layout.inFolder.get(latestPlace.id);
  const latestCanvasId = latestFolder ? `folder:${latestFolder.id}` : latestPlace && `place:${latestPlace.id}`;
  const { offsetStyle, dragGhostRef, reveal: revealOnCanvas, resetView, viewportProps, scale, zoom } = useAtlasCanvas({
    ephemeral, latestCanvasId,
    places: placePositionsMap,
    folders: foldersMap,
    canMerge: guide?.canMerge,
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

  const exploredQuestions = new Set(places.map(({ atlas }) => atlas.question));
  const pendingTopic = onTopic && selectedTopic && !exploredQuestions.has(selectedTopic) ? selectedTopic : undefined;
  const previewSlot = layout.previewSlot((latestPlace?.atlas.slot ?? -1) + 1);
  // 临时地点在出现、换题和收起时都留在地图上，直到动画播完才撤走。
  const previews = useAtlasPreview(compact ? undefined : pendingTopic, previewSlot);
  const activePreview = previews.find((item) => item.phase === "enter");
  const activeKey = activePreview?.key;
  const confirmId = showOverview ? compactConfirmId
    : activeKey === undefined ? undefined : atlasPreviewConfirmId(activeKey);

  const regions = new Map<number, {
    standalone: typeof layout.standalone; folders: typeof layout.folders; previews: typeof previews; lastSlot: number;
  }>();
  function regionAt(slot: number) {
    const index = Math.floor(slot / atlasPositions.length);
    const region = regions.get(index) ?? { standalone: [], folders: [], previews: [], lastSlot: slot };
    region.lastSlot = Math.max(region.lastSlot, slot);
    regions.set(index, region);
    return region;
  }
  for (const place of layout.standalone) regionAt(place.anchorSlot).standalone.push(place);
  for (const entry of orderedFolders) regionAt(entry.folder.anchorSlot).folders.push(entry);
  for (const preview of previews) regionAt(preview.slot).previews.push(preview);
  if (!regions.size) regionAt(0);
  const visibleRegions = [...regions].sort(([a], [b]) => a - b);

  const hasPlaces = places.length > 0;

  useLayoutEffect(() => {
    if (compact || activeKey === undefined) return;
    const label = previewLabels.current.get(activeKey);
    if (!label) return;
    const detail = label.parentElement?.querySelector<HTMLElement>(".atlas-place-detail");
    revealOnCanvas(label, detail ?? undefined);
    label.focus({ preventScroll: true });
    label.scrollIntoView({ block: "nearest" });
  }, [activeKey, compact, revealOnCanvas]);

  useLayoutEffect(() => {
    if (!showOverview || !pendingTopic) return;
    compactConfirm.current?.focus({ preventScroll: true });
    compactConfirm.current?.scrollIntoView({ block: "nearest" });
  }, [showOverview, pendingTopic]);

  useLayoutEffect(() => {
    if (!compact || overviewScroll.current === null) return;
    if (mapOpen) {
      if (atlasRoot.current) atlasRoot.current.scrollTop = 0;
      returnToOverview.current?.focus({ preventScroll: true });
    } else {
      if (atlasRoot.current) atlasRoot.current.scrollTop = overviewScroll.current;
      overviewScroll.current = null;
      showMapButton.current?.focus({ preventScroll: true });
    }
  }, [compact, mapOpen]);

  useEffect(() => {
    if (!showOverview || !interviewLaunchFlash) return;
    atlasRoot.current?.querySelector(".atlas-topics")?.scrollIntoView({ block: "nearest" });
  }, [showOverview, interviewLaunchFlash]);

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

  // 重命名时点其他地方即取消，只有详情里的输入框和「完成」按钮除外。
  const isRenaming = renaming !== undefined;
  useEffect(() => {
    if (!isRenaming || renameWorking) return;
    function cancelOnOutside(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest(".atlas-detail-rename-done, .atlas-detail-inline-rename")) return;
      setRenaming(undefined);
      setRenameError("");
    }
    document.addEventListener("click", cancelOnOutside);
    return () => document.removeEventListener("click", cancelOnOutside);
  }, [isRenaming, renameWorking]);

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
      if (guide?.folder?.action === "rename" && title === foldersMap.get(folderId)?.title) return;
      if (!layout.renameFolder(folderId, title)) return;
      setRenaming(undefined);
      setRenameError("");
      if (guide?.folder?.action === "rename") setSelected(undefined);
      else focusCanvasLabel(`folder:${folderId}`);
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
    handleExtractToMap(folder.id, conversationId, folder.anchorSlot, {
      x: folder.offset.x + (side === "left" ? -18 : 18),
      y: folder.offset.y + 44,
    });
  }

  async function deleteConversationFromAtlas(id: string) {
    await onDelete(id);
    if (!offline) void refreshLayout();
    setSelected((current) => {
      if (!current) return undefined;
      if (current.kind === "place" && current.id === id) return undefined;
      if (current.kind === "folder" && current.itemId === id) return { kind: "folder", id: current.id };
      return current;
    });
  }

  const topicProps = {
    exploredQuestions, opening, pendingTopic, revealing: reveal === "playing",
    confirmId, triggerRef: topicTrigger,
    onSelect: (question: string | undefined) => {
      setSelected(undefined);
      setSelectedTopic(question);
    },
  };
  const manage = onManage && <button className="toolbar-button atlas-manage" type="button" ref={manageRef}
    aria-haspopup="dialog" aria-expanded={managing} aria-controls={managing ? "research-history" : undefined}
    disabled={opening || Boolean(guide)} onClick={() => { setSelectedTopic(undefined); onManage(); }}>
    <Icon name="history" />管理记录
  </button>;
  return <main className="exploration-atlas paper-desk" id="exploration-atlas" aria-labelledby="atlas-title" inert={managing}
    ref={atlasRoot} data-reveal={reveal} data-compact={compact || undefined} data-map-open={compact && mapOpen || undefined}
    onClick={(event) => {
      if (opening || (!selected && !pendingTopic)) return;
      if (!(event.target instanceof Element) || event.target.closest(".atlas-place, .atlas-mobile-confirm, button, a")) return;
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
      } else if (compact && mapOpen) {
        event.stopPropagation();
        setMapOpen(false);
      }
    }}>
    <div className="atlas-content">
      <header className="atlas-heading" hidden={compact && mapOpen}>
        <div className="atlas-heading-main">
          <h1 id="atlas-title" ref={headingRef} tabIndex={-1}>我的探索地图</h1>
          <p className="atlas-heading-sub">走过的地方，都会落在这里</p>
        </div>
        {showOverview ? <button type="button" className="paper-action atlas-show-map" ref={showMapButton}
          aria-controls="atlas-map" onClick={() => {
            overviewScroll.current = atlasRoot.current?.scrollTop ?? 0;
            setSelectedTopic(undefined);
            setMapOpen(true);
          }}><Icon name="map" />查看地图</button> : !compact && manage}
      </header>
      {error && <p className="atlas-notice error" role="alert">{error}</p>}
      {opening && <p className="atlas-notice" role="status"><span className="ink-loader" aria-hidden="true" />正在打开画布…</p>}
      <div className="atlas-layout">
        {showOverview && <section className="atlas-recent" aria-labelledby="atlas-recent-title" aria-busy={loading && !loaded}>
          <header>
            <h2 id="atlas-recent-title">最近探索</h2>
            {manage}
          </header>
          {items.length ? <ul className="atlas-recent-list">
            {items.slice(0, 5).map(({ id, title, updatedAt, status }) => <li key={id}>
              <button type="button" className="paper-index-item" disabled={opening} onClick={() => onOpen(id)}>
                <Icon name="document" size={18} />
                <span><strong>{title}</strong>
                  <small>{status === "running" ? "探索中" : <time dateTime={new Date(updatedAt).toISOString()}>{atlasDate.format(updatedAt)}</time>}</small>
                </span>
                <Icon name="chevron" size={15} />
              </button>
            </li>)}
          </ul> : <p className="atlas-recent-empty" role="status">{loading && !loaded ? "正在读取探索记录…" : "发起探索后，可以从这里接着看。"}</p>}
        </section>}
        {interview ? <AtlasInterviewTopics key={accountId} accountId={accountId} connected={!offline} {...interview} {...topicProps}
          launchFlash={interviewLaunchFlash} onDismissLaunchFlash={onDismissInterviewLaunchFlash} />
          : interviewGuide || !onTopic ? <AtlasTutorialTopics revealing={topicProps.revealing} interviewGuide={interviewGuide}
            pendingTopic={pendingTopic} confirmId={confirmId} onSelect={onTopic && ((question, button) => {
              topicTrigger.current = button;
              topicProps.onSelect(question === pendingTopic ? undefined : question);
            })} /> : <AtlasTopics {...topicProps} />}
        {showOverview && pendingTopic && onTopic && <section className="atlas-mobile-confirm paper-surface" id={compactConfirmId}
          ref={compactConfirm} tabIndex={-1} aria-labelledby={`${compactConfirmId}-title`}>
          <h3 id={`${compactConfirmId}-title`}>{pendingTopic}</h3>
          <AtlasDepartureActions offline={offline} opening={opening} onStart={() => onTopic(pendingTopic)} onCancel={cancelTopic} />
        </section>}
        <section className="atlas-map" id="atlas-map" aria-label="已走过的地方" aria-busy={opening || (loading && !loaded && !hasPlaces)} hidden={showOverview}>
          <div className="atlas-canvas-tools">
            {compact && <button className="toolbar-button atlas-back" type="button" ref={returnToOverview} onClick={() => {
              setSelected(undefined);
              setMapOpen(false);
            }}><Icon name="arrow" />返回记录</button>}
            <div className="atlas-view-actions">
              <CanvasZoom label="探索地图" scale={scale} zoom={zoom} />
              <button className="toolbar-button atlas-reset-view" type="button" onClick={resetView}><Icon name="compass" />回到起点</button>
            </div>
          </div>
          <div className="atlas-viewport" role="group" tabIndex={0} aria-label="探索画布" aria-describedby="atlas-canvas-help"
            {...viewportProps} onFocus={(event) => {
              if (!(event.target instanceof HTMLElement) || !event.target.matches(":focus-visible")) return;
              const card = event.target.closest<HTMLElement>(".atlas-place");
              if (!card) return;
              const label = card.querySelector<HTMLElement>(".atlas-place-label");
              if (label) revealOnCanvas(label, card.querySelector<HTMLElement>(".atlas-place-detail") ?? undefined);
            }}>
            <div className="atlas-pan-surface" aria-hidden="true"><div className="atlas-terrain-detail" /></div>
            <p id="atlas-canvas-help" className="atlas-viewport-hint">
              {compact ? "拖动平移 · 双指缩放 · 拖动便签可叠放" : "拖动空白处平移 · 滚轮缩放 · 拖到一起可叠成文件夹"}
              <span className="visually-hidden">
                聚焦画布后可用方向键平移，用加号和减号缩放。聚焦卡片后可按住 Shift 再用方向键移动卡片。
              </span>
            </p>
            <div className="atlas-world canvas-viewport-world">
              {visibleRegions.map(([regionId, region], index) => {
                const lastSlot = index === visibleRegions.length - 1 ? region.lastSlot : atlasPositions.length - 1;
                const narrowHeight = atlasPositions[lastSlot % atlasPositions.length].narrowY + 82;
                return <div className="atlas-region" key={regionId}
                  style={{ "--atlas-narrow-height": `${narrowHeight}px` } as CSSProperties}>
                  {index === 0 && <span className="atlas-compass" aria-hidden="true"><Icon name="compass" size={46} /></span>}
                  {loaded && !hasPlaces && previews.length === 0 && !error && !interviewGuide && <p className="atlas-empty">
                    {ephemeral ? "完成一轮演示后，这里会出现一张临时便签。" : "选一个问题，留下你的第一个地点。"}
                  </p>}
                  {region.standalone.map(({ item, anchorSlot, offset }) => {
                    const { id } = item;
                    const expanded = id === activePlaceId;
                    const editing = renaming?.kind === "place" && renaming.id === id;
                    const canvasId = `place:${id}`;
                    return <AtlasPlaceCard
                      key={id}
                      item={item}
                      anchorSlot={anchorSlot}
                      expanded={expanded}
                      editing={editing}
                      opening={opening}
                      highlighted={Boolean(guide?.places?.includes(id))}
                      order={entranceOrder.get(canvasId) ?? 0}
                      offsetStyle={offsetStyle(offset)}
                      registerLabel={(node) => {
                        if (node) placeLabels.current.set(canvasId, node);
                        else placeLabels.current.delete(canvasId);
                        if (expanded) selectedTrigger.current = node;
                      }}
                      onToggle={() => {
                        setSelectedTopic(undefined);
                        setSelected(expanded ? undefined : { kind: "place", id });
                      }}
                      detail={{
                        accountId,
                        offline,
                        ephemeral,
                        renameBusy: renameWorking,
                        renameReady: Boolean(renaming?.draft.trim()),
                        inlineRename: editing && renaming?.kind === "place" ? {
                          draft: renaming.draft,
                          error: renameError,
                          onChange: (draft) => setRenaming({ kind: "place", id, draft }),
                          onCancel: cancelRename,
                        } : undefined,
                        onLoad: onLoadDetail,
                        onOpen,
                        onShare,
                        onStartRename: () => startRenamePlace(item),
                        onFinishRename: () => void commitRename(),
                        onDelete: guide ? undefined : deleteConversationFromAtlas,
                      }}
                    />;
                  })}
                  {region.folders.map(({ folder, items: folderItems }) => {
                    const expanded = activeFolderEntry?.folder.id === folder.id;
                    const editingFolder = renaming?.kind === "folder" && renaming.id === folder.id;
                    const editingChildId = renaming?.kind === "folderChild" && renaming.folderId === folder.id ? renaming.id : undefined;
                    const folderGuide = guide?.folder?.id === folder.id ? guide.folder : undefined;
                    const canvasId = `folder:${folder.id}`;
                    return <AtlasFolderCard
                      key={folder.id}
                      folder={folder}
                      items={folderItems}
                      expanded={expanded}
                      editing={editingFolder}
                      opening={opening}
                      highlighted={Boolean(folderGuide && (!expanded || !folderGuide.action))}
                      order={entranceOrder.get(canvasId) ?? 0}
                      offsetStyle={offsetStyle(folder.offset)}
                      registerLabel={(node) => {
                        if (node) placeLabels.current.set(canvasId, node);
                        else placeLabels.current.delete(canvasId);
                        if (expanded) selectedTrigger.current = node;
                      }}
                      onToggle={() => {
                        setSelectedTopic(undefined);
                        setSelected(expanded ? undefined : { kind: "folder", id: folder.id });
                      }}
                      detail={{
                        activeItemId: activeFolderItemId,
                        accountId,
                        offline,
                        ephemeral,
                        guide: guide ? folderGuide ?? {} : undefined,
                        folderRename: editingFolder && renaming?.kind === "folder" ? {
                          draft: renaming.draft,
                          error: renameError,
                          onChange: (draft) => setRenaming({ kind: "folder", id: folder.id, draft }),
                          onCancel: cancelRename,
                        } : undefined,
                        renameFolderReady: Boolean(renaming?.draft.trim()) &&
                          (folderGuide?.action !== "rename" || renaming?.draft.trim() !== folder.title),
                        renamingChildId: editingChildId,
                        childRename: renaming?.kind === "folderChild" ? {
                          draft: renaming.draft,
                          error: renameError,
                          onChange: (draft) => setRenaming({ kind: "folderChild", folderId: folder.id, id: renaming.id, draft }),
                          onCancel: cancelRename,
                        } : undefined,
                        renameBusy: renameWorking,
                        renameReady: Boolean(renaming?.draft.trim()),
                        onSelectItem: (itemId) => {
                          setRenaming(undefined);
                          setRenameError("");
                          setSelected({ kind: "folder", id: folder.id, itemId });
                        },
                        onBackToFolder: () => {
                          setRenaming(undefined);
                          setRenameError("");
                          setSelected({ kind: "folder", id: folder.id });
                        },
                        onEjectItem: (conversationId) => ejectItemFromFolder(folder, conversationId),
                        onStartRenameFolder: () => startRenameFolder(folder),
                        onFinishRenameFolder: () => void commitRename(),
                        onDissolveFolder: guide ? undefined : () => {
                          setRenaming(undefined);
                          setSelected(undefined);
                          layout.dissolveFolder(folder.id);
                        },
                        onLoadDetail,
                        onOpen,
                        onShare,
                        onStartRenameChild: (item) => startRenameFolderChild(folder.id, item),
                        onFinishRenameChild: () => void commitRename(),
                        onDeleteChild: guide ? undefined : deleteConversationFromAtlas,
                      }}
                    />;
                  })}
                  {onTopic && region.previews.map((item) => <AtlasPreview key={item.key} item={item} offline={offline} opening={opening}
                    canvasId={`preview:${item.topic}`} offsetStyle={offsetStyle(undefined, `preview:${item.topic}`)}
                    highlightStart={Boolean(interviewGuide && item.phase === "enter" && pendingTopic === item.topic)}
                    onStart={() => onTopic(item.topic)} onCancel={cancelTopic}
                    labelRef={(node) => {
                      if (node) previewLabels.current.set(item.key, node);
                      else previewLabels.current.delete(item.key);
                    }} />)}
                </div>;
              })}
              <AtlasDragGhost ghostRef={dragGhostRef} />
            </div>
          </div>
        </section>
      </div>
    </div>
    {!ephemeral && <SyncNotice message={layout.notice} />}
  </main>;
}
