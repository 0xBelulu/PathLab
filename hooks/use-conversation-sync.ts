"use client";

import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from "react";
import type { ConversationDetail, ConversationPreview, ConversationStatus } from "@/lib/probe-events";
import type { Action } from "@/lib/client/chat-state";
import type { LocalRun, RetryProbeSubmission } from "@/hooks/use-probe-runner";
import type { PendingComposerSend } from "@/hooks/use-canvas-staging";
import { api, ApiRequestError, conversationPath, recoveryRunId } from "@/lib/client/client-api";
import { localConversation, saveLocalConversation } from "@/lib/client/local-history";
import { resolveRevisit, type RevisitLanding, type RevisitTarget } from "@/lib/client/experience-view";
import { isDebugConversation } from "@/lib/client/debug-probe";
import { replaceActiveConversation } from "@/lib/client/conversation-url";

export type ConversationEntry = "link" | "atlas";
export type ReconcileResult =
  | { outcome: "stale" }
  | { outcome: "applied"; conversation: ConversationDetail }
  | { outcome: "missing"; error: ApiRequestError; status: number }
  | { outcome: "error"; error: unknown; status: number | undefined };

const progressRetryDelaysMs = [1_000, 2_000, 4_000, 6_000];
const runningPollDelaysMs = [1_500, 2_500, 4_000];

/**
 * 会话同步：本机优先加载、服务端对照、聚焦刷新、运行中轮询与断线恢复。
 * 打开 / 恢复后的界面状态由调用方通过 restore 等回调承接。
 */
