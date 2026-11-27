"use client";

import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { ConversationDetail, ConversationPreview, ConversationStatus } from "@/lib/probe-events";
import type { Action } from "@/lib/client/chat-state";
import type { LocalRun } from "@/hooks/use-probe-runner";
import type { PendingCanvasSend } from "@/hooks/use-canvas-staging";
import { api, ApiRequestError, conversationPath } from "@/lib/client/client-api";
import { localConversation, saveLocalConversation } from "@/lib/client/local-history";
import { isDebugConversation } from "@/lib/client/debug-probe";
import { replaceActiveConversation } from "@/lib/client/conversation-url";

export type ConversationEntry = "link" | "atlas";
export type ReconcileResult =
  | { outcome: "stale" }
  | { outcome: "applied"; conversation: ConversationDetail }
  | { outcome: "missing"; error: ApiRequestError; status: number }
  | { outcome: "error"; error: unknown; status: number | undefined };

const progressRetryDelaysMs = [1_500, 3_000, 6_000, 10_000, 15_000];
const runningPollDelaysMs = [2_500, 3_500, 5_000, 7_000];

/**
 * 会话同步：本机优先加载、服务端对照、聚焦刷新、运行中轮询与断线恢复。
 * 打开 / 恢复后的界面状态由调用方通过 restore 等回调承接。
 */
