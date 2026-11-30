import { useEffect, useState, type ComponentProps, type CSSProperties, type Ref } from "react";
import { atlasPlacePosition, type AtlasFolder } from "@/lib/atlas";
import { newExplorationTitle } from "@/lib/experiences";
import type { ConversationSummary } from "@/lib/probe-events";
import { AtlasFolderDetail } from "@/components/atlas/atlas-folder-detail";
import { AtlasPlaceDetail } from "@/components/atlas/atlas-place-detail";
import { Icon } from "@/components/ui/icons";

export type AtlasPlace = ConversationSummary & {
  atlas: NonNullable<ConversationSummary["atlas"]>;
};

/** 收起时多留一帧，略长于 --dur-3（380ms）的退场动画。 */
const detailExitMs = 400;

function useDetailPresence(open: boolean) {
  const [present, setPresent] = useState(open);

  useEffect(() => {
    if (open) {
      setPresent(true);
      return;
    }
    if (!present) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPresent(false);
      return;
    }
    const timer = window.setTimeout(() => setPresent(false), detailExitMs);
    return () => window.clearTimeout(timer);
  }, [open, present]);

  // 展开当帧就必须渲染详情，父级才能在同一帧量到它并决定展开方向；
  // present 只负责收起时多留一会儿播退场动画。
  return { showing: open || present, exiting: present && !open };
}

type PlaceDetailProps = Omit<
  ComponentProps<typeof AtlasPlaceDetail>,
  "panelId" | "item" | "question" | "opening" | "renaming"
>;

type FolderDetailProps = Omit<
  ComponentProps<typeof AtlasFolderDetail>,
  "panelId" | "folder" | "items" | "opening" | "renamingFolder"
>;

export function AtlasPlaceCard({
  item,
  anchorSlot,
  expanded,
  editing,
  opening,
  highlighted,
  order,
  offsetStyle,
  registerLabel,
  onToggle,
  detail,
}: {
  item: AtlasPlace;
  anchorSlot: number;
  expanded: boolean;
  editing: boolean;
  opening: boolean;
  highlighted: boolean;
  order: number;
  offsetStyle: CSSProperties | undefined;
  registerLabel: (node: HTMLButtonElement | null) => void;
  onToggle: () => void;
  detail: PlaceDetailProps;
}) {
  const { id, title, status } = item;
  const question = item.atlas.question;
  const slot = item.atlas.slot;
  const label = title && title !== newExplorationTitle ? title : question || newExplorationTitle;
  const canvasId = `place:${id}`;
  const panelId = `atlas-place-detail-${slot}`;
  const { style: placement, ...position } = atlasPlacePosition(anchorSlot);
  const { showing: detailPresent, exiting: detailExiting } = useDetailPresence(expanded || editing);

  return (
    <div
      className="atlas-place"
      {...position}
      data-tone={slot % 5}
      data-canvas-item={canvasId}
      data-detail-exiting={detailExiting || undefined}
      style={{
        ...placement,
        ...offsetStyle,
        "--atlas-place-delay": `${Math.min(order, 8) * 90}ms`,
      } as CSSProperties}
      data-expanded={expanded || editing || undefined}
      data-renaming={editing || undefined}
    >
      <button
        type="button"
        className="atlas-place-label"
        ref={registerLabel}
        disabled={opening}
        title={label}
        aria-expanded={expanded}
        aria-controls={expanded ? panelId : undefined}
        data-tutorial-highlight={highlighted ? "target" : undefined}
        onClick={onToggle}
      >
        <span className="atlas-marker" aria-hidden="true"><i className="atlas-marker-ping" /></span>
        <span className="atlas-place-text">{label}</span>
        {status === "running" && <span className="atlas-place-status">探索中</span>}
      </button>
      <span className="atlas-merge-hint" aria-hidden="true">合并为新文件夹</span>
      {detailPresent && (
        <AtlasPlaceDetail
          panelId={panelId}
          item={item}
          question={question}
          opening={opening}
          renaming={editing}
          {...detail}
        />
      )}
    </div>
  );
}

export function AtlasFolderCard({
  folder,
  items,
  expanded,
  editing,
  opening,
  highlighted,
  order,
  offsetStyle,
  registerLabel,
  onToggle,
  detail,
}: {
  folder: AtlasFolder;
  items: AtlasPlace[];
  expanded: boolean;
  editing: boolean;
  opening: boolean;
  highlighted: boolean;
  order: number;
  offsetStyle: CSSProperties | undefined;
  registerLabel: (node: HTMLButtonElement | null) => void;
  onToggle: () => void;
  detail: FolderDetailProps;
}) {
  const canvasId = `folder:${folder.id}`;
  const panelId = `atlas-folder-detail-${folder.id}`;
  const { style: placement, ...position } = atlasPlacePosition(folder.anchorSlot);
  const { showing: detailPresent, exiting: detailExiting } = useDetailPresence(expanded || editing);

  return (
    <div
      className="atlas-place"
      {...position}
      data-folder=""
      data-canvas-item={canvasId}
      data-detail-exiting={detailExiting || undefined}
      style={{
        ...placement,
        ...offsetStyle,
        "--atlas-place-delay": `${Math.min(order, 8) * 90}ms`,
      } as CSSProperties}
      data-expanded={expanded || editing || undefined}
      data-renaming={editing || undefined}
    >
      <span className="atlas-folder-stack" aria-hidden="true">
        {items.slice(1, 3).map((child, layerIndex) => (
          <span key={child.id} className="atlas-folder-sheet" data-tone={child.atlas.slot % 5} data-layer={layerIndex + 1} />
        ))}
      </span>
      <button
        type="button"
        className="atlas-place-label"
        ref={registerLabel}
        disabled={opening}
        title={folder.title}
        aria-expanded={expanded}
        aria-controls={expanded ? panelId : undefined}
        data-tutorial-highlight={highlighted ? "target" : undefined}
        onClick={onToggle}
      >
        <span className="atlas-marker" aria-hidden="true"><i className="atlas-marker-ping" /></span>
        <span className="atlas-folder-meta">
          <Icon name="folder" size={13} />
          <span>{items.length} 条</span>
          <span className="atlas-folder-dots" aria-hidden="true">
            {items.slice(0, 5).map((child) => <i key={child.id} data-tone={child.atlas.slot % 5} />)}
          </span>
        </span>
        <span className="atlas-place-text">{folder.title}</span>
      </button>
      <span className="atlas-merge-hint" aria-hidden="true">放进「{folder.title}」</span>
      {detailPresent && (
        <AtlasFolderDetail
          panelId={panelId}
          folder={folder}
          items={items}
          opening={opening}
          renamingFolder={editing}
          {...detail}
        />
      )}
    </div>
  );
}

export function AtlasDragGhost({ ghostRef }: { ghostRef: Ref<HTMLDivElement> }) {
  return (
    <div ref={ghostRef} className="atlas-place atlas-drag-ghost" hidden aria-hidden="true">
      <div className="atlas-place-label">
        <span className="atlas-marker" />
        <span className="atlas-place-text" />
      </div>
    </div>
  );
}
