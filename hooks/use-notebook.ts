"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { api, ApiRequestError } from "@/lib/client/client-api";
import { changeLocalNotebook, emptyNotebook, notebookLibrary, type LocalNotebook } from "@/lib/client/local-history";
import {
  defaultNotebook, nextNotebookPoint, notebookSourceKey, notebookTitleLimit, positionLegacyNotebookEntries,
  type NotebookBook, type NotebookCapture, type NotebookChange, type NotebookEntry, type NotebookPoint,
  type NotebookSnapshot, type PlacedNotebookEntry,
} from "@/lib/notebook";

const noEntries: PlacedNotebookEntry[] = [];
const emptyTutorialNotebook: LocalNotebook = { ...emptyNotebook, books: [{ ...defaultNotebook, title: "默认手记" }] };

export function useNotebook(accountId: string, connected: boolean, open: boolean, {
  ephemeral = false, suspended,
}: { ephemeral?: boolean; suspended?: RefObject<boolean> } = {}) {
  const paused = Boolean(suspended?.current);
  const [state, setState] = useState(() => ephemeral ? emptyTutorialNotebook : emptyNotebook);
  const [loading, setLoading] = useState(!ephemeral);
  const [error, setError] = useState("");
  const current = useRef(state);
  const localWrites = useRef(Promise.resolve());
  const inFlight = useRef<Promise<void> | undefined>(undefined);
  const retry = useRef(false);
  const memoryOnly = useRef(false);
  const selectionKey = `pathlab:notebook-active:${accountId}`;
  const [preferredBookId, setPreferredBookId] = useState(() => {
    if (ephemeral) return defaultNotebook.id;
    try { return localStorage.getItem(selectionKey) ?? defaultNotebook.id; }
    catch { return defaultNotebook.id; }
  });
  const { books, entriesByBook } = useMemo(() => notebookLibrary(state), [state]);
  const activeBook = books.find(({ id }) => id === preferredBookId) ?? books[0];
  const entries = (activeBook && entriesByBook.get(activeBook.id)) ?? noEntries;

  const commit = useCallback((change: (local: LocalNotebook) => LocalNotebook) => {
    const task = localWrites.current.then(async () => {
      let next: LocalNotebook;
      if (ephemeral) next = change(current.current);
      else try {
        next = await changeLocalNotebook(accountId, (cached) => {
          if (!memoryOnly.current) return change(cached);
          const pending = new Map(cached.pending.map((item) => [item.id, item]));
          for (const item of current.current.pending) pending.set(item.id, item);
          const newest = cached.version >= current.current.version ? cached : current.current;
          return change({ ...newest, pending: [...pending.values()] });
        });
        memoryOnly.current = false;
      } catch {
        next = change(current.current);
        memoryOnly.current = true;
      }
      current.current = next;
      setState(next);
      return next;
    });
    localWrites.current = task.then(() => {}, () => {});
    return task;
  }, [accountId, ephemeral]);

  const refresh = useCallback(async () => {
    if (ephemeral || suspended?.current) return;
    if (inFlight.current) {
      retry.current = true;
      return inFlight.current;
    }
    const run = async () => {
      do {
        retry.current = false;
        try {
          const local = await commit((cached) => cached);
          if (suspended?.current) return;
          if (!connected || local.version >= 0 || local.pending.length) setLoading(false);
          if (!connected) {
            setError(memoryOnly.current ? "本机存储暂不可用，保持页面打开以便联网同步。" : "");
            return;
          }
          const acknowledged = new Map<string, NotebookChange>();
          let rejected = "";
          for (const change of local.pending) {
            if (suspended?.current) return;
            try {
              if (change.action === "renameBook") {
                await api("/api/notebook/books", { id: change.notebookId, title: change.title }, "PATCH", accountId);
              } else if (change.action === "deleteBook") {
                await api("/api/notebook/books", { id: change.notebookId }, "DELETE", accountId);
              } else if (change.action === "move") {
                await api("/api/notebook", { id: change.entryId, notebookId: change.notebookId, placement: change.placement }, "PATCH", accountId);
              } else if (change.book) await api("/api/notebook/books", change.book, "POST", accountId);
              else await api("/api/notebook", change.entry ?? { id: change.id }, change.entry ? "POST" : "DELETE", accountId);
            } catch (problem) {
              if (!(problem instanceof ApiRequestError) || ![400, 404, 413].includes(problem.status)) throw problem;
              rejected = problem.message;
            }
            acknowledged.set(change.id, change);
          }
          if (suspended?.current) return;
          const snapshot = await api<NotebookSnapshot>("/api/notebook", undefined, "GET", accountId);
          await commit((cached) => ({
            ...(snapshot.version >= cached.version ? { ...snapshot, entries: positionLegacyNotebookEntries(snapshot.entries) } : cached),
            pending: cached.pending.filter((change) => {
              const sent = acknowledged.get(change.id);
              if (!sent || sent.action !== change.action) return true;
              if (sent.action || change.action) return false;
              return Boolean(sent.entry) !== Boolean(change.entry) || Boolean(sent.book) !== Boolean(change.book);
            }),
          }));
          setLoading(false);
          setError(rejected);
        } catch {
          setLoading(false);
          setError(memoryOnly.current ? "手记暂存在当前页面，连接恢复后会再次同步。" : "手记暂未同步，正在显示本机内容。");
        }
      } while (retry.current && !suspended?.current);
    };
    const task = run().finally(() => { inFlight.current = undefined; });
    inFlight.current = task;
    await task;
  }, [accountId, commit, connected, ephemeral, suspended]);

  // 切换连接状态时，已经开始的同步仍可落盘，下一次同步使用新的连接状态。
  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;
  useEffect(() => {
    if (ephemeral || paused) return;
    let active = true;
    function sync() {
      if (document.visibilityState === "hidden") return;
      const previous = inFlight.current;
      if (previous) void previous.then(() => { if (active) void latestRefresh.current(); });
      else void latestRefresh.current();
    }
    sync();
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    const timer = window.setInterval(() => { if (open || current.current.pending.length) sync(); }, 25_000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [ephemeral, open, paused, refresh]);

  function selectBook(id: string) {
    setPreferredBookId(id);
    if (ephemeral || suspended?.current) return;
    try { localStorage.setItem(selectionKey, id); } catch { /* 当前页面仍可切换手记。 */ }
  }

  async function createBook(name: string) {
    const title = name.trim().slice(0, notebookTitleLimit);
    if (!title) return;
    const book: NotebookBook = { id: crypto.randomUUID(), title, createdAt: Date.now() };
    await commit((cached) => ({ ...cached, pending: [...cached.pending, { id: book.id, book }] }));
    selectBook(book.id);
    void latestRefresh.current();
  }

  async function renameBook(notebookId: string, name: string) {
    const title = name.trim().slice(0, notebookTitleLimit);
    if (!title) return;
    const change: NotebookChange = { id: crypto.randomUUID(), action: "renameBook", notebookId, title };
    await commit((cached) => ({ ...cached, pending: [...cached.pending, change] }));
    void latestRefresh.current();
  }

  async function deleteBook(notebookId: string) {
    const change: NotebookChange = { id: crypto.randomUUID(), action: "deleteBook", notebookId };
    await commit((cached) => ({ ...cached, pending: [...cached.pending, change] }));
    void latestRefresh.current();
  }

  async function add(capture: NotebookCapture) {
    if (!activeBook) return;
    const entry: NotebookEntry = { ...capture, notebookId: activeBook.id, id: crypto.randomUUID(), createdAt: Date.now() };
    const key = notebookSourceKey(entry);
    const next = await commit((cached) => {
      const library = notebookLibrary(cached);
      const pieces = library.entriesByBook.get(activeBook.id) ?? noEntries;
      if (!library.books.some(({ id }) => id === activeBook.id) ||
          pieces.some((item) => notebookSourceKey(item) === key)) return cached;
      const placement = nextNotebookPoint(pieces, entry);
      return { ...cached, pending: [...cached.pending, { id: entry.id, entry: { ...entry, placement } }] };
    });
    void latestRefresh.current();
    return next.pending.some(({ id }) => id === entry.id) ? entry : undefined;
  }

  async function remove(id: string) {
    await commit((cached) => ({ ...cached, pending: [...cached.pending.filter((item) =>
      item.id !== id && (item.action !== "move" || item.entryId !== id)), { id }] }));
    void latestRefresh.current();
  }

  async function move(notebookId: string, entryId: string, point: NotebookPoint) {
    const editId = crypto.randomUUID();
    await commit((cached) => {
      const pieces = notebookLibrary(cached).entriesByBook.get(notebookId);
      const entry = pieces?.find(({ id }) => id === entryId);
      if (!pieces || !entry || (entry.placement.x === point.x && entry.placement.y === point.y)) return cached;
      const editedAt = pieces.reduce((time, piece) => Math.max(time, (piece.placement.editedAt ?? 0) + 1), Date.now());
      const change: NotebookChange = { id: editId, action: "move", notebookId, entryId, placement: { ...point, editedAt, editId } };
      return { ...cached, pending: [...cached.pending, change] };
    });
    void latestRefresh.current();
  }

  return {
    books, activeBook, entries, entriesByBook, loading, error, createBook, renameBook, deleteBook, selectBook, add, remove, move, refresh,
    pendingCount: ephemeral ? 0 : state.pending.length,
  };
}
