"use client";

import { useEffect, useState } from "react";
import { CanvasPreviewDialog } from "@/components/shares/canvas-preview-dialog";
import { Icon } from "@/components/ui/icons";
import { useCanvasSharePreview } from "@/hooks/use-canvas-share-preview";
import type { CanvasSharePreview } from "@/lib/canvas-shares";
import { ApiRequestError } from "@/lib/client/client-api";
import { localConversation } from "@/lib/client/local-history";
import type { FavoriteEntry } from "@/lib/favorites";
import type { ConversationDetail } from "@/lib/probe-events";
import { restoreShareTurns, shareCanvasSnapshot } from "@/lib/share-snapshot";

export function FavoriteExplorationPreview({ entry, accountId, connected, demoPreview, onOpen, onClose, onRemove }: {
  entry: FavoriteEntry; accountId: string; connected: boolean;
  demoPreview?: (id: string) => CanvasSharePreview | undefined;
  onOpen: (id: string, onError: (message: string) => void) => void;
  onClose: () => void; onRemove: () => void;
}) {
  const id = entry.conversationId;
  const online = connected && !demoPreview;
  const { preview, error, reload } = useCanvasSharePreview(accountId, id, online);
  const [cached, setCached] = useState<ConversationDetail | null>();
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState("");

  useEffect(() => {
    if (demoPreview) return;
    let active = true;
    void localConversation(accountId, id).catch(() => undefined).then((saved) => {
      if (active) setCached(saved ?? null);
    });
    return () => { active = false; };
  }, [accountId, demoPreview, id]);

  const missing = error instanceof ApiRequestError && error.status === 404;
  const localPreview = (!online || error) && !missing && cached ? {
    revision: cached.revision,
    snapshot: shareCanvasSnapshot(cached.title || entry.title, cached.experiences, restoreShareTurns(cached.turns), cached.status === "ready"),
  } : undefined;
  const visible = missing ? undefined : preview ?? demoPreview?.(id) ?? localPreview;
  const loading = !visible && !demoPreview && (online ? !error : cached === undefined);
  const canOpen = !missing && (connected || Boolean(cached));

  return <CanvasPreviewDialog title="探索预览" closeLabel="关闭探索预览" label="收藏探索预览"
    size="compact" preview={visible} onClose={onClose}
    notice={!loading && !visible ? <>
      <div className="favorite-preview-summary">
        <h3>{entry.title}</h3>
        {entry.text && entry.text !== entry.title && <p>{entry.text}</p>}
      </div>
      <p className="favorite-status" role="status">{missing ? "原探索已删除。" : demoPreview ? "暂无可显示的探索内容。"
        : online ? error?.message : "联网后可读取探索预览。"}</p>
      {online && error && !missing && <button className="paper-action" type="button" onClick={reload}>重新加载</button>}
    </> : undefined}
    footer={<>
      <div className="share-actions">
        <button className="paper-action is-quiet share-action" type="button" disabled={opening} onClick={onRemove}>取消收藏</button>
        {openError && <p className="call-error" role="alert">{openError}</p>}
      </div>
      <button className="paper-action is-primary share-action" type="button" disabled={opening || !canOpen} onClick={() => {
        setOpenError("");
        setOpening(true);
        onOpen(id, (message) => { setOpening(false); setOpenError(message); });
      }}>
        {opening ? "正在打开…" : "打开探索"}<Icon name="arrow" size={15} />
      </button>
    </>} />;
}
