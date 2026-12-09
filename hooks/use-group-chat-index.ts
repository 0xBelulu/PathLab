"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/client-api";
import { groupChatPath, type GroupChatListItem } from "@/lib/group-chat";
import type { ModelCatalog } from "@/lib/model-options";

type GroupChatIndex = { rooms: GroupChatListItem[]; catalog: ModelCatalog };
type Snapshot = { accountId: string; index?: GroupChatIndex; error?: string };
const recentMs = 25_000;

export function useGroupChatIndex(accountId: string, enabled: boolean, open: boolean, visible: boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const pending = useRef<{ accountId: string; controller: AbortController } | undefined>(undefined);
  const loaded = useRef<{ accountId: string; at: number } | undefined>(undefined);

  useEffect(() => () => {
    pending.current?.controller.abort();
    pending.current = undefined;
  }, [accountId, enabled]);

  const refresh = useCallback(async (reuseRecent = false) => {
    if (!enabled || pending.current?.accountId === accountId) return;
    if (reuseRecent && loaded.current?.accountId === accountId && Date.now() - loaded.current.at < recentMs) return;

    const controller = new AbortController();
    pending.current = { accountId, controller };
    setSnapshot((current) => current?.accountId === accountId && current.error ? { ...current, error: undefined } : current);
    try {
      const index = await api<GroupChatIndex>(groupChatPath, undefined, "GET", accountId, { signal: controller.signal });
      if (controller.signal.aborted) return;
      loaded.current = { accountId, at: Date.now() };
      setSnapshot({ accountId, index });
    } catch (error) {
      if (controller.signal.aborted) return;
      setSnapshot((current) => ({ accountId, index: current?.accountId === accountId ? current.index : undefined,
        error: error instanceof Error ? error.message : "暂时读不到群聊，请稍后重试。" }));
    } finally {
      if (pending.current?.controller === controller) pending.current = undefined;
    }
  }, [accountId, enabled]);

  useEffect(() => {
    if (open) void refresh(true);
  }, [open, refresh]);

  useEffect(() => {
    if (visible) void refresh(true);
  }, [visible, refresh]);

  function updateRooms(update: (rooms: GroupChatListItem[]) => GroupChatListItem[]) {
    // 已完成的写入优先于仍在返回的列表快照。
    if (pending.current?.accountId === accountId) {
      pending.current.controller.abort();
      pending.current = undefined;
    }
    setSnapshot((current) => current?.accountId === accountId && current.index
      ? { ...current, index: { ...current.index, rooms: update(current.index.rooms) } }
      : current);
  }

  const current = snapshot?.accountId === accountId ? snapshot : undefined;
  return { index: current?.index, error: current?.error, refresh, updateRooms };
}
