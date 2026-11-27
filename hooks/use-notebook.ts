"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiRequestError } from "@/lib/client/client-api";
import { changeLocalNotebook, emptyNotebook, notebookEntries, type LocalNotebook } from "@/lib/client/local-history";
import { notebookSourceKey, type NotebookCapture, type NotebookChange, type NotebookEntry, type NotebookSnapshot } from "@/lib/notebook";

export function useNotebook(accountId: string, connected: boolean, open: boolean) {
  const [state, setState] = useState(emptyNotebook);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const current = useRef(emptyNotebook);
  const localWrites = useRef(Promise.resolve());
  const inFlight = useRef<Promise<void> | undefined>(undefined);
  const retry = useRef(false);
  const memoryOnly = useRef(false);
  const entries = useMemo(() => notebookEntries(state), [state]);

  const commit = useCallback((change: (local: LocalNotebook) => LocalNotebook) => {
    const task = localWrites.current.then(async () => {
      let next: LocalNotebook;
      try {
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
  }, [accountId]);

  const refresh = useCallback(async () => {
    if (inFlight.current) {
      retry.current = true;
      return inFlight.current;
    }
    const run = async () => {
      do {
        retry.current = false;
        try {
          const local = await commit((cached) => cached);
          setLoading(false);
          if (!connected) {
            setError(memoryOnly.current ? "本机存储暂不可用，保持页面打开以便联网同步。" : "");
            return;
          }
          const acknowledged = new Map<string, NotebookChange>();
          let rejected = "";
          for (const change of local.pending) {
            try {
              await api("/api/notebook", change.entry ?? { id: change.id }, change.entry ? "POST" : "DELETE", accountId);
            } catch (problem) {
              if (!(problem instanceof ApiRequestError) || ![400, 404, 413].includes(problem.status)) throw problem;
              rejected = problem.message;
            }
            acknowledged.set(change.id, change);
          }
          const snapshot = await api<NotebookSnapshot>("/api/notebook", undefined, "GET", accountId);
          await commit((cached) => ({
            ...(snapshot.version >= cached.version ? snapshot : { version: cached.version, entries: cached.entries }),
            pending: cached.pending.filter((change) => {
              const sent = acknowledged.get(change.id);
              return !sent || Boolean(sent.entry) !== Boolean(change.entry);
            }),
          }));
          setError(rejected);
        } catch {
          setLoading(false);
          setError(memoryOnly.current ? "手记暂存在当前页面，连接恢复后会再次同步。" : "手记暂未同步，正在显示本机内容。");
        }
      } while (retry.current);
    };
    const task = run().finally(() => { inFlight.current = undefined; });
    inFlight.current = task;
    await task;
  }, [accountId, commit, connected]);

  // 切换连接状态时，已经开始的同步仍可落盘，下一次同步使用新的连接状态。
  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;
  useEffect(() => {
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
  }, [open, refresh]);

  async function add(capture: NotebookCapture) {
    const entry: NotebookEntry = { ...capture, id: crypto.randomUUID(), createdAt: Date.now() };
    const key = notebookSourceKey(entry);
    const next = await commit((cached) => notebookEntries(cached).some((item) => notebookSourceKey(item) === key)
      ? cached : { ...cached, pending: [...cached.pending, { id: entry.id, entry }] });
    void latestRefresh.current();
    return next.pending.some(({ id }) => id === entry.id) ? entry : undefined;
  }

  async function remove(id: string) {
    await commit((cached) => ({ ...cached, pending: [...cached.pending.filter((item) => item.id !== id), { id }] }));
    void latestRefresh.current();
  }

  return { entries, loading, error, add, remove, refresh, pendingCount: state.pending.length };
}
