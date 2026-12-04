"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { api } from "@/lib/client/client-api";
import { consultationPath, type ConsultationList, type ConsultationSummary } from "@/lib/consultation";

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
  const loaded = useRef(false);
  const syncing = useRef<Promise<void> | undefined>(undefined);
  const pendingRefresh = useRef(false);
  const paused = Boolean(suspended?.current);

  useEffect(() => {
    setItems([]);
    setError("");
    setLoading(false);
    loaded.current = false;
  }, [accountId]);

  const refresh = useCallback(async () => {
    if (ephemeral || suspended?.current || !connected) return;
    if (syncing.current) {
      pendingRefresh.current = true;
      return syncing.current;
    }
    const run = async () => {
      do {
        pendingRefresh.current = false;
        if (!loaded.current) setLoading(true);
        try {
          const result = await api<ConsultationList>(consultationPath, undefined, "GET", accountId);
          setItems(result.items);
          loaded.current = true;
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

  const latest = useRef(refresh);
  latest.current = refresh;

  useEffect(() => {
    if (!active || ephemeral || paused || !connected) return;
    void latest.current();
  }, [active, connected, ephemeral, paused]);

  const visible = deleted ? items.filter(({ target }) => !deleted.current.has(target.conversationId)) : items;
  return { items: visible, loading, error, refresh, loaded: loaded.current };
}
