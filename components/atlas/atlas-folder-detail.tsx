import type { AtlasFolder } from "@/lib/atlas";
import { newExplorationTitle } from "@/lib/experiences";
import type { ConversationPreview, ConversationSummary } from "@/lib/probe-events";
import { Icon } from "@/components/ui/icons";
import { AtlasPlaceDetail, type InlineDetailRename } from "@/components/atlas/atlas-place-detail";

export function AtlasFolderDetail({
  panelId, folder, items, activeItemId, accountId, offline, opening, ephemeral, guide,
  renamingFolder, folderRename, renameFolderReady, renamingChildId, childRename, renameBusy, renameReady,
  onSelectItem, onBackToFolder, onEjectItem, onStartRenameFolder, onFinishRenameFolder, onDissolveFolder,
  onLoadDetail, onOpen, onShare, onStartRenameChild, onFinishRenameChild, onDeleteChild,
}: {
  panelId: string;
  folder: AtlasFolder;
  items: (ConversationSummary & { atlas: NonNullable<ConversationSummary["atlas"]> })[];
  activeItemId?: string;
  accountId: string;
  offline: boolean;
  opening: boolean;
  guide?: { action?: "rename" | "extract"; itemId?: string };
  renamingFolder: boolean;
  folderRename?: InlineDetailRename;
  renameFolderReady: boolean;
  renamingChildId?: string;
  childRename?: InlineDetailRename;
  renameBusy: boolean;
  renameReady: boolean;
  onSelectItem: (id: string) => void;
  onBackToFolder: () => void;
  onEjectItem: (id: string) => void;
  onStartRenameFolder: () => void;
  onFinishRenameFolder: () => void;
  onDissolveFolder?: () => void;
  onLoadDetail: (id: string) => Promise<ConversationPreview>;
  onOpen: (id: string) => void;
  onShare?: (id: string) => void;
  ephemeral?: boolean;
  onStartRenameChild: (item: ConversationSummary) => void;
  onFinishRenameChild: () => void;
  onDeleteChild?: (id: string) => Promise<void>;
}) {
  const activeItem = activeItemId ? items.find(({ id }) => id === activeItemId) : undefined;
  if (activeItem) {
    return <AtlasPlaceDetail
      panelId={panelId}
      item={activeItem}
      question={activeItem.atlas.question}
      accountId={accountId}
      ephemeral={ephemeral}
      offline={offline}
      opening={opening}
      renaming={renamingChildId === activeItem.id}
      renameBusy={renameBusy}
      renameReady={renameReady}
      folderContext={{ title: folder.title, onBack: onBackToFolder, highlighted: Boolean(guide?.action) }}
      inlineRename={renamingChildId === activeItem.id ? childRename : undefined}
      onLoad={onLoadDetail}
      onOpen={onOpen}
      onShare={onShare}
      onStartRename={() => onStartRenameChild(activeItem)}
      onFinishRename={onFinishRenameChild}
      onDelete={onDeleteChild}
    />;
  }

  return <section id={panelId} className="atlas-place-detail atlas-folder-detail"
    aria-labelledby={`${panelId}-title`} data-canvas-ui data-folder-id={folder.id}>
    <div className="atlas-detail-copy">
      <p className="atlas-detail-label">文件夹 · {items.length} 条探索</p>
      {renamingFolder && folderRename ? <form className="atlas-detail-inline-rename" onSubmit={(event) => {
        event.preventDefault();
        onFinishRenameFolder();
      }}>
        <label className="atlas-detail-label" id={`${panelId}-title`} htmlFor={`${panelId}-rename`}>文件夹名称</label>
        <input id={`${panelId}-rename`} type="text" value={folderRename.draft} maxLength={100} autoFocus
          data-tutorial-highlight={guide?.action === "rename" ? "target" : undefined}
          onChange={(event) => folderRename.onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              folderRename.onCancel();
            }
          }} />
        {folderRename.error && <p className="atlas-detail-rename-error" role="alert">{folderRename.error}</p>}
      </form> : <h2 id={`${panelId}-title`}>{folder.title}</h2>}
      <ul className="atlas-folder-list">
        {items.map((child) => {
          const label = child.title && child.title !== newExplorationTitle ? child.title : child.atlas.question || newExplorationTitle;
          const tone = child.atlas.slot % 5;
          return <li key={child.id} className="atlas-folder-item" data-tone={tone}
            data-tutorial-highlight={guide?.action === "extract" && guide.itemId === child.id ? "target" : undefined}
            data-folder-id={folder.id} data-place-id={child.id} data-place-title={label}>
            <span className="atlas-folder-item-grip" aria-hidden="true"><Icon name="grip" size={14} /></span>
            <button type="button" className="atlas-folder-item-open" disabled={opening}
              onClick={() => onSelectItem(child.id)}>
              <span className="atlas-folder-item-dot" aria-hidden="true" />
              <span className="atlas-folder-item-title">{label}</span>
              {child.status === "running" && <span className="atlas-place-status">探索中</span>}
              <Icon name="chevron" size={14} className="atlas-folder-item-chevron" />
            </button>
            <button type="button" className="atlas-folder-item-eject" data-folder-eject
              disabled={opening || Boolean(guide && (guide.action !== "extract" || guide.itemId !== child.id))}
              aria-label={`将「${label}」移出文件夹`} title="移出到地图"
              onClick={() => onEjectItem(child.id)}>
              <Icon name="external" size={13} />
            </button>
          </li>;
        })}
      </ul>
    </div>
    <div className="atlas-detail-controls">
      {renamingFolder ? <button type="button" className="paper-action atlas-detail-rename-done"
        disabled={!renameFolderReady} onClick={onFinishRenameFolder}>
        <Icon name="check" />完成
      </button> : <>
        <button type="button" className="paper-action" disabled={opening || Boolean(guide && guide.action !== "rename")}
          data-tutorial-highlight={guide?.action === "rename" ? "target" : undefined} onClick={onStartRenameFolder}>
          <Icon name="edit" />重命名
        </button>
        {onDissolveFolder && <button type="button" className="paper-action" disabled={opening} onClick={onDissolveFolder}>
          <Icon name="branch" />拆散文件夹
        </button>}
      </>}
    </div>
  </section>;
}
