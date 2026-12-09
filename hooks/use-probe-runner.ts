"use client";

import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from "react";
import type { ConversationDetail } from "@/lib/probe-events";
import type { CanvasAction, CanvasActionBatch } from "@/lib/canvas-interactions";
import type { StagedCanvasItem } from "@/lib/client/canvas-submissions";
import type { Action, Chat } from "@/lib/client/chat-state";
import type { DebugSession } from "@/lib/client/debug-probe";
import type { ModelSelection } from "@/lib/model-options";
import type { MessageQuote } from "@/lib/message-quotes";
import type { PendingComposerSend } from "@/hooks/use-canvas-staging";
import { clearPendingModel } from "@/lib/client/model-preferences";
import { replaceActiveConversation } from "@/lib/client/conversation-url";
import { api, ProbeRequestError, probeRecovery, readProbeTurn, shouldRecoverProbeError, type ProbeRecoveryPlan } from "@/lib/client/client-api";
import { playDebugProbe } from "@/lib/client/debug-probe";

export type LocalRun = {
  controller: AbortController;
  conversationId: string;
  recovery: RunRecovery;
  runId?: string;
  stopRequested?: boolean;
  stopTask?: Promise<void>;
};

export type StreamTurnPayload = {
  conversationId?: string;
  branchId?: string;
  edit?: { turnIndex: number; revision: number };
  resume?: { runId: string; retry?: true };
  message?: string;
  canvasAction?: CanvasAction | CanvasActionBatch;
  quotes?: MessageQuote[];
} & Record<string, unknown>;

export type RetryProbeSubmission = {
  turnId: number;
  priorTurnCount: number;
  payload: StreamTurnPayload;
  operationId: string;
  composerSend?: PendingComposerSend;
};

type RunRecovery = ProbeRecoveryPlan & { submission?: RetryProbeSubmission; duplicate?: boolean };

/**
 * 探针执行器：负责流式读取、切片手递手、停止运行与调试回放。
 * UI 状态由调用方注入，这里仅保留运行控制与恢复状态机需要的引用。
 */