export function useConversationSync({
  accountId, connected, quotaNotice, suspended,
  localRun, sending, viewId, viewRevision, detailRequest, nextTurn, pendingAtlasDetail,
  recoveryPlan, deletedConversations, pendingComposerSend,
  liveConversationId, remoteRunning,
  dispatch, setLocalError, setLoadError, setRemoteRunning, setRecovering, setRetrySubmission, setStopping, setOpening, setAtlasError, setSection,
  refreshHistory, clearHistoryError, invalidateHistory, recheckConnection,
  restore, startOver, showCurrentCanvas, showAtlas, closeAtlas, exitReplay, focusMain,
  confirmComposerSend, resumeStream, cancelCurrentRequests,
}: {
  accountId: string;
  connected: boolean;
  suspended?: RefObject<boolean>;
  quotaNotice: string;
  localRun: MutableRefObject<LocalRun | null>;
  sending: MutableRefObject<boolean>;
  viewId: MutableRefObject<string | undefined>;
  viewRevision: MutableRefObject<number>;
  detailRequest: MutableRefObject<number>;
  nextTurn: MutableRefObject<number>;
  pendingAtlasDetail: MutableRefObject<number | undefined>;
  recoveryPlan: MutableRefObject<LocalRun["recovery"] | undefined>;
  deletedConversations: MutableRefObject<Set<string>>;
  pendingComposerSend: MutableRefObject<PendingComposerSend | undefined>;
  liveConversationId?: string;
  remoteRunning: boolean;
  dispatch: Dispatch<Action>;
  setLocalError: (message: string) => void;
  setLoadError: (message: string) => void;
  setRemoteRunning: (running: boolean) => void;
  setRecovering: (recovering: boolean) => void;
  setRetrySubmission: (submission: RetryProbeSubmission | undefined) => void;
  setStopping: (stopping: boolean) => void;
  setOpening: (opening: boolean) => void;
  setAtlasError: (message: string) => void;
  setSection: Dispatch<SetStateAction<"start" | "map" | "canvas">>;
  refreshHistory: () => Promise<void>;
  clearHistoryError: () => void;
  invalidateHistory: () => void;
  recheckConnection: () => void;
  restore: (conversation: ConversationDetail) => void;
  startOver: (conversationId?: string) => void;
  showCurrentCanvas: () => void;
  showAtlas: (error?: string) => void;
  closeAtlas: (focus?: boolean) => void;
  exitReplay: () => void;
  focusMain: () => void;
  confirmComposerSend: (operationId?: string) => void;
  resumeStream: (turnCount: number, conversationId: string, runId: string, remainingAttempts: number) => void;
  cancelCurrentRequests: () => void;
}) {
  const paused = Boolean(suspended?.current);
  const wasPaused = useRef(false);
  const lastFocusSyncAt = useRef(0);
  const [progressCheck, setProgressCheck] = useState(0);

  function accountApi<T>(path: string, body?: object, method?: string, options?: { signal?: AbortSignal; timeoutMs?: number }) {
    return api<T>(path, body, method, accountId, options);
  }

  async function downloadConversation(id: string, signal?: AbortSignal) {
    const { conversation } = await accountApi<{ conversation: ConversationDetail }>(conversationPath(id), undefined, "GET", { signal });
    signal?.throwIfAborted();
    if (deletedConversations.current.has(id)) throw new ApiRequestError(404, "conversation_missing", "这条对话已删除。");
    await saveLocalConversation(accountId, conversation)
      .catch(() => setLocalError("无法保存到本机，联网后仍可查看。"));
    return conversation;
  }

  async function downloadPreview(id: string) {
    const { conversation } = await accountApi<{ conversation: ConversationPreview }>(conversationPath(id) + "&preview=1");
    return conversation;
  }

  async function reconcile(id: string, silent = false, signal?: AbortSignal): Promise<ReconcileResult> {
    if (!connected || suspended?.current || isDebugConversation(id)) return { outcome: "stale" };
    const attempt = detailRequest.current;
    try {
      const conversation = await downloadConversation(id, signal);
      if (signal?.aborted || attempt !== detailRequest.current || viewId.current !== id || sending.current) return { outcome: "stale" };
      if (!silent) setLoadError("");
      applyDetail(conversation, !silent);
      return { outcome: "applied", conversation };
    } catch (error) {
      if (signal?.aborted || attempt !== detailRequest.current || viewId.current !== id || sending.current) return { outcome: "stale" };
      if (error instanceof ApiRequestError && error.status === 404) return { outcome: "missing", error, status: 404 };
      if (!silent) {
        setLoadError(error instanceof Error ? error.message : "同步失败，请重试。");
      }
      return { outcome: "error", error, status: error instanceof ApiRequestError ? error.status : undefined };
    }
  }

  function applyDetail(conversation: ConversationDetail, updateRunning = true) {
    if (isDebugConversation(conversation.id) || deletedConversations.current.has(conversation.id) ||
        viewId.current !== conversation.id || conversation.revision < viewRevision.current) return;
    viewRevision.current = conversation.revision;
    const composerSend = pendingComposerSend.current;
    if (composerSend?.conversationId === conversation.id && conversation.turns.some(({ events }) =>
      events.some((event) => event.type === "run.start" && event.operationId === composerSend.operationId))) {
      confirmComposerSend(composerSend.operationId);
    }
    dispatch({ type: "restore", detail: conversation });
    nextTurn.current = conversation.turns.length;
    if (updateRunning) setRemoteRunning(connected && conversation.status === "running");
  }

  function retryProgress(id: string) {
    if (!connected || sending.current || viewId.current !== id) return;
    setRetrySubmission(undefined);
    setRecovering(Boolean(recoveryPlan.current));
    setLoadError("正在检查本轮进度…");
    setRemoteRunning(true);
    setProgressCheck((check) => check + 1);
  }

  function offerResend(plan: LocalRun["recovery"], conversation?: ConversationDetail) {
    const submission = plan.submission;
    if (!submission) return false;
    if (conversation?.turns.some(({ events }) => events.some((event) =>
      event.type === "run.start" && event.operationId === plan.operationId))) return false;
    setRemoteRunning(false);
    setStopping(false);
    setRecovering(false);
    if (!conversation) {
      viewId.current = undefined;
      dispatch({ type: "recover" });
      replaceActiveConversation();
    }
    // 旧操作已被去重且这一轮没有落库，才换一个操作 ID。原请求的迟到副本仍会被去重。
    setRetrySubmission(plan.duplicate && conversation?.turns.length === submission.priorTurnCount ? {
      ...submission, operationId: crypto.randomUUID(), payload: { ...submission.payload, conversationId: conversation.id },
    } : submission);
    setLoadError("消息尚未确认送达，可以重新发送。");
    return true;
  }

  async function openConversation(id: string, entry: ConversationEntry, { onOpened, onError, revisit }: {
    onOpened?: () => void; onError?: (message: string) => void;
    revisit?: { target: RevisitTarget; onLand: (landing: RevisitLanding, branchId: string) => void };
  } = {}) {
    if (suspended?.current || isDebugConversation(id) || deletedConversations.current.has(id)) {
      onError?.("这条探索暂时无法打开。");
      return;
    }
    const fromAtlas = entry === "atlas";
    if (fromAtlas && liveConversationId === id && !revisit) {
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

    function present(conversation: ConversationDetail, landing?: RevisitLanding) {
      if (fromAtlas) {
        closeAtlas(false);
        startOver();
        attempt = detailRequest.current;
        setOpening(true);
        if (!landing) focusMain();
      }
      restore(conversation);
      if (landing) revisit?.onLand(landing, conversation.branchId ?? "original");
      setSection((current) => current === "map" ? current : "canvas");
      onOpened?.();
    }

    try {
      const local = await localConversation(accountId, id).catch(() => undefined);
      if (suspended?.current || attempt !== detailRequest.current || deletedConversations.current.has(id)) return;
      if (revisit) {
        // Resolve the exact branch before showing it so local/remote hydration cannot jump away
        // from the card the reader just asked to open.
        const current = () => !suspended?.current && attempt === detailRequest.current && !deletedConversations.current.has(id);
        let detail = local;
        let branchNotice = connected ? undefined : "未联网，暂时无法打开原分支，已显示本机的探索总览。";
        if (connected) {
          try {
            detail = await downloadConversation(id);
          } catch (error) {
            if (!local || (error instanceof ApiRequestError && error.status === 404)) throw error;
            branchNotice = "同步未完成，已显示本机的探索总览。";
          }
        }
        if (!current()) return;
        if (!detail) throw new Error("这条探索记录尚未保存到本机，联网后可打开。");
        const result = await resolveRevisit(detail, revisit.target, branchNotice, async (branchId, revision) => {
          const { conversation } = await accountApi<{ conversation: ConversationDetail }>("/api/conversations",
            { id, revision, branchId }, "POST");
          if (!current()) return conversation;
          await saveLocalConversation(accountId, conversation).catch(() => setLocalError("无法保存到本机，联网后仍可查看。"));
          void refreshHistory();
          return conversation;
        });
        if (!current()) return;
        setLoadError("");
        present(result.detail, result.landing);
        return;
      }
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
      if (suspended?.current || attempt !== detailRequest.current) return;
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
        (onError ?? setAtlasError)(message);
        if (missing) void refreshHistory();
      }
      else setLoadError(message);
    } finally {
      if (pendingAtlasDetail.current === attempt) pendingAtlasDetail.current = undefined;
      if (attempt === detailRequest.current) setOpening(false);
    }
  }

  useEffect(() => {
    if (paused) {
      wasPaused.current = true;
      return;
    }
    const linked = new URL(window.location.href).searchParams.get("conversation");
    const id = linked ?? (wasPaused.current && liveConversationId === viewId.current ? liveConversationId : undefined);
    wasPaused.current = false;
    if (id && connected && !sending.current && recoveryPlan.current?.conversationId === id && viewId.current === id) {
      setOpening(false);
      retryProgress(id);
    } else if (id && !sending.current && (viewId.current !== id || (connected && liveConversationId !== id))) {
      void openConversation(id, "link");
    } else {
      setOpening(false);
      if (id && connected && !sending.current) void reconcile(id);
    }
    void refreshHistory();
    function cancelPendingSync() {
      if (suspended?.current) return;
      ++detailRequest.current;
      invalidateHistory();
    }
    return cancelPendingSync;
    // 与原工作台一致：连接状态变化时重新核对地址栏中的会话。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, paused]);

  useEffect(() => {
    if (connected) return;
    const request = localRun.current;
    const plan = request && !request.stopRequested ? request.recovery : recoveryPlan.current;
    const id = request?.conversationId;
    cancelCurrentRequests();
    recoveryPlan.current = plan;
    setRecovering(Boolean(plan));
    setRemoteRunning(false);
    if (id) {
      viewId.current = id;
      dispatch({ type: "recover", conversationId: id });
      if (!suspended?.current) replaceActiveConversation(id);
    }
    if (id || (plan && viewId.current === plan.conversationId)) {
      setLoadError("当前离线，联网后会自动检查本轮进度。仍可新建或删除对话。");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  useEffect(() => {
    if (paused || !connected || !remoteRunning || !liveConversationId) return;
    const id = liveConversationId;
    const controller = new AbortController();
    const signal = controller.signal;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    let polls = 0;
    const isCurrent = () => !signal.aborted && !suspended?.current && viewId.current === id && !sending.current;

    async function update() {
      if (signal.aborted || suspended?.current) return;
      try {
        const { conversation: status } = await accountApi<{ conversation: ConversationStatus }>(
          conversationPath(id) + "&status=1", undefined, "GET", { signal, timeoutMs: 5_000 });
        if (!isCurrent()) return;
        if (status.status === "ready" || status.revision > viewRevision.current) {
          const result = await reconcile(id, true, signal);
          if (!isCurrent() || result.outcome === "stale") return;
          if (result.outcome !== "applied") throw result.error;
          if (result.conversation.status === "ready") {
            setRemoteRunning(false);
            setStopping(false);
            setRecovering(false);
            void refreshHistory();
            const plan = recoveryPlan.current;
            const resumeId = plan && recoveryRunId(result.conversation, plan);
            if (plan && !resumeId && offerResend(plan, result.conversation)) return;
            recoveryPlan.current = undefined;
            setRetrySubmission(undefined);
            if (plan && resumeId && plan.remainingAttempts > 0 && !quotaNotice) {
              resumeStream(result.conversation.turns.length, id, resumeId, plan.remainingAttempts - 1);
            } else if (resumeId && !quotaNotice) {
              setLoadError("自动恢复未完成，可从已保存的进度继续本轮。");
            } else {
              setLoadError("");
            }
            return;
          }
        }
        failures = 0;
        const plan = recoveryPlan.current;
        setLoadError(plan?.remainingAttempts
          ? "上一段运行尚未结束，正在等待自动恢复…"
          : plan ? "正在检查上一段运行的进度…" : "");
        const delayMs = runningPollDelaysMs[Math.min(polls++, runningPollDelaysMs.length - 1)];
        timer = setTimeout(update, delayMs);
      } catch (error) {
        if (!isCurrent()) return;
        if (error instanceof ApiRequestError && error.status === 404) {
          const plan = recoveryPlan.current;
          if (!plan) {
            startOver();
            setLoadError(error.message || "这条探索记录已删除，可以新建探索。");
            return;
          }
          if (plan.submission && !plan.submission.payload.conversationId && !plan.duplicate && offerResend(plan)) return;
        }
        if (error instanceof ApiRequestError && [401, 403].includes(error.status)) {
          setLoadError("登录状态已变化，正在检查连接…");
          setRemoteRunning(false);
          setStopping(false);
          setRetrySubmission(undefined);
          recheckConnection();
          return;
        }
        const retryDelay = progressRetryDelaysMs[failures++];
        if (retryDelay === undefined) {
          setRemoteRunning(false);
          setStopping(false);
          setLoadError("暂时无法确认本轮进度，可以重新同步。");
        } else {
          setLoadError("暂时无法读取进度，正在重试…");
          timer = setTimeout(update, retryDelay);
        }
      }
    }

    timer = setTimeout(update, 0);
    return () => { controller.abort(); clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, paused, remoteRunning, liveConversationId, progressCheck, quotaNotice]);

  useEffect(() => {
    function refreshOnFocus() {
      if (suspended?.current) return;
      const now = Date.now();
      if (now - lastFocusSyncAt.current < 15_000) return;
      lastFocusSyncAt.current = now;
      void refreshHistory();
      const id = viewId.current;
      if (id && !sending.current && !remoteRunning) {
        if (recoveryPlan.current?.conversationId === id) retryProgress(id);
        else void reconcile(id);
      }
    }
    if (connected && !paused) window.addEventListener("focus", refreshOnFocus);
    return () => window.removeEventListener("focus", refreshOnFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, paused, remoteRunning]);

  return { downloadConversation, downloadPreview, reconcile, applyDetail, openConversation, retryProgress };
}
