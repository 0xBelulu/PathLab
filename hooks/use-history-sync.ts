"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject, type RefObject } from "react";
import type { ConversationSummary } from "@/lib/probe-events";
import { api, ApiRequestError } from "@/lib/client/client-api";
import {
  confirmConversationDeletion, deleteLocalConversation, localManifest, saveManifest, type HistoryManifest,
} from "@/lib/client/local-history";
import { isDebugConversation } from "@/lib/client/debug-probe";

export type HistorySync = {
  historyItems: ConversationSummary[];
  historyError: string;
  localError: string;
  setLocalError: (message: string) => void;
  deletionNotice: string;
  historyLoading: boolean;
  historyLoaded: boolean;
  historyReady: boolean;
  deletedConversations: MutableRefObject<Set<string>>;
  refreshHistory: () => Promise<void>;
  renameConversation: (id: string, title: string) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  clearHistoryError: () => void;
  invalidateHistory: () => void;
};

/**
 * 负责探索记录清单与删除队列：读取服务端/本机清单、离线暂存删除请求、
 * 联网后补发。deletedConversations 供所有会话同步路径共用。
 */
export function useHistorySync({
  accountId, connected, suspended, isCurrentConversation, onStartOver, onReconcile, onRename, onClearPendingModel,
}: {
  accountId: string;
  connected: boolean;
  suspended?: RefObject<boolean>;
  isCurrentConversation: (id: string) => boolean;
  onStartOver: () => void;
  onReconcile: (id: string) => Promise<unknown>;
  onRename: (conversation: ConversationSummary) => void;
  onClearPendingModel: (id: string) => void;
}): HistorySync {
  const [historyItems, setHistoryItems] = useState<ConversationSummary[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [localError, setLocalError] = useState("");
  const [deletionNotice, setDeletionNotice] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  // 地图空态只等首次读取，旧地图位置迁移仍等云端清单就绪。
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyReady, setHistoryReady] = useState(false);
  const deletedConversations = useRef(new Set<string>());
  const queuedDeletions = useRef(new Set<string>());
  const deletionSync = useRef<Promise<void> | null>(null);
  const historyRequest = useRef(0);

  function accountApi<T>(path: string, body?: object, method?: string) {
    return api<T>(path, body, method, accountId);
  }

  const flushDeletions = useCallback(async () => {
    if (!connected || suspended?.current) return;
    if (deletionSync.current) return deletionSync.current;
    const sync = async () => {
      const cached = await localManifest(accountId).catch(() => undefined);
      for (const id of cached?.pendingDeletes ?? []) queuedDeletions.current.add(id);
      for (const id of queuedDeletions.current) {
        if (suspended?.current) return;
        try {
          await accountApi("/api/conversations", { id }, "DELETE");
        } catch (error) {
          if (!(error instanceof ApiRequestError) || error.status !== 404) {
            setDeletionNotice("已从本机移除，服务端删除尚未确认，联网后会继续同步。");
            continue;
          }
        }
        queuedDeletions.current.delete(id);
        setLocalError((previous) => previous.startsWith("删除请求暂存在") ? "" : previous);
        await confirmConversationDeletion(accountId, id).catch(() => setLocalError("本机删除状态尚未保存，联网后会重新核对。"));
      }
      if (!queuedDeletions.current.size) setDeletionNotice("");
    };
    const task = sync().finally(() => { deletionSync.current = null; });
    deletionSync.current = task;
    return task;
  }, [accountId, connected, suspended]);

  const refreshHistory = useCallback(async () => {
    if (suspended?.current) return;
    const request = ++historyRequest.current;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const cached = await localManifest(accountId).catch(() => undefined);
      for (const id of cached?.removed ?? []) deletedConversations.current.add(id);
      if (cached && request === historyRequest.current) setHistoryItems(cached.conversations.filter(({ id }) => !deletedConversations.current.has(id)));
      if (!connected) {
        if (request === historyRequest.current) {
          setHistoryLoaded(true);
          setHistoryReady(false);
        }
        return;
      }
      if (suspended?.current) return;
      await flushDeletions();
      if (suspended?.current) return;
      const data = await accountApi<HistoryManifest>("/api/conversations");
      const manifest = await saveManifest(accountId, data).catch(() => {
        setLocalError("无法保存到本机，联网后仍可查看。");
        return data;
      });
      if (request === historyRequest.current) {
        setHistoryItems(manifest.conversations.filter(({ id }) => !deletedConversations.current.has(id)));
        setHistoryLoaded(true);
        setHistoryReady(true);
      }
    } catch (error) {
      if (request === historyRequest.current) {
        setHistoryError("同步失败，正在显示本机已保存的历史。");
      }
    } finally {
      if (request === historyRequest.current) setHistoryLoading(false);
    }
  }, [accountId, connected, flushDeletions, suspended]);

  const renameConversation = useCallback(async (id: string, newTitle: string) => {
    if (isDebugConversation(id)) return;
    const { conversation } = await accountApi<{ conversation: ConversationSummary }>("/api/conversations", { id, title: newTitle }, "PATCH");
    onRename(conversation);
    setHistoryItems((items) => items.map((item) => item.id === id ? { ...item, ...conversation } : item)
      .sort((a, b) => b.updatedAt - a.updatedAt));
    await Promise.all([onReconcile(id), refreshHistory()]);
  }, [accountId, onRename, onReconcile, refreshHistory]);

  const deleteConversation = useCallback(async (id: string) => {
    if (isDebugConversation(id)) return;
    deletedConversations.current.add(id);
    queuedDeletions.current.add(id);
    ++historyRequest.current;
    onClearPendingModel(id);
    setHistoryItems((items) => items.filter((item) => item.id !== id));
    if (isCurrentConversation(id)) onStartOver();
    void deleteLocalConversation(accountId, id).catch(() => {
      setLocalError("删除请求暂存在当前页面，本机存储恢复后可保存。请保持页面打开至同步完成。");
    }).then(() => flushDeletions()).then(() => refreshHistory());
  }, [accountId, isCurrentConversation, flushDeletions, onClearPendingModel, onStartOver, refreshHistory]);

  const invalidateHistory = useCallback(() => { ++historyRequest.current; }, []);

  const clearHistoryError = useCallback(() => setHistoryError(""), []);

  useEffect(() => () => { ++historyRequest.current; }, []);

  return { historyItems, historyError, localError, setLocalError, deletionNotice, historyLoading, historyLoaded, historyReady, deletedConversations,
    refreshHistory, renameConversation, deleteConversation, clearHistoryError, invalidateHistory };
}