export function useProbeRunner({
  accountId, selection, suspended,
  localRun, sending, sendVersion, detailRequest, nextTurn, viewId, deletedConversations,
  recoveryPlan, debugRun,
  dispatch, setStreaming, setAnswerSubmitting, setStopping, setRemoteRunning, setRecovering, setRetrySubmission,
  setLoadError, setAnswerError, setSidebarOpen, setCanvasDraft,
  refreshHistory, refreshQuota,
  pendingComposerSend, confirmComposerSend, cancelPendingSend,
  draft, stagedItems,
  downloadConversation, reconcile, restore,
  chat, stopState, hasReplaySession, onExplorationCreated, onForkAccepted,
}: {
  accountId: string;
  suspended?: RefObject<boolean>;
  selection?: ModelSelection;
  localRun: MutableRefObject<LocalRun | null>;
  sending: MutableRefObject<boolean>;
  sendVersion: MutableRefObject<number>;
  detailRequest: MutableRefObject<number>;
  nextTurn: MutableRefObject<number>;
  viewId: MutableRefObject<string | undefined>;
  deletedConversations: MutableRefObject<Set<string>>;
  recoveryPlan: MutableRefObject<RunRecovery | undefined>;
  debugRun: MutableRefObject<DebugSession | null>;
  dispatch: Dispatch<Action>;
  setStreaming: (streaming: boolean) => void;
  setAnswerSubmitting: (submitting: boolean) => void;
  setStopping: (stopping: boolean) => void;
  setRemoteRunning: (running: boolean) => void;
  setRecovering: (recovering: boolean) => void;
  setRetrySubmission: (submission: RetryProbeSubmission | undefined) => void;
  setLoadError: (message: string) => void;
  setAnswerError: (message: string) => void;
  setSidebarOpen: (open: boolean) => void;
  setCanvasDraft: Dispatch<SetStateAction<string>>;
  refreshHistory: () => Promise<void>;
  refreshQuota: () => void;
  pendingComposerSend: MutableRefObject<PendingComposerSend | undefined>;
  confirmComposerSend: (operationId?: string) => void;
  cancelPendingSend: (operationId: string) => void;
  draft: string;
  stagedItems: StagedCanvasItem[];
  downloadConversation: (id: string) => Promise<ConversationDetail>;
  reconcile: (id: string, silent?: boolean) => Promise<{ outcome: "stale" | "applied" | "missing" | "error"; conversation?: ConversationDetail }>;
  restore: (conversation: ConversationDetail) => void;
  chat: Chat;
  stopState: { stopping: boolean };
  hasReplaySession: () => boolean;
  onExplorationCreated: (id: string) => void;
  onForkAccepted: () => void;
}) {
  function accountApi<T>(path: string, body?: object, method?: string, options?: { signal?: AbortSignal; timeoutMs?: number }) {
    return api<T>(path, body, method, accountId, options);
  }

  async function streamTurn(id: number, payload: StreamTurnPayload, answering: boolean, remainingAttempts = 3, retry?: RetryProbeSubmission) {
    const viewAttempt = detailRequest.current;
    const operationId = retry?.operationId ?? crypto.randomUUID();
    const target = payload.conversationId ?? operationId;
    const priorTurnCount = retry?.priorTurnCount ?? (payload.conversationId
      ? chat.turns.length - Number(!answering && chat.turns.some((turn) => turn.id === id && turn.status === "running")) : 0);
    const sendingCanvas = payload.canvasAction?.type === "submit_canvas";
    const composerSend = sendingCanvas || payload.quotes?.length ? {
      draft, items: sendingCanvas ? stagedItems : [], quotes: payload.quotes ?? [], ...retry?.composerSend, conversationId: target, operationId,
    } : undefined;
    if (composerSend) pendingComposerSend.current = composerSend;
    const request: LocalRun = { controller: new AbortController(), conversationId: target,
      recovery: { conversationId: target, operationId, runId: payload.resume?.runId, remainingAttempts,
        ...(!payload.resume && { submission: { turnId: id, priorTurnCount, payload, operationId, composerSend } }) } };
    localRun.current = request;
    sending.current = true;
    recoveryPlan.current = undefined;
    setRecovering(false);
    setRetrySubmission(undefined);
    setLoadError("");
    setStreaming(true);
    setAnswerSubmitting(Boolean(payload.canvasAction));
    let started = false;
    let turnId = id;
    let recovering = false;
    let syncCanvasChanges = false;
    try {
      const end = await readProbeTurn({ ...payload, operationId, streamDetails: true }, request.controller.signal, (update) => {
        if (localRun.current !== request || deletedConversations.current.has(target)) return;
        if (update.type === "run.start") {
          request.conversationId = update.conversationId;
          request.runId = update.runId;
          request.recovery.runId = update.runId ?? request.recovery.runId;
          request.recovery.submission = undefined;
          if (request.stopRequested && update.runId) stopLocalSlice(request, update.runId);
          if (!started) {
            started = true;
            if (!payload.conversationId) onExplorationCreated(update.conversationId);
            if (composerSend) confirmComposerSend(update.operationId);
            if (update.fork && payload.message) {
              turnId = nextTurn.current = update.fork.turnIndex + 1;
              onForkAccepted();
              dispatch({ type: "submit-fork", id: turnId, message: payload.message, branchId: update.fork.branchId });
            } else if (update.message !== undefined) {
              turnId = ++nextTurn.current;
              dispatch({ type: "submit", id: turnId, message: update.message });
            }
            setAnswerSubmitting(false);
            viewId.current = update.conversationId;
            if (!payload.resume && (!answering || update.message !== undefined) && selection) clearPendingModel(update.conversationId, selection);
            if (!suspended?.current) replaceActiveConversation(update.conversationId);
            void refreshHistory();
          }
        }
        if (update.type === "run.error" && !shouldRecoverProbeError(update.error.code)) setSidebarOpen(true);
        dispatch({ type: "event", id: turnId, event: update });
      }, {
        accountId,
        shouldStop: () => Boolean(request.stopRequested),
        onInterrupt: (info) => {
          if (request.stopRequested) return;
          void fetch("/api/diagnostics", {
            method: "POST",
            keepalive: true,
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              ...(accountId && { "X-PathLab-Account": accountId }),
            },
            body: JSON.stringify({ ...info, conversationId: request.conversationId }),
          }).catch(() => {});
        },
      });
      if (end.type === "run.error" && shouldRecoverProbeError(end.error.code)) {
        throw new ProbeRequestError(end.error.code, end.error.message);
      }
      if (end.type === "run.handoff" && localRun.current === request) {
        await request.stopTask;
        if (localRun.current === request) {
          dispatch({ type: "event", id: turnId, event: { type: "run.stopped", elapsedMs: end.elapsedMs } });
        }
      }
    } catch (error) {
      if (localRun.current !== request) return;
      if (request.stopRequested) {
        await request.stopTask;
        if (localRun.current !== request) return;
      }
      const message = error instanceof ProbeRequestError ? error.message : "读取调用结果失败，请检查连接。";
      if (!started && !payload.edit && payload.message && error instanceof ProbeRequestError && error.code.startsWith("daily_quota_")) {
        const rejectedDraft = payload.message;
        setCanvasDraft((current) => current || rejectedDraft);
      }
      const recovery = probeRecovery(error, started, Boolean(payload.resume) || started || Boolean(retry));
      recovering = !request.stopRequested && Boolean(recovery);
      if (error instanceof ProbeRequestError && error.code === "conversation_changed") syncCanvasChanges = true;
      if (composerSend && !recovering && error instanceof ProbeRequestError) {
        cancelPendingSend(operationId);
        syncCanvasChanges ||= error.code.endsWith("_stale") || error.code === "conversation_busy";
      }
      if (request.stopRequested && (started || (!answering && !payload.edit))) dispatch({ type: "event", id: turnId, event: { type: "run.stopped" } });
      if (recovering) {
        request.recovery.duplicate = error instanceof ProbeRequestError && error.code === "operation_duplicate";
        recoveryPlan.current = request.recovery;
        viewId.current = target;
        if (!suspended?.current) replaceActiveConversation(target);
        dispatch({ type: "recover", conversationId: target });
        setRemoteRunning(true);
        setRecovering(true);
        setSidebarOpen(true);
        setLoadError("连接中断，正在检查能否继续本轮…");
      } else if (!request.stopRequested && (payload.resume || payload.edit)) setLoadError(message);
      else if (!request.stopRequested && answering) setAnswerError(message);
      else if (!request.stopRequested) {
        setSidebarOpen(true);
        dispatch({ type: "event", id, event: { type: "run.error", error: {
          code: "request_unconfirmed", message,
        } } });
      }
    } finally {
      if (localRun.current !== request) return;
      refreshQuota();
      localRun.current = null;
      sending.current = false;
      setStreaming(false);
      setAnswerSubmitting(false);
      setStopping(false);
      if (!recovering && !suspended?.current && (started || !payload.conversationId || request.stopRequested || syncCanvasChanges)) {
        if (!started && !payload.conversationId) {
          void downloadConversation(target).then((detail) => {
            if (viewAttempt === detailRequest.current && viewId.current === undefined && nextTurn.current === id && !sending.current) restore(detail);
          }).catch(() => {});
        } else {
          void reconcile(target, Boolean(syncCanvasChanges && !started));
        }
      }
      void refreshHistory();
    }
  }

  function resendSubmission(submission: RetryProbeSubmission) {
    const { payload, turnId } = submission;
    const waitsForStart = Boolean(payload.canvasAction || payload.quotes?.length);
    let id = turnId;
    if (!waitsForStart && !payload.edit && payload.message && !chat.turns.some((turn) => turn.id === turnId && turn.status === "running" && turn.message === payload.message)) {
      id = ++nextTurn.current;
      dispatch({ type: "submit", id, message: payload.message });
    }
    void streamTurn(id, payload, waitsForStart, undefined, submission);
  }

  async function streamDebugTurn(session: DebugSession) {
    setStreaming(true);
    try {
      await playDebugProbe(session.frames, session.controller.signal, (event) => {
        if (debugRun.current !== session) return;
        dispatch({ type: "event", id: session.turnId, event });
      });
    } finally {
      if (debugRun.current === session) {
        debugRun.current = null;
        sending.current = false;
        setStreaming(false);
        setStopping(false);
      }
    }
  }

  function stopLocalSlice(request: LocalRun, runId: string) {
    request.stopTask = accountApi("/api/probe", { conversationId: request.conversationId, runId }, "DELETE")
      .then(() => {})
      .catch((error) => {
        if (localRun.current !== request || request.runId !== runId) return;
        setStopping(false);
        setLoadError(error instanceof Error ? error.message : "停止失败，请重试。");
      });
  }

  async function stopRun() {
    if (stopState.stopping || hasReplaySession()) return;
    const debug = debugRun.current;
    if (debug) {
      setStopping(true);
      setLoadError("");
      dispatch({ type: "event", id: debug.turnId, event: { type: "run.stopped" } });
      debug.controller.abort();
      return;
    }
    const attempt = detailRequest.current;
    const request = localRun.current;
    const conversationId = request?.conversationId ?? chat.conversationId;
    if (!conversationId) return;
    recoveryPlan.current = undefined;
    setRecovering(false);
    setRetrySubmission(undefined);
    setStopping(true);
    setLoadError("");
    if (request) {
      request.stopRequested = true;
      // 新一片尚未确认时，收到 run.start 后会停止它自己的租约。
      if (request.runId) stopLocalSlice(request, request.runId);
      return;
    }
    try {
      const runId = chat.activeRunId ?? (await downloadConversation(conversationId)).activeRunId;
      if (!runId) {
        setStopping(false);
        return;
      }
      await accountApi("/api/probe", { conversationId, runId }, "DELETE");
      if (attempt !== detailRequest.current) return;
      if (viewId.current === conversationId) {
        setStopping(false);
        void reconcile(conversationId);
      }
    } catch (error) {
      if (attempt !== detailRequest.current) return;
      setStopping(false);
      setLoadError(error instanceof Error ? error.message : "停止失败，请重试。");
    }
  }

  function cancelCurrentRequests() {
    ++sendVersion.current;
    recoveryPlan.current = undefined;
    setRecovering(false);
    const request = localRun.current;
    localRun.current = null;
    request?.controller.abort();
    sending.current = false;
    setStreaming(false);
    setAnswerSubmitting(false);
    setStopping(false);
  }

  return { streamTurn, resendSubmission, streamDebugTurn, stopLocalSlice, stopRun, cancelCurrentRequests };
}
