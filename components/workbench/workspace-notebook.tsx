"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { NotebookPanel } from "@/components/notebook/notebook-panel";
import { NotebookSelection } from "@/components/notebook/notebook-selection";
import { NotebookWindow } from "@/components/notebook/notebook-window";
import { useNotebook } from "@/hooks/use-notebook";
import { notebookCardContent, type NotebookArrival } from "@/lib/client/notebook-source";
import { hasExperienceCards, type ExperienceCollection } from "@/lib/experiences";
import { notebookQuoteLimit, type NotebookEntry, type NotebookTarget } from "@/lib/notebook";

export function useWorkspaceNotebook({
  accountId, connected, canvas, enabled, opening, conversationId, experiences, title, canvasRef, onOpenSource, ephemeral, suspended,
}: {
  accountId: string; connected: boolean; canvas: boolean; enabled: boolean; opening: boolean; conversationId?: string;
  experiences?: ExperienceCollection; title: string; canvasRef: RefObject<HTMLDivElement | null>;
  onOpenSource: (entry: NotebookEntry, reveal: () => void) => void | Promise<void>;
  ephemeral?: boolean; suspended?: RefObject<boolean>;
}) {
  const [view, setView] = useState<"floating" | "full">();
  const [closing, setClosing] = useState(false);
  const [pickingBookId, setPickingBookId] = useState<string>();
  const [jump, setJump] = useState<NotebookEntry>();
  const [notice, setNotice] = useState<{ text: string; undo?: string }>();
  const [arrival, setArrival] = useState<NotebookArrival>();
  const tabRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onArrived = useCallback((id: string) => {
    setArrival((current) => current?.id === id ? undefined : current);
  }, []);
  const notebook = useNotebook(accountId, connected, Boolean(view), { ephemeral, suspended });
  const full = view === "full";
  const floating = view === "floating" && canvas;
  const picking = Boolean(pickingBookId && pickingBookId === notebook.activeBook?.id);
  const canPick = enabled && !notebook.loading && Boolean(notebook.activeBook) && !opening && hasExperienceCards(experiences);
  const saved = useMemo(() => new Set(notebook.entries.filter((entry) =>
    entry.kind === "card" && entry.conversationId === conversationId).map(({ target }) => target)), [conversationId, notebook.entries]);
  const readyJump = enabled && !opening && jump?.conversationId === conversationId ? jump : undefined;

  useEffect(() => {
    if (floating) return;
    setClosing(false);
    setPickingBookId(undefined);
    setArrival(undefined);
  }, [floating]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), 5200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const sourceMissing = useCallback(() => {
    setNotice({ text: "原内容已变动，保存时的内容仍可在手记中查看。" });
  }, []);

  function hide() {
    setView(undefined);
    setClosing(false);
    setPickingBookId(undefined);
    setArrival(undefined);
    setJump(undefined);
  }

  function finishClose() {
    setView(undefined);
    setClosing(false);
    setPickingBookId(undefined);
    setArrival(undefined);
    window.requestAnimationFrame(() => tabRef.current?.focus());
  }

  function close() {
    if (closing) return;
    if (floating) setClosing(true);
    else finishClose();
  }

  function open(next: typeof view) {
    setClosing(false);
    setPickingBookId(undefined);
    setArrival(undefined);
    setView(next);
    window.requestAnimationFrame(() => closeRef.current?.focus());
  }

  async function capture(target: NotebookTarget, kind: "card" | "quote", quote = "", origin?: DOMRect) {
    if (!enabled || notebook.loading || !conversationId || suspended?.current) return;
    if (quote.length > notebookQuoteLimit) {
      setNotice({ text: `一次可摘录 ${notebookQuoteLimit} 字，请缩短选区。` });
      return;
    }
    const content = target.startsWith("reply:") ? { title: "Agent 回复", text: "", face: undefined } : notebookCardContent(experiences, target);
    if (!content) return;
    const destination = notebook.activeBook?.title;
    if (!destination) {
      open("floating");
      return;
    }
    const entry = await notebook.add({ conversationId, target, kind, exploration: title.slice(0, 100),
      title: content.title.slice(0, 240), text: kind === "quote" ? quote : content.text.slice(0, notebookQuoteLimit),
      ...(kind === "card" && content.face && { face: content.face }) });
    if (!entry) {
      setNotice({ text: `这条内容已在「${destination}」里。` });
      return;
    }
    if (origin) setArrival({ origin, id: entry.id });
    setNotice({ text: `${kind === "quote" ? "已摘录到" : "卡片已收进"}「${destination}」`, undo: entry.id });
  }

  async function openSource(entry: NotebookEntry) {
    if (opening) return;
    let opened = false;
    await onOpenSource(entry, () => {
      opened = true;
      hide();
      setJump({ ...entry });
    });
    if (!opened) setNotice({ text: connected ? "暂时无法打开原探索，手记内容仍可查看。" : "原探索未保存在本机，联网后可打开。" });
  }

  const panel = {
    accountId, ephemeral,
    books: notebook.books, activeBook: notebook.activeBook, entries: notebook.entries, entriesByBook: notebook.entriesByBook,
    loading: notebook.loading, pending: notebook.pendingCount, error: notebook.error,
    onSelectBook: notebook.selectBook, onCreateBook: notebook.createBook, onRenameBook: notebook.renameBook, onDeleteBook: notebook.deleteBook,
    closeRef, onClose: close, onOpen: (entry: NotebookEntry) => { void openSource(entry); },
    onRemove: (id: string) => { void notebook.remove(id); }, onMove: notebook.move,
    onSync: connected && !ephemeral ? () => { void notebook.refresh(); } : undefined,
  };
  return {
    view, full, floating, picking, tabRef, close, hide,
    toggle: (floatingAllowed: boolean) => view ? close() : open(floatingAllowed ? "floating" : "full"),
    stopPicking: () => setPickingBookId(undefined),
    gallery: enabled ? {
      picking: floating && picking && canPick, saved,
      onSelect: (target: NotebookTarget, origin: DOMRect) => {
        if (floating && picking) void capture(target, "card", "", origin);
      },
      onSave: ephemeral ? (target: NotebookTarget) => { void capture(target, "card"); } : undefined,
      onSaveNote: (target: `note:${string}`) => { void capture(target, "card"); },
      jump: readyJump, onJumpMissing: sourceMissing,
    } : undefined,
    turnProps: {
      notebookEnabled: enabled, notebookJump: readyJump?.target.startsWith("reply:") ? readyJump : undefined,
      onNotebookSourceMissing: sourceMissing,
    },
    fullPanel: full && <NotebookPanel {...panel} compact={false} />,
    window: floating && <NotebookWindow {...panel} canvasRef={canvasRef} closing={closing} onClosed={finishClose}
      picking={picking && canPick} canPick={canPick} arrival={arrival} onArrived={onArrived}
      onExpand={() => open("full")} onPick={() => {
        if (!picking) window.getSelection()?.removeAllRanges();
        setPickingBookId(picking ? undefined : notebook.activeBook?.id);
      }} />,
    feedback: <>
      {enabled && !notebook.loading && !full && !picking && <NotebookSelection key={conversationId}
        onSave={(target, text) => { void capture(target, "quote", text); }} />}
      {notice && <div className="notebook-notice">
        <span role="status">{notice.text}</span>
        {notice.undo && <button type="button" className="text-button" onClick={() => {
          if (notice.undo) void notebook.remove(notice.undo);
          setNotice({ text: "已撤销" });
        }}>撤销</button>}
      </div>}
    </>,
  };
}
