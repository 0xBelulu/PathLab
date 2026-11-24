import { useEffect, useRef, useState, type CSSProperties, type Ref } from "react";
import { newExplorationTitle } from "@/lib/experiences";
import type { ConversationDetail, ConversationSummary } from "@/lib/probe-events";
import { AtlasPlaceDetail } from "./atlas-place-detail";
import { Icon } from "./icons";
import { KanshanGreeting } from "./kanshan";

const topics = [
  "人一定要找到自己热爱的事情吗？",
  "为什么我们总觉得错过了另一种人生？",
  "如果不再追求更成功，怎样才算过得好？",
  "人为什么怀念那些从未经历过的生活？",
  "普通的生活，需要一个宏大的目标吗？",
];

const positions = [
  { x: 38, y: 37, narrowX: 29, narrowY: 76 },
  { x: 85, y: 20, narrowX: 73, narrowY: 148 },
  { x: 14, y: 74, narrowX: 24, narrowY: 220 },
  { x: 63, y: 67, narrowX: 70, narrowY: 292 },
  { x: 14, y: 22, narrowX: 29, narrowY: 364 },
  { x: 63, y: 24, narrowX: 74, narrowY: 436 },
  { x: 38, y: 84, narrowX: 23, narrowY: 508 },
  { x: 85, y: 59, narrowX: 68, narrowY: 580 },
];

function placePosition(slot: number) {
  const { x, y, narrowX, narrowY } = positions[slot % positions.length];
  return {
    style: {
      "--atlas-x": `${x}%`, "--atlas-y": `${y}%`,
      "--atlas-narrow-x": narrowX, "--atlas-narrow-y": `${narrowY}px`,
    } as CSSProperties,
    "data-side": x >= 50 ? "left" : "right",
    "data-vertical": y >= 50 ? "above" : "below",
    "data-narrow-vertical": narrowY >= 364 ? "above" : "below",
  };
}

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
  onManage, onLoadDetail, onOpen, onRename, onDelete, onTopic,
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
  onLoadDetail: (id: string) => Promise<ConversationDetail>;
  onOpen: (id: string) => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onTopic: (question: string) => void;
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
  const previewLabel = useRef<HTMLButtonElement>(null);
  const renameField = useRef<HTMLTextAreaElement>(null);
  const placeLabels = useRef(new Map<string, HTMLButtonElement>());
  const places = items.filter((item): item is Place => item.atlas !== undefined)
    .sort((a, b) => a.atlas.slot - b.atlas.slot);
  const exploredQuestions = new Set(places.map(({ atlas }) => atlas.question));
  const remainingTopics = topicOrder.filter((question) => !exploredQuestions.has(question));
  const nextTopics = remainingTopics.slice(0, 2);
  const lastSlot = places.at(-1)?.atlas.slot ?? -1;
  const pendingTopic = selectedTopic && remainingTopics.includes(selectedTopic) ? selectedTopic : undefined;
  const previewSlot = lastSlot + 1;
  const previewRegion = pendingTopic ? Math.floor(previewSlot / positions.length) : -1;
  const lastRegion = Math.max(0, Math.floor(lastSlot / positions.length), previewRegion);
  const regions: Place[][] = Array.from({ length: lastRegion + 1 }, () => []);
  for (const place of places) regions[Math.floor(place.atlas.slot / positions.length)].push(place);
  const hasPlaces = places.length > 0;
  const surveying = loading && !hasPlaces;

  useEffect(() => {
    if (!pendingTopic || !previewLabel.current) return;
    previewLabel.current.focus({ preventScroll: true });
    previewLabel.current.scrollIntoView({ block: "nearest" });
  }, [pendingTopic, previewSlot]);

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
    document.addEventListener("click", cancelOnOutside, true);
    return () => document.removeEventListener("click", cancelOnOutside, true);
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
                  aria-controls={question === pendingTopic ? "atlas-topic-confirm" : undefined}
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
          {regions.map((region, index) => {
            const preview = index === previewRegion ? pendingTopic : undefined;
            const regionLastSlot = preview ? previewSlot : region.at(-1)?.atlas.slot ?? 0;
            const { narrowY } = positions[regionLastSlot % positions.length];
            const spaceBelow = preview && narrowY < 364 ? 172 : 82;
            const narrowHeight = index === lastRegion ? Math.max(220, narrowY + spaceBelow) : 662;
            return <div className="atlas-region atlas-terrain" key={index}
              data-expanded={Boolean(preview || region.some(({ id }) => id === selectedId || id === renaming?.id)) || undefined}
              style={{ "--atlas-narrow-height": `${narrowHeight}px` } as CSSProperties}>
              {index === 0 && !surveying && <span className="atlas-compass" aria-hidden="true"><Icon name="compass" size={46} /></span>}
              {index === 0 && surveying && <AtlasSurveying />}
              {!hasPlaces && !pendingTopic && !loading && <p className="atlas-empty">选一个问题，留下你的第一个地点。</p>}
              {region.map((item) => {
                const { id, title, atlas: { slot, question }, status } = item;
                const label = title && title !== newExplorationTitle ? title : question;
                const expanded = id === selectedId;
                const editing = renaming?.id === id;
                const panelId = `atlas-place-detail-${slot}`;
                return <div key={id} className="atlas-place" {...placePosition(slot)} data-tone={slot % 5}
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
                    <span className="atlas-marker" aria-hidden="true" />
                    <span className="atlas-place-text">{label}</span>
                    {status === "running" && <span className="atlas-place-status">探索中</span>}
                  </button>}
                  {(expanded || editing) && <AtlasPlaceDetail panelId={panelId} item={item} question={question} accountId={accountId}
                    offline={offline} opening={opening} onLoad={onLoadDetail} onOpen={onOpen}
                    renaming={renaming?.id === id} renameBusy={renameWorking} renameReady={Boolean(renaming?.draft.trim())}
                    onStartRename={() => startRename(item)} onFinishRename={() => void commitRename()}
                    onDelete={async (id) => {
                      await onDelete(id);
                      setSelectedId((current) => current === id ? undefined : current);
                    }} />}
                </div>;
              })}
              {preview && <div className="atlas-place" {...placePosition(previewSlot)} data-preview data-expanded>
                <button className="atlas-place-label" type="button" ref={previewLabel} disabled={opening}
                  aria-label={`待探索：${preview}`} aria-expanded="true" aria-controls="atlas-topic-confirm" onClick={cancelTopic}>
                  <span className="atlas-marker" aria-hidden="true" />
                  <span className="atlas-place-text">{preview}</span>
                </button>
                <section className="atlas-place-detail atlas-place-confirm" id="atlas-topic-confirm"
                  aria-labelledby="atlas-topic-confirm-title">
                  <h2 id="atlas-topic-confirm-title">从这里出发？</h2>
                  {offline && <p>当前离线，问题会留在信纸里。</p>}
                  <div className="atlas-confirm-actions">
                    <button className="atlas-detail-open" type="button" disabled={opening} onClick={() => onTopic(preview)}>
                      开始探索<Icon name="arrow" />
                    </button>
                    <button type="button" onClick={cancelTopic}>取消</button>
                  </div>
                </section>
              </div>}
            </div>;
          })}
        </section>
      </div>
    </div>
  </main>;
}
