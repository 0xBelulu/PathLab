"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { api } from "@/lib/client/client-api";
import { consultationPath, type ConsultationList, type ConsultationSummary } from "@/lib/consultation";

const recentMs = 5_000;

/** 读取并刷新当前账号已发起过的作者请教记录。 */
export function useConsultations(accountId: string, connected: boolean, active: boolean, {
  ephemeral, suspended, deleted,
}: {
  ephemeral?: boolean;
  suspended?: RefObject<boolean>;
  deleted?: RefObject<ReadonlySet<string>>;
}) {
  const [items, setItems] = useState<ConsultationSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const loadedAt = useRef<number | undefined>(undefined);
  const syncing = useRef<Promise<void> | undefined>(undefined);
  const pendingRefresh = useRef(false);
  const canRead = connected && !ephemeral && !suspended?.current;

  useEffect(() => {
    setItems([]);
    setError("");
    setLoading(false);
    loadedAt.current = undefined;
  }, [accountId]);

  const refresh = useCallback(async (reuseRecent = false) => {
    if (ephemeral || suspended?.current || !connected) return;
    if (syncing.current) {
      if (!reuseRecent) pendingRefresh.current = true;
      return syncing.current;
    }
    if (reuseRecent && loadedAt.current !== undefined && Date.now() - loadedAt.current < recentMs) return;
    const run = async () => {
      do {
        pendingRefresh.current = false;
        if (loadedAt.current === undefined) {
          setLoading(true);
          setError("");
        }
        try {
          const result = await api<ConsultationList>(consultationPath, undefined, "GET", accountId);
          setItems(result.items);
          loadedAt.current = Date.now();
          setError("");
        } catch {
          setError("写信记录暂未读取，请稍后重试。");
        } finally {
          setLoading(false);
        }
      } while (pendingRefresh.current && !suspended?.current && connected);
    };
    const task = run().finally(() => { syncing.current = undefined; });
    syncing.current = task;
    return task;
  }, [accountId, connected, ephemeral, suspended]);

  useEffect(() => {
    if (active && canRead) void refresh(true);
  }, [active, canRead, refresh]);

  const visible = deleted ? items.filter(({ target }) => !deleted.current.has(target.conversationId)) : items;
  const loaded = loadedAt.current !== undefined;
  const awaitingFirstRead = active && !loaded && !error;
  return {
    items: visible, loading: canRead && (loading || awaitingFirstRead), error, refresh, loaded,
    preload: () => { if (loadedAt.current === undefined) void refresh(true); },
  };
}