export function useConversationSync({
  accountId, connected, quotaNotice,
  localRun, sending, viewId, viewRevision, detailRequest, nextTurn, pendingAtlasDetail,
  pendingAutoResume, autoResumedRunId, deletedConversations, pendingCanvasSend,
  liveConversationId, remoteRunning,
  dispatch, setLocalError, setLoadError, setRemoteRunning, setStopping, setOpening, setAtlasError, setSection,
  refreshHistory, clearHistoryError, invalidateHistory,
  restore, startOver, showCurrentCanvas, showAtlas, closeAtlas, exitReplay, focusMain,
  confirmCanvasSend, resumeStream, cancelCurrentRequests,
}: {
  accountId: string;
  connected: boolean;
  quotaNotice: string;
  localRun: MutableRefObject<LocalRun | null>;
  sending: MutableRefObject<boolean>;
  viewId: MutableRefObject<string | undefined>;
  viewRevision: MutableRefObject<number>;
  detailRequest: MutableRefObject<number>;
  nextTurn: MutableRefObject<number>;
  pendingAtlasDetail: MutableRefObject<number | undefined>;
  pendingAutoResume: MutableRefObject<boolean>;
  autoResumedRunId: MutableRefObject<string | undefined>;
  deletedConversations: MutableRefObject<Set<string>>;
  pendingCanvasSend: MutableRefObject<PendingCanvasSend | undefined>;
  liveConversationId?: string;
  remoteRunning: boolean;
  dispatch: Dispatch<Action>;
  setLocalError: (message: string) => void;
  setLoadError: (message: string) => void;
  setRemoteRunning: (running: boolean) => void;
  setStopping: (stopping: boolean) => void;
  setOpening: (opening: boolean) => void;
  setAtlasError: (message: string) => void;
  setSection: Dispatch<SetStateAction<"start" | "map" | "canvas">>;
  refreshHistory: () => Promise<void>;
  clearHistoryError: () => void;
  invalidateHistory: () => void;
  restore: (conversation: ConversationDetail) => void;
  startOver: (conversationId?: string) => void;
  showCurrentCanvas: () => void;
  showAtlas: (error?: string) => void;
  closeAtlas: (focus?: boolean) => void;
  exitReplay: () => void;
  focusMain: () => void;
  confirmCanvasSend: (operationId?: string) => void;
  resumeStream: (turnCount: number, conversationId: string, runId: string) => void;
  cancelCurrentRequests: () => void;
}) {
  const lastFocusSyncAt = useRef(0);

  function accountApi<T>(path: string, body?: object, method?: string, options?: { signal?: AbortSignal; timeoutMs?: number }) {
    return api<T>(path, body, method, accountId, options);
  }

  async function downloadConversation(id: string) {
    const { conversation } = await accountApi<{ conversation: ConversationDetail }>(conversationPath(id));
    if (deletedConversations.current.has(id)) throw new ApiRequestError(404, "conversation_missing", "这条对话已删除。");
    await saveLocalConversation(accountId, conversation)
      .catch(() => setLocalError("无法保存到本机，联网后仍可查看。"));
    return conversation;
  }

  async function downloadPreview(id: string) {
    const { conversation } = await accountApi<{ conversation: ConversationPreview }>(conversationPath(id) + "&preview=1");
    return conversation;
  }

  async function reconcile(id: string, silent = false): Promise<ReconcileResult> {
    if (!connected || isDebugConversation(id)) return { outcome: "stale" };
    const attempt = detailRequest.current;
    try {
      const conversation = await downloadConversation(id);
      if (attempt !== detailRequest.current || viewId.current !== id || sending.current) return { outcome: "stale" };
      setLoadError("");
      applyDetail(conversation);
      return { outcome: "applied", conversation };
    } catch (error) {
      if (attempt !== detailRequest.current || viewId.current !== id || sending.current) return { outcome: "stale" };
      if (error instanceof ApiRequestError && error.status === 404) return { outcome: "missing", error, status: 404 };
      if (!silent) {
        setLoadError(error instanceof Error ? error.message : "同步失败，请重试。");
      }
      return { outcome: "error", error, status: error instanceof ApiRequestError ? error.status : undefined };
    }
  }

  function applyDetail(conversation: ConversationDetail) {
    if (isDebugConversation(conversation.id) || deletedConversations.current.has(conversation.id) ||
        viewId.current !== conversation.id || conversation.revision < viewRevision.current) return;
    viewRevision.current = conversation.revision;
    const canvasSend = pendingCanvasSend.current;
    if (canvasSend?.conversationId === conversation.id && conversation.turns.some(({ events }) =>
      events.some((event) => event.type === "run.start" && event.operationId === canvasSend.operationId))) {
      confirmCanvasSend(canvasSend.operationId);
    }
    dispatch({ type: "restore", detail: conversation });
    nextTurn.current = conversation.turns.length;
    setRemoteRunning(connected && conversation.status === "running");
  }

  function dropMissingConversation(message: string) {
    setLoadError(message);
    setRemoteRunning(false);
    setStopping(false);
    pendingAutoResume.current = false;
    viewId.current = undefined;
    dispatch({ type: "recover" });
    replaceActiveConversation();
    dispatch({ type: "event", id: nextTurn.current, event: { type: "run.error", error: {
      code: "request_unconfirmed", message: "消息尚未确认送达，请重试。",
    } } });
  }

  async function openConversation(id: string, entry: ConversationEntry, onOpened?: () => void) {
    if (isDebugConversation(id) || deletedConversations.current.has(id)) return;
    const fromAtlas = entry === "atlas";
    if (fromAtlas && liveConversationId === id) {
      exitReplay();
      closeAtlas(false);
      showCurrentCanvas();
      onOpened?.();
      return;
    }
    if (!fromAtlas) startOver(id);
    let attempt = ++detailRequest.current;
    if (fromAtlas) {
      pendingAtlasDetail.current = attempt;
      setAtlasError("");
    }
    setOpening(true);
    clearHistoryError();
    let hasLocal = false;

    function present(conversation: ConversationDetail) {
      if (fromAtlas) {
        closeAtlas(false);
        startOver();
        attempt = detailRequest.current;
        setOpening(true);
        focusMain();
      }
      restore(conversation);
      setSection((current) => current === "map" ? current : "canvas");
      onOpened?.();
    }

    try {
      const local = await localConversation(accountId, id).catch(() => undefined);
      if (attempt !== detailRequest.current || deletedConversations.current.has(id)) return;
      if (local) {
        hasLocal = true;
        setLoadError("");
        present(local);
      }
      if (!connected) {
        if (!local) throw new Error("这条探索记录尚未保存到本机，联网后可打开。");
        return;
      }
      const conversation = await downloadConversation(id);
      if (attempt !== detailRequest.current) return;
      setLoadError("");
      if (hasLocal) applyDetail(conversation);
      else present(conversation);
    } catch (error) {
      if (attempt !== detailRequest.current) return;
      const missing = error instanceof ApiRequestError && error.status === 404;
      if (hasLocal && missing) startOver();
      const message = hasLocal && !missing
        ? "同步失败，正在显示本机已保存的历史。"
        : error instanceof Error ? error.message : "无法打开这条探索记录。";
      if (fromAtlas && missing && hasLocal) showAtlas(message);
      else if (fromAtlas && !hasLocal) {
        setAtlasError(message);
        if (missing) void refreshHistory();
      }
      else setLoadError(message);
    } finally {
      if (pendingAtlasDetail.current === attempt) pendingAtlasDetail.current = undefined;
      if (attempt === detailRequest.current) setOpening(false);
    }
  }

  useEffect(() => {
    const id = new URL(window.location.href).searchParams.get("conversation");
    if (id && !sending.current && (viewId.current !== id || (connected && liveConversationId !== id))) {
      void openConversation(id, "link");
    } else {
      setOpening(false);
      if (id && connected && !sending.current) void reconcile(id);
    }
    void refreshHistory();
    return () => { ++detailRequest.current; invalidateHistory(); };
    // 与原工作台一致：连接状态变化时重新核对地址栏中的会话。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  useEffect(() => {
    if (connected) return;
    const id = localRun.current?.conversationId;
    cancelCurrentRequests();
    setRemoteRunning(false);
    if (id) {
      viewId.current = id;
      dispatch({ type: "recover", conversationId: id });
      replaceActiveConversation(id);
      setLoadError("当前离线，联网后可同步已保存的进度。仍可新建或删除对话。");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  useEffect(() => {
    if (!connected || !remoteRunning || !liveConversationId) return;
    const id = liveConversationId;
    let ignore = false;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    let polls = 0;

    async function update() {
      try {
        const { conversation: status } = await accountApi<{ conversation: ConversationStatus }>(conversationPath(id) + "&status=1");
        if (ignore || viewId.current !== id) return;
        failures = 0;
        if (status.status === "running") {
          if (status.revision > viewRevision.current) {
            const synced = await reconcile(id, true);
            if (ignore || viewId.current !== id || synced.outcome === "stale") return;
          }
          const delayMs = runningPollDelaysMs[Math.min(polls++, runningPollDelaysMs.length - 1)];
          timer = setTimeout(update, delayMs);
          return;
        }
      } catch (error) {
        if (ignore || viewId.current !== id) return;
        if (error instanceof ApiRequestError && error.status === 404) {
          dropMissingConversation(error.message || "这条探索记录已删除。");
          return;
        }
        if (error instanceof ApiRequestError && [401, 403].includes(error.status)) {
          setLoadError(error.message || "登录状态已变化，请重新打开工作台。");
          setRemoteRunning(false);
          setStopping(false);
          pendingAutoResume.current = false;
          return;
        }
        const retryDelay = progressRetryDelaysMs[failures++];
        if (retryDelay === undefined) {
          setRemoteRunning(false);
          setStopping(false);
          pendingAutoResume.current = false;
          setLoadError("同步进度失败，运行状态暂未确认。可以重新同步或删除对话。");
        } else {
          setLoadError("连接中断，正在找回已保存的进度…");
          timer = setTimeout(update, retryDelay);
        }
        return;
      }

      const result = await reconcile(id, true);
      if (ignore || viewId.current !== id || result.outcome === "stale") return;
      if (result.outcome === "applied") {
        failures = 0;
        if (result.conversation.status === "running") {
          const delayMs = runningPollDelaysMs[Math.min(polls++, runningPollDelaysMs.length - 1)];
          timer = setTimeout(update, delayMs);
        } else {
          setRemoteRunning(false);
          setStopping(false);
          void refreshHistory();
          const resumeId = result.conversation.resumableRunId;
          if (pendingAutoResume.current && resumeId && autoResumedRunId.current !== resumeId && !quotaNotice && !sending.current) {
            pendingAutoResume.current = false;
            autoResumedRunId.current = resumeId;
            setLoadError("正在自动恢复连接…");
            resumeStream(Math.max(1, result.conversation.turns.length), id, resumeId);
          } else {
            pendingAutoResume.current = false;
          }
        }
        return;
      }
      if (result.outcome === "missing") {
        dropMissingConversation(result.error instanceof Error ? result.error.message : "这条探索记录已删除。");
        return;
      }
      if (result.status !== undefined && [401, 403].includes(result.status)) {
        setLoadError(result.error instanceof Error ? result.error.message : "登录状态已变化，请重新打开工作台。");
        setRemoteRunning(false);
        setStopping(false);
        pendingAutoResume.current = false;
        return;
      }
      const retryDelay = progressRetryDelaysMs[failures++];
      if (retryDelay === undefined) {
        setRemoteRunning(false);
        setStopping(false);
        pendingAutoResume.current = false;
        setLoadError("同步进度失败，运行状态暂未确认。可以重新同步或删除对话。");
      } else {
        setLoadError("连接中断，正在找回已保存的进度…");
        timer = setTimeout(update, retryDelay);
      }
    }

    timer = setTimeout(update, 1300);
    return () => { ignore = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, remoteRunning, liveConversationId]);

  useEffect(() => {
    function refreshOnFocus() {
      const now = Date.now();
      if (now - lastFocusSyncAt.current < 15_000) return;
      lastFocusSyncAt.current = now;
      void refreshHistory();
      const id = viewId.current;
      if (id && !sending.current && !remoteRunning) void reconcile(id);
    }
    if (connected) window.addEventListener("focus", refreshOnFocus);
    return () => window.removeEventListener("focus", refreshOnFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, remoteRunning]);

  return { downloadConversation, downloadPreview, reconcile, applyDetail, openConversation };
}
