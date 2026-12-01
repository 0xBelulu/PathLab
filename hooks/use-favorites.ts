"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { api, ApiRequestError } from "@/lib/client/client-api";
import { changeLocalFavorites, emptyFavorites, favoriteEntries, type LocalFavorites } from "@/lib/client/local-history";
import { favoriteSourceKey, type FavoriteCapture, type FavoriteChange, type FavoriteEntry, type FavoritesSnapshot } from "@/lib/favorites";

export function useFavorites(accountId: string, connected: boolean, open: boolean, {
  ephemeral = false, suspended,
}: { ephemeral?: boolean; suspended?: RefObject<boolean> } = {}) {
  const paused = Boolean(suspended?.current);
  const [state, setState] = useState(emptyFavorites);
  const [loading, setLoading] = useState(!ephemeral);
  const [error, setError] = useState("");
  const current = useRef(state);
  const localWrites = useRef(Promise.resolve());
  const inFlight = useRef<Promise<void> | undefined>(undefined);
  const retry = useRef(false);
  const memoryOnly = useRef(false);
  const entries = useMemo(() => favoriteEntries(state), [state]);

  const commit = useCallback((change: (local: LocalFavorites) => LocalFavorites) => {
    const task = localWrites.current.then(async () => {
      let next: LocalFavorites;
      if (ephemeral) next = change(current.current);
      else try {
        next = await changeLocalFavorites(accountId, (cached) => {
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
          const acknowledged = new Map<string, FavoriteChange>();
          let rejected = "";
          for (const change of local.pending) {
            if (suspended?.current) return;
            try {
              await api("/api/favorites", change.entry ?? { id: change.id }, change.entry ? "POST" : "DELETE", accountId);
            } catch (problem) {
              if (!(problem instanceof ApiRequestError) || ![400, 404, 413].includes(problem.status)) throw problem;
              rejected = problem.message;
            }
            acknowledged.set(change.id, change);
          }
          if (suspended?.current) return;
          const snapshot = await api<FavoritesSnapshot>("/api/favorites", undefined, "GET", accountId);
          await commit((cached) => ({
            ...(snapshot.version >= cached.version ? snapshot : cached),
            pending: cached.pending.filter((change) => {
              const sent = acknowledged.get(change.id);
              return !sent || Boolean(sent.entry) !== Boolean(change.entry);
            }),
          }));
          setLoading(false);
          setError(rejected);
        } catch {
          setLoading(false);
          setError(memoryOnly.current ? "收藏暂存在当前页面，连接恢复后会再次同步。" : "收藏暂未同步，正在显示本机内容。");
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

  async function add(capture: FavoriteCapture) {
    const entry: FavoriteEntry = { ...capture, id: crypto.randomUUID(), createdAt: Date.now() };
    const key = favoriteSourceKey(entry);
    const next = await commit((cached) => {
      if (favoriteEntries(cached).some((item) => favoriteSourceKey(item) === key)) return cached;
      return { ...cached, pending: [...cached.pending, { id: entry.id, entry }] };
    });
    void latestRefresh.current();
    return next.pending.some(({ id }) => id === entry.id) ? entry : undefined;
  }

  async function remove(id: string) {
    await commit((cached) => ({ ...cached, pending: [...cached.pending.filter((item) => item.id !== id), { id }] }));
    void latestRefresh.current();
  }

  return {
    entries, loading, error, add, remove, refresh,
    pendingCount: ephemeral ? 0 : state.pending.length,
  };
}
