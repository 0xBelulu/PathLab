"use client";

import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import type { ConversationDetail, ConversationPreview, ConversationStatus } from "@/lib/probe-events";
import { newExplorationTitle } from "@/lib/experiences";
import { concreteSelection, configuredSelection, type ModelCatalog, type ModelSelection } from "@/lib/model-options";
import { HistoryPanel } from "@/components/workbench/history-panel";
import { clearPendingModel, pendingModel, preferredModel, rememberModel } from "@/lib/client/model-preferences";
import { api, ApiRequestError, conversationPath, ProbeRequestError, probeRecovery, readProbeTurn } from "@/lib/client/client-api";
import { localConversation, saveLocalConversation } from "@/lib/client/local-history";
import { ReplayControls } from "@/components/replay/replay-controls";
import { modelThought, type ModelCall } from "@/lib/client/call-utils";
import { Icon } from "@/components/ui/icons";
import { TutorialNote } from "@/components/ui/tutorial-note";
import { AgentStatus } from "@/components/agent/trace-inspector";
import { ExperienceGallery } from "@/components/experiences/experience-gallery";
import { ExplorationAtlas } from "@/components/atlas/exploration-atlas";
import { WorkspaceTabs } from "@/components/workbench/workspace-tabs";
import { CanvasShareDialog, CanvasShareManager } from "@/components/shares/share-dialog";
import { useReplay, type SidebarView } from "@/hooks/use-replay";
import { useHistorySync } from "@/hooks/use-history-sync";
import {
  applyReplayStep, experienceActivity, reduceChat, turnCanvasQuestions, visibleDraftPaths,
  type Chat, type ReplayView, type Turn,
} from "@/lib/client/chat-state";
export { applyReplayStep };
import { ModelDraftRows, modelDraftActivity } from "@/components/agent/model-call";
import { WorkspaceSidebar } from "@/components/workbench/workspace-sidebar";
import type { ExperienceCollection } from "@/lib/experiences";
import {
  confirmsContinuation, emptyQuestionDraft, questionDraftKey, type CanvasAction, type CanvasActionBatch,
  type CanvasQuestion, type QuestionDraft,
} from "@/lib/canvas-interactions";
import { previewCanvasAction, type StagedCanvasItem } from "@/lib/client/canvas-submissions";
import { ConversationQuestion } from "@/components/canvas/conversation-question";
import { CanvasSubmissionCard } from "@/components/canvas/canvas-submission";
import { completedModelCalls, contextTokens, summarizeModelUsage } from "@/lib/client/usage-stats";
import { createDebugSession, debugEnabled, isDebugConversation, playDebugProbe, type DebugSession } from "@/lib/client/debug-probe";
import { runFirstSendTransition } from "@/lib/client/motion";
import { DebugPanel } from "@/components/agent/debug-panel";
import { InlineCall } from "@/components/workbench/inline-call";
import { AssistantMessage, ConversationProcess } from "@/components/workbench/conversation-body";
import { ComposerPanel } from "@/components/workbench/composer-panel";
import { QuotaIndicator } from "@/components/workbench/daily-quota";
import { useDailyQuota } from "@/hooks/use-daily-quota";
import { quotaBusy, quotaExhausted } from "@/lib/daily-quota";
import { examples } from "@/lib/client/examples";

type ConversationEntry = "link" | "atlas";
type LocalRun = { controller: AbortController; conversationId: string; runId?: string; stopRequested?: boolean; stopTask?: Promise<void> };
type PendingCanvasSend = { conversationId: string; operationId: string; draft: string; items: StagedCanvasItem[] };
type Tutorial =
  | { step: "send"; reasoningTouched?: boolean }
  | { step: "canvas"; turnId?: number; id?: string; page?: "read" | "map" }
  | { step: "map" | "done"; id: string };
const progressRetryDelaysMs = [1_500, 3_000, 6_000, 10_000, 15_000];
const runningPollDelaysMs = [2_500, 3_500, 5_000, 7_000];

function replaceActiveConversation(id?: string) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("conversation", id);
  else url.searchParams.delete("conversation");
  window.history.replaceState(null, "", url);
}

export function Workbench({ modelCatalog, zhihuReady, accountId, accountName, connected, checkingConnection, connectionError, sessionExpired, onReconnect, cacheError, onLogout }: {
  modelCatalog: ModelCatalog; zhihuReady: boolean; accountId: string; accountName?: string; connected: boolean;
  checkingConnection: boolean; connectionError: string; sessionExpired: boolean; onReconnect: () => void;
  cacheError: string; onLogout: () => void;
}) {
  const { quota, refreshQuota } = useDailyQuota(accountId, connected);
  const quotaNotice = quota?.status === "exhausted" ? quotaExhausted : quota?.status === "busy" ? quotaBusy : "";
  const configuredModel = modelCatalog.models.find(({ id }) => id === modelCatalog.defaultId) ?? modelCatalog.models[0];
  const [liveChat, dispatch] = useReducer(reduceChat, { turns: [] });

  const replayToggle = useRef<HTMLButtonElement>(null);
  const replayControl = useRef<HTMLButtonElement>(null);
  const [homeDraft, setHomeDraft] = useState("");
  const [canvasDraft, setCanvasDraft] = useState("");
  const [letterEntering, setLetterEntering] = useState(false);
  const [selection, setSelection] = useState(() => configuredModel ? configuredSelection(configuredModel) : undefined);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const browserSelection = useRef<ModelSelection | undefined>(selection);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyClosing, setHistoryClosing] = useState(false);
  const [sharePanel, setSharePanel] = useState<{ type: "manage" } | { type: "publish"; id: string }>();
  const [section, setSection] = useState<"start" | "map" | "canvas">("start");
  const [canvasView, setCanvasView] = useState<"overview" | "group" | "detail">("overview");
  const [tutorial, setTutorial] = useState<Tutorial>();
  const [tutorialPrompt, setTutorialPrompt] = useState(false);
  const tutorialKey = `pathlab:tutorial:${accountId}`;
  const atlasOpen = section === "map";
  const activeTab = section === "start" || section === "map" ? section : undefined;
  const [atlasError, setAtlasError] = useState("");
  const [opening, setOpening] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [answerError, setAnswerError] = useState("");
  const [activeInteraction, setActiveInteraction] = useState<string>();
  const [streaming, setStreaming] = useState(false);
  const [debugMode, setDebugMode] = useState(false);
  const [motionSlow, setMotionSlow] = useState(false);
  const [answerSubmitting, setAnswerSubmitting] = useState(false);
  const [questionDrafts, setQuestionDrafts] = useState<Record<string, QuestionDraft>>({});
  const [stagedItems, setStagedItems] = useState<StagedCanvasItem[]>([]);
  const pendingCanvasSend = useRef<PendingCanvasSend | undefined>(undefined);
  const [stopping, setStopping] = useState(false);
  const [remoteRunning, setRemoteRunning] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarView, setSidebarView] = useState<SidebarView>("conversation");
  const agentStatusOpen = sidebarView === "agent";
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const workspaceMain = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const conversationTabRef = useRef<HTMLButtonElement>(null);
  const agentTabRef = useRef<HTMLButtonElement>(null);
  const manageRecords = useRef<HTMLButtonElement>(null);
  const startNav = useRef<HTMLButtonElement>(null);
  const atlasHeading = useRef<HTMLHeadingElement>(null);
  const conversationToggle = useRef<HTMLButtonElement>(null);
  const conversationCollapse = useRef<HTMLButtonElement>(null);
  const detailRequest = useRef(0);
  const pendingAtlasDetail = useRef<number | undefined>(undefined);
  const viewId = useRef<string | undefined>(undefined);
  const viewRevision = useRef(-1);
  const nextTurn = useRef(0);
  const sending = useRef(false);
  const sendVersion = useRef(0);
  const localRun = useRef<LocalRun | null>(null);
  const pendingAutoResume = useRef(false);
  const autoResumedRunId = useRef<string | undefined>(undefined);
  const lastFocusSyncAt = useRef(0);
  const debugRun = useRef<DebugSession | null>(null);
  const lastDebugMessage = useRef("");
  const follow = useRef(true);
  const replayUi = useRef({ open: false, view: "conversation" as SidebarView });
  replayUi.current = { open: sidebarOpen, view: sidebarView };
  const busyRef = useRef(false);
  const chatIdRef = useRef<string | undefined>(undefined);
  const history = useHistorySync({
    accountId, connected,
    isCurrentConversation: (id) => chatIdRef.current === id || viewId.current === id || localRun.current?.conversationId === id,
    onStartOver: () => startOver(),
    onReconcile: (id) => reconcile(id),
    onRename: (conversation) => dispatch({ type: "rename", conversation }),
    onClearPendingModel: (id) => clearPendingModel(id),
  });
  const { historyItems, historyError, localError, setLocalError, deletionNotice, historyLoading,
    deletedConversations, refreshHistory, renameConversation, deleteConversation, clearHistoryError,
    invalidateHistory } = history;
  const playback = useReplay({
    connected, accountId, conversationId: liveChat.conversationId, hasReplay: liveChat.hasReplay,
    isBusy: () => busyRef.current, getSidebar: () => replayUi.current,
    sending, viewId, viewRevision, deletedConversations, follow,
    setHistoryOpen, setSidebarView, setSidebarOpen, replayToggle, replayControl,
  });
  const chat = playback.view?.chat ?? liveChat;
  chatIdRef.current = chat.conversationId;
  const latest = chat.turns.at(-1);
  const answeredInConversation = useMemo(() => new Set(chat.turns.flatMap(({ canvasSubmission }) =>
    canvasSubmission?.type === "question" ? [canvasSubmission.id]
      : canvasSubmission?.type === "questions" ? canvasSubmission.answers.map(({ id }) => id)
      : canvasSubmission?.type === "batch" ? canvasSubmission.items.filter(({ type }) => type === "question").map(({ id }) => id)
      : [])), [chat.turns]);
  const visibleStreaming = playback.view ? Boolean(playback.view.streaming) : streaming;
  const activeModel = visibleStreaming && latest?.status === "running"
    ? latest.entries.findLast((entry): entry is ModelCall => entry.kind === "model" && !entry.interrupted && entry.durationMs === undefined)
    : undefined;
  const preparingTool = activeModel?.streamPhase === "tool_arguments";
  const liveDrafts = preparingTool || activeModel?.streamPhase === "finishing" ? activeModel?.drafts : undefined;
  const draftActivity = liveDrafts ? modelDraftActivity(liveDrafts) : undefined;
  const isThinking = Boolean(activeModel?.streamedThought && !activeModel.streamPhase);
  const pending = visibleStreaming || (!playback.view && remoteRunning);
  // 缓存派生草稿路径，侧栏等无关状态变化时不重算；流事件仍会触发（chat 引用变化）。
  const draftPaths = useMemo(() => (pending ? visibleDraftPaths(chat) : undefined), [pending, chat]);
  const { modelUsage, lastContext } = useMemo(() => {
    const calls = chat.turns.flatMap(completedModelCalls);
    const latestRequest = calls.findLast((call) => contextTokens(call) !== undefined);
    return {
      modelUsage: summarizeModelUsage(calls),
      lastContext: latestRequest && contextTokens(latestRequest),
    };
  }, [chat.turns]);
  const experiences = chat.experiences;
  const canStop = playback.view ? visibleStreaming : (debugMode || connected) && (streaming || remoteRunning || Boolean(liveChat.activeRunId));
  const visibleStopping = playback.view ? playback.view.stopping : stopping;
  const hasCanvas = Boolean(playback.view || latest || chat.conversationId);
  const inResearch = section !== "start" && hasCanvas;
  const readOnly = inResearch && Boolean(playback.view || playback.loading);
  const draft = inResearch ? canvasDraft : homeDraft;
  const setDraft = inResearch ? setCanvasDraft : setHomeDraft;
  const model = modelCatalog.models.find(({ id }) => id === selection?.modelId);
  const reasoningOptions = model?.reasoningLevels.length ? model : undefined;
  const reasoningLevel = selection?.reasoningLevel ?? null;
  const invalidReasoning = reasoningLevel !== null && !model?.reasoningLevels.some(({ id }) => id === reasoningLevel);
  const debugConversation = isDebugConversation(chat.conversationId);
  const debugFirstSend = debugMode && (!inResearch || !chat.conversationId);
  const canSend = !readOnly && preferencesReady && Boolean(model) && !invalidReasoning
    && (debugMode ? debugFirstSend : connected && !quotaNotice);
  const selectionLocked = readOnly || !preferencesReady || opening || pending;
  const busy = pending || opening;
  const canStage = inResearch && !readOnly && !debugMode && !busy && Boolean(chat.conversationId);
  const liveExperiences = liveChat.experiences;
  const unavailableItems = useMemo(() => new Set(stagedItems.flatMap(({ action }) =>
    previewCanvasAction(liveExperiences, action) ? [] : [action.id])), [liveExperiences, stagedItems]);
  busyRef.current = busy;
  const sendBlockedReason = readOnly ? "" : debugMode && !debugFirstSend
    ? "调试模式只模拟首轮发送，点左下角「重播」再看一次。"
    : !connected && !debugFirstSend
      ? checkingConnection ? "正在确认连接和登录状态，确认后即可发送。" : connectionError || "连接尚未确认，请重新连接后发送。"
      : quotaNotice && !debugFirstSend ? quotaNotice
      : !preferencesReady ? "正在读取模型偏好…"
        : !model ? modelCatalog.error ?? (modelCatalog.models.length ? "请选择一个可用模型后发送。" : "模型尚未配置。")
          : invalidReasoning ? "原来的思考档位已不可用，请选择新的档位。"
            : opening ? "正在打开对话，请稍候。" : "";
  const composerNotice = readOnly ? "" : sendBlockedReason || (debugFirstSend ? "" : connectionError);
  const historyConversationId = isDebugConversation(liveChat.conversationId) ? undefined
    : liveChat.conversationId ?? localRun.current?.conversationId;
  const historyItem = historyItems.find(({ id }) => id === historyConversationId);
  const activeTutorialCanvas = section === "canvas" && !playback.view && tutorial?.step === "canvas" &&
    (tutorial.id ? tutorial.id === liveChat.conversationId : tutorial.turnId === latest?.id) ? tutorial : undefined;
  const tutorialMapId = activeTutorialCanvas && !busy && !debugConversation ? liveChat.conversationId : undefined;
  const tutorialHasCards = Boolean(experiences && (experiences.groups.length || experiences.questions?.length ||
    experiences.thoughts?.length || experiences.experiments?.length || experiences.continuations?.length));
  const tutorialHasGroups = Boolean(experiences?.groups.length);
  const canvasActivity = pending && latest?.status === "running"
    ? draftActivity ?? experienceActivity(latest.entries, activeModel) : undefined;
  const tutorialSend = section === "start" && tutorial?.step === "send" ? tutorial : undefined;
  const recommendedReasoning = reasoningOptions?.reasoningLevels.find(({ id }) => id === "high");
  const inviteToTutorial = section === "start" && tutorialPrompt && !tutorial && connected && !debugMode &&
    !opening && !historyLoading && !historyError && !historyItems.length && !hasCanvas && !homeDraft.trim();
  const titleInfo = liveChat.titleInfo;
  const explorationTitle = titleInfo && (!historyItem || titleInfo.revision >= historyItem.revision)
    ? titleInfo.title : historyItem?.title ?? newExplorationTitle;
  // 渲染期间直接取 Date.now() 会让每次渲染产生不同时间；改为按会话切换缓存一次。
  const liveHistoryStamp = useMemo(() => Date.now(), [historyConversationId]);
  let historyView = historyItems;
  if (historyItem && historyItem.title !== explorationTitle) {
    historyView = historyItems.map((item) => item === historyItem ? { ...item, title: explorationTitle } : item);
  } else if (!historyItem && historyConversationId && liveChat.turns.length > 0 && !deletedConversations.current.has(historyConversationId)) {
    historyView = [{ id: historyConversationId, title: explorationTitle, updatedAt: liveHistoryStamp,
      revision: titleInfo?.revision ?? 0, status: streaming || remoteRunning ? "running" : "ready" }, ...historyItems];
  }

  // 信纸动画不只在首次挂载时播放：每次回到「开始」页都重新触发，
  // 而不是依赖 workbench 重新挂载。
  const previousSection = useRef<typeof section | undefined>(undefined);
  useLayoutEffect(() => {
    const previous = previousSection.current;
    previousSection.current = section;
    if (section !== "start") {
      setLetterEntering(false);
      return;
    }
    if (previous === "start") return;
    // 首次进入且链接直接指向某条对话时，首页只是过渡，不播信纸动画。
    if (previous === undefined && new URLSearchParams(window.location.search).has("conversation")) return;
    if (window.matchMedia("(prefers-reduced-motion: no-preference)").matches) setLetterEntering(true);
  }, [section]);

  useEffect(() => {
    setDebugMode(debugEnabled());
  }, []);

  useEffect(() => {
    try { setTutorialPrompt(localStorage.getItem(tutorialKey) === null); }
    catch { setTutorialPrompt(true); }
  }, [tutorialKey]);

  useEffect(() => {
    const root = document.documentElement;
    if (motionSlow) root.dataset.motionSlow = "";
    else delete root.dataset.motionSlow;
    return () => { delete root.dataset.motionSlow; };
  }, [motionSlow]);

  useEffect(() => {
    const saved = preferredModel();
    if (saved) {
      const resolved = concreteSelection(saved, modelCatalog.models);
      browserSelection.current = resolved;
      setSelection(resolved);
      if (resolved.reasoningLevel !== saved.reasoningLevel) rememberModel(resolved);
    } else if (browserSelection.current) {
      rememberModel(browserSelection.current);
    }
    setPreferencesReady(true);
  }, [modelCatalog]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!sidebarOpen || agentStatusOpen || !container) return;
    if (follow.current) container.scrollTop = container.scrollHeight;
  }, [chat.turns, sidebarOpen, agentStatusOpen]);

  useEffect(() => {
    const id = new URL(window.location.href).searchParams.get("conversation");
    if (id && !sending.current && (viewId.current !== id || (connected && liveChat.conversationId !== id))) {
      void openConversation(id, "link");
    } else {
      setOpening(false);
      if (id && connected && !sending.current) void reconcile(id);
    }
    void refreshHistory();
    return () => { ++detailRequest.current; invalidateHistory(); };
  }, [connected]);

  useEffect(() => () => {

    const request = localRun.current;
    localRun.current = null;
    request?.controller.abort();
    const debug = debugRun.current;
    debugRun.current = null;
    debug?.controller.abort();
  }, []);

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
  }, [connected]);

  useEffect(() => {
    if (!connected || !remoteRunning || !liveChat.conversationId) return;
    const id = liveChat.conversationId;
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
          setLoadError(error.message || "这条探索记录已删除。");
          setRemoteRunning(false);
          setStopping(false);
          pendingAutoResume.current = false;
          viewId.current = undefined;
          dispatch({ type: "recover" });
          replaceActiveConversation();
          dispatch({ type: "event", id: nextTurn.current, event: { type: "run.error", error: {
            code: "request_unconfirmed", message: "消息尚未确认送达，请重试。",
          } } });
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
            void streamTurn(Math.max(1, result.conversation.turns.length), {
              conversationId: id, resume: { runId: resumeId },
            }, false, true);
          } else {
            pendingAutoResume.current = false;
          }
        }
        return;
      }
      if (result.outcome === "missing") {
        setLoadError(result.error instanceof Error ? result.error.message : "这条探索记录已删除。");
        setRemoteRunning(false);
        setStopping(false);
        pendingAutoResume.current = false;
        viewId.current = undefined;
        dispatch({ type: "recover" });
        replaceActiveConversation();
        dispatch({ type: "event", id: nextTurn.current, event: { type: "run.error", error: {
          code: "request_unconfirmed", message: "消息尚未确认送达，请重试。",
        } } });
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
  }, [connected, remoteRunning, liveChat.conversationId]);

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
  }, [connected, remoteRunning]);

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

  async function reconcile(id: string, silent = false) {
    if (!connected || isDebugConversation(id)) return { outcome: "stale" as const };
    const attempt = detailRequest.current;
    try {
      const conversation = await downloadConversation(id);
      if (attempt !== detailRequest.current || viewId.current !== id || sending.current) return { outcome: "stale" as const };
      setLoadError("");
      applyDetail(conversation);
      return { outcome: "applied" as const, conversation };
    } catch (error) {
      if (attempt !== detailRequest.current || viewId.current !== id || sending.current) return { outcome: "stale" as const };
      if (error instanceof ApiRequestError && error.status === 404) return { outcome: "missing" as const, error, status: 404 };
      if (!silent) {
        setLoadError(error instanceof Error ? error.message : "同步失败，请重试。");
      }
      return { outcome: "error" as const, error, status: error instanceof ApiRequestError ? error.status : undefined };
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

  function restore(conversation: ConversationDetail) {
    viewId.current = conversation.id;
    viewRevision.current = -1;
    applyDetail(conversation);
    const saved = pendingModel(conversation.id) ?? conversation.modelSelection ?? browserSelection.current;
    setSelection(saved && concreteSelection(saved, modelCatalog.models));
    setStopping(false);
    setSidebarOpen(conversation.status === "running" || !window.matchMedia("(max-width: 850px)").matches);
    setCanvasDraft("");
    setAnswerError("");
    setActiveInteraction(undefined);
    setSidebarView("conversation");
    follow.current = true;
    replaceActiveConversation(conversation.id);
  }

  function closeHistory() {
    if (historyClosing) return;
    setHistoryClosing(true);
  }

  function finishHistoryClose() {
    setHistoryClosing(false);
    setHistoryOpen(false);
    cancelAtlasOpening();
    window.requestAnimationFrame(() => manageRecords.current?.focus());
  }

  function cancelAtlasOpening() {
    if (pendingAtlasDetail.current === detailRequest.current) {
      ++detailRequest.current;
      setOpening(false);
    }
    pendingAtlasDetail.current = undefined;
  }

  function closeAtlas(focus = true) {
    cancelAtlasOpening();
    setHistoryOpen(false);
    setSection("start");
    if (focus) startNav.current?.focus();
  }

  function showStart() {
    setSidebarView("conversation");
    setTutorial((current) => current?.step === "done" ? undefined : current);
    closeAtlas();
  }

  function showCurrentCanvas() {
    setSection("canvas");
    window.requestAnimationFrame(() => workspaceMain.current?.focus());
  }

  function showAtlas(error = "") {
    setHistoryOpen(false);
    setAtlasError(error);
    setSection("map");
    void refreshHistory();
    window.requestAnimationFrame(() => atlasHeading.current?.focus());
  }

  async function openConversation(id: string, entry: ConversationEntry, onOpened?: () => void) {
    if (isDebugConversation(id) || deletedConversations.current.has(id)) return;
    const fromAtlas = entry === "atlas";
    if (fromAtlas && liveChat.conversationId === id) {
      playback.exit(false);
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
        window.requestAnimationFrame(() => workspaceMain.current?.focus());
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

  function cancelCurrentRequests() {
    ++sendVersion.current;
    pendingAutoResume.current = false;
    const request = localRun.current;
    localRun.current = null;
    request?.controller.abort();
    sending.current = false;
    setStreaming(false);
    setAnswerSubmitting(false);
    setStopping(false);
  }

  async function streamTurn(id: number, payload: { conversationId?: string; resume?: { runId: string }; message?: string;
    canvasAction?: CanvasAction | CanvasActionBatch } & Record<string, unknown>,
    answering: boolean, autoRecovery = false) {
    const viewAttempt = detailRequest.current;
    const operationId = crypto.randomUUID();
    const target = payload.conversationId ?? operationId;
    const sendingCanvas = payload.canvasAction?.type === "submit_canvas";
    if (sendingCanvas) pendingCanvasSend.current = { conversationId: target, operationId, draft: canvasDraft, items: stagedItems };
    const request: LocalRun = { controller: new AbortController(), conversationId: target };
    localRun.current = request;
    sending.current = true;
    setStreaming(true);
    setAnswerSubmitting(answering);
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
          if (request.stopRequested && update.runId) stopLocalSlice(request, update.runId);
          if (!started) {
            started = true;
            if (sendingCanvas) confirmCanvasSend(update.operationId);
            if (update.message) {
              turnId = ++nextTurn.current;
              dispatch({ type: "submit", id: turnId, message: update.message });
            }
            setAnswerSubmitting(false);
            if (!payload.conversationId) setTutorial((current) =>
              current?.step === "canvas" && current.turnId === id
                ? { ...current, id: update.conversationId } : current);
            viewId.current = update.conversationId;
            if (!payload.resume && (!answering || update.message) && selection) clearPendingModel(update.conversationId, selection);
            replaceActiveConversation(update.conversationId);
            void refreshHistory();
          }
        }
        if (update.type === "run.error") setSidebarOpen(true);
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
            body: JSON.stringify({ ...info, runId: info.runId ?? request.runId, conversationId: request.conversationId }),
          }).catch(() => {});
        },
      });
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
      if (!started && payload.message && error instanceof ProbeRequestError && error.code.startsWith("daily_quota_")) {
        const rejectedDraft = payload.message;
        setCanvasDraft((current) => current || rejectedDraft);
      }
      const recovery = probeRecovery(error, started, Boolean(payload.resume) || started);
      recovering = !request.stopRequested && Boolean(recovery);
      if (sendingCanvas && !recovering && error instanceof ProbeRequestError) {
        if (pendingCanvasSend.current?.operationId === operationId) pendingCanvasSend.current = undefined;
        syncCanvasChanges = error.code.endsWith("_stale") || error.code === "conversation_busy";
      }
      if (request.stopRequested && (started || !answering)) dispatch({ type: "event", id: turnId, event: { type: "run.stopped" } });
      if (recovering) {
        pendingAutoResume.current = !autoRecovery && started && !quotaNotice && connected;
        viewId.current = target;
        replaceActiveConversation(target);
        dispatch({ type: "recover", conversationId: target });
        setRemoteRunning(true);
        setLoadError(recovery === "sync" ? "正在同步本轮进度…" : "连接中断，正在找回已保存的进度…");
      } else if (!request.stopRequested && payload.resume) setLoadError(message);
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
      if (!recovering && (started || !payload.conversationId || request.stopRequested || syncCanvasChanges)) {
        if (!started && !payload.conversationId) {
          void downloadConversation(target).then((detail) => {
            if (viewAttempt === detailRequest.current && viewId.current === undefined && nextTurn.current === id && !sending.current) restore(detail);
          }).catch(() => {});
        } else {
          void reconcile(target);
        }
      }
      void refreshHistory();
    }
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
    if (stopping || playback.session.current) return;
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
    setStopping(true);
    setLoadError("");
    if (request) {
      pendingAutoResume.current = false;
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

  async function startTurn(message: string, clearDraft?: () => void, newConversation = false) {
    if (!message || !model || !canSend || playback.session.current || sending.current || remoteRunning || opening) return;
    const version = ++sendVersion.current;
    const id = ++nextTurn.current;
    const conversationId = newConversation ? undefined : chat.conversationId;
    const firstSend = newConversation || (!conversationId && chat.turns.length === 0);
    const session = debugMode && firstSend ? createDebugSession(message, model.name, id) : undefined;
    if (session) {
      debugRun.current = session;
      lastDebugMessage.current = message;
    }
    sending.current = true;
    const update = () => {
      if (version !== sendVersion.current) return;
      clearDraft?.();
      follow.current = true;
      setLetterEntering(false);
      setLoadError("");
      setSidebarView("conversation");
      setSidebarOpen(Boolean(conversationId) || !window.matchMedia("(max-width: 850px)").matches);
      setSection((current) => current === "map" ? current : "canvas");
      if (tutorialSend) setTutorial((current) => current === tutorialSend ? { step: "canvas", turnId: id } : current);
      else if (!firstSend) setTutorial((current) => current?.step === "canvas" ? { ...current, page: "read" } : current);
      setStreaming(true);
      dispatch({ type: "submit", id, message });
      if (session) {
        dispatch({ type: "event", id, event: session.start });
        dispatch({ type: "event", id, event: session.initial });
      }
    };
    try {
      if (firstSend) await runFirstSendTransition(update);
      else update();
    } catch {
      if (version !== sendVersion.current) return;
      sending.current = false;
      setStreaming(false);
      if (session && debugRun.current === session) debugRun.current = null;
      return;
    }
    if (version !== sendVersion.current) return;
    if (session) {
      await streamDebugTurn(session);
      return;
    }
    await streamTurn(id, {
      message, conversationId, modelId: model.id, reasoningLevel: reasoningLevel ?? undefined,
      ...(!conversationId && { mode: "experiences" }),
    }, false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!canSend || busy || sending.current || playback.session.current) return;
    if (inResearch && stagedItems.length) {
      if (!latest || !chat.conversationId || unavailableItems.size) return;
      setActiveInteraction(undefined);
      setAnswerError("");
      setLoadError("");
      setTutorial((current) => current?.step === "canvas" ? { ...current, page: "read" } : current);
      follow.current = true;
      const actions = stagedItems.map(({ action }) => action);
      void streamTurn(latest.id, { conversationId: chat.conversationId,
        canvasAction: { type: "submit_canvas", actions, ...(message && { message }) },
        modelId: model?.id, reasoningLevel: reasoningLevel ?? undefined }, true);
      return;
    }
    if (!message) return;
    if (!inResearch && hasCanvas) {
      if (tutorial?.step === "canvas") setTutorial(undefined);
      startOver();
      setSelection(selection);
      void startTurn(message, () => setHomeDraft(""), true);
      return;
    }
    const continuation = experiences?.continuations?.findLast(({ response }) => response === undefined);
    if (continuation && confirmsContinuation(message)) {
      setDraft("");
      submitCanvasAction({ type: "continue_exploration", id: continuation.id, version: continuation.version });
      return;
    }
    void startTurn(message, () => setDraft(""));
  }

  function startAtlasTopic(question: string) {
    flushSync(() => {
      closeAtlas(false);
      startOver();
      setHomeDraft(question);
    });
    // Reuse the composer after the new conversation and its model selection are rendered.
    inputRef.current?.focus();
    inputRef.current?.form?.requestSubmit();
  }

  function collapseSidebar() {
    if (!inResearch) {
      setSidebarView("conversation");
      setSidebarOpen(false);
      return;
    }
    setSidebarOpen(false);
    window.requestAnimationFrame(() => conversationToggle.current?.focus());
  }

  function submitCanvasAction(action: CanvasAction) {
    if (debugMode || playback.session.current || !chat.conversationId || !latest || !connected || busy || sending.current || !canSend) return;
    setTutorial((current) => current?.step === "canvas" ? { ...current, page: "read" } : current);
    setActiveInteraction(action.id);
    setAnswerError("");
    follow.current = true;
    setSidebarView("conversation");
    setSidebarOpen(true);
    void streamTurn(latest.id, { conversationId: chat.conversationId, canvasAction: action,
      modelId: model?.id, reasoningLevel: reasoningLevel ?? undefined }, true);
  }

  function resumeTurn() {
    if (debugMode || playback.session.current || readOnly || !latest || !chat.conversationId || !chat.resumableRunId ||
        !connected || quotaNotice || busy || sending.current) return;
    ++detailRequest.current;
    setLoadError("");
    follow.current = true;
    void streamTurn(latest.id, { conversationId: chat.conversationId, resume: { runId: chat.resumableRunId } }, false);
  }

  function questionDraftFor(question: CanvasQuestion) {
    return questionDrafts[questionDraftKey(question)] ?? emptyQuestionDraft;
  }

  function stagedActionFor(card: Pick<CanvasQuestion, "id" | "version">) {
    if (!readOnly) return stagedItems.find(({ action }) => action.id === card.id && action.version === card.version)?.action;
  }

  function stagedQuestionAnswerFor(question: CanvasQuestion) {
    const staged = stagedActionFor(question);
    return staged?.type === "answer" ? staged.answer ?? undefined : undefined;
  }

  function stageCanvasAction(action: CanvasAction) {
    if (!canStage || sending.current || playback.session.current) return;
    const preview = previewCanvasAction(liveExperiences, action);
    if (!preview) return;
    const staged = { action, preview };
    setStagedItems((previous) => previous.some((item) => item.action.id === action.id)
      ? previous.map((item) => item.action.id === action.id ? staged : item) : [...previous, staged]);
    setAnswerError("");
    setSidebarView("conversation");
    if (!window.matchMedia("(max-width: 850px)").matches) setSidebarOpen(true);
  }

  function removeStagedItem(id: string) {
    if (busy || sending.current || playback.session.current) return;
    setStagedItems((previous) => previous.filter(({ action }) => action.id !== id));
    setAnswerError("");
  }

  function confirmCanvasSend(operationId?: string) {
    const sent = pendingCanvasSend.current;
    if (!sent || sent.operationId !== operationId) return;
    pendingCanvasSend.current = undefined;
    setStagedItems((previous) => previous.filter((item) => !sent.items.includes(item)));
    setCanvasDraft((current) => current === sent.draft ? "" : current);
    setAnswerError("");
  }

  function updateQuestionDraft(question: CanvasQuestion, next: QuestionDraft) {
    setQuestionDrafts((previous) => {
      const key = questionDraftKey(question);
      const entries = Object.entries(previous).filter(([existing]) => existing !== key);
      entries.push([key, next]);
      // 草稿只增不减会随长会话累积，仅保留最近的草稿。
      return Object.fromEntries(entries.slice(-50));
    });
  }

  function startOver(conversationId?: string) {
    const debug = debugRun.current;
    debugRun.current = null;
    debug?.controller.abort();
    playback.exit(false);
    cancelCurrentRequests();
    ++detailRequest.current;
    viewId.current = conversationId;
    viewRevision.current = -1;
    setOpening(false);
    dispatch({ type: "reset" });
    replaceActiveConversation(conversationId);
    setSelection(browserSelection.current);
    setRemoteRunning(false);
    setStopping(false);
    setSidebarOpen(false);
    setLoadError("");
    setAnswerError("");
    setQuestionDrafts({});
    setStagedItems([]);
    pendingCanvasSend.current = undefined;
    setActiveInteraction(undefined);
    setSidebarView("conversation");
    setCanvasDraft("");
    setCanvasView("overview");
    setSection((current) => current === "map" ? current : "start");
    setLetterEntering(false);
    nextTurn.current = 0;
    follow.current = true;
  }

  function changeSelection(next: ModelSelection) {
    if (selectionLocked || sending.current) return;
    setSelection(next);
    browserSelection.current = next;
    rememberModel(next, inResearch && !debugConversation ? chat.conversationId : undefined);
  }

  function saveTutorialPreference(value: "dismissed" | "completed") {
    setTutorialPrompt(false);
    try { localStorage.setItem(tutorialKey, value); }
    catch { /* The preference still applies in this tab. */ }
  }

  function closeTutorial() {
    setTutorial(undefined);
  }

  function beginTutorial(retryDraft?: string) {
    if (tutorialPrompt) saveTutorialPreference("dismissed");
    setTutorial({ step: "send" });
    if (section !== "start") showStart();
    setHomeDraft((current) => current.trim() ? current : retryDraft || examples[0].draft);
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }

  function showTutorialMap() {
    if (tutorialMapId) setTutorial({ step: "map", id: tutorialMapId });
    showAtlas();
  }

  function openAtlasPlace(id: string) {
    const current = tutorial;
    void openConversation(id, "atlas", () => {
      if (!current) return;
      if (current.step === "map" && current.id === id) saveTutorialPreference("completed");
      if (current.step === "map" || current.step === "done") {
        setTutorial((active) => active === current ? undefined : active);
      }
    });
  }

  const startTutorialNote = inviteToTutorial
    ? <TutorialNote placement="start" badge="导览" title="花 1 分钟，带你走一遍？" collapsible={false}
      onClose={() => saveTutorialPreference("dismissed")}
      actions={<>
        <button type="button" className="tutorial-action" onClick={() => beginTutorial()}>
          带我走一遍<Icon name="arrow" size={15} className="arrow-nudge" />
        </button>
        <button type="button" className="tutorial-action quiet" onClick={() => saveTutorialPreference("dismissed")}>不用了</button>
      </>}>
      <p>写下一个问题，看看别人的真实经历，再把这次探索留在地图上。</p>
    </TutorialNote>
    : tutorialSend && !opening && <TutorialNote placement="start" step={1} title="发出第一个问题" onClose={closeTutorial}>
      <p>{!draft.trim()
        ? "在信纸上写下你想弄明白的事，点击右下角红色按钮发出。"
        : reasoningOptions && reasoningOptions.reasoningLevels.length > 1
          ? recommendedReasoning
            ? "我先替你填了一个例题，可以直接修改。右侧「思考强度」可按需调高（推荐「高」），准备好就点发送。"
            : "我先替你填了一个例题，可以直接修改。也可以按需调整「思考强度」，准备好就点发送。"
          : "我先替你填了一个例题，可以直接修改。准备好后，点击右下角发送按钮。"}</p>
    </TutorialNote>;

  const canvasStepFailed = Boolean(!pending && !tutorialHasCards && (latest?.status === "error" || latest?.status === "stopped"));
  const canvasStepPage = activeTutorialCanvas?.page === "map" && tutorialMapId ? "map" : "read";
  const canvasTutorialNote = activeTutorialCanvas && (pending
    ? <TutorialNote placement="canvas" step={2}
      title={tutorialHasCards ? "画布正在陆续铺开" : canvasActivity || "Agent 正在探索"}
      onClose={closeTutorial}>
      <p>{tutorialHasCards
        ? "部分内容已经放上来了，可以先浏览一下；在「探索对话」里也能看到 Agent 的实时思路。"
        : "稍等片刻，结果会陆续铺在画布上；打开「探索对话」可以看到 Agent 是怎么搜索和思考的。"}</p>
    </TutorialNote>
    : canvasStepFailed
      ? <TutorialNote placement="canvas" step={2} title="这次没能顺利铺开结果" onClose={closeTutorial}
        actions={<button type="button" className="tutorial-action" onClick={() => beginTutorial(liveChat.turns[0]?.message)}>回到开始再试</button>}>
        <p>可以在「探索对话」里看看原因或继续追问，也可以回到开始换个问法再试。</p>
      </TutorialNote>
      : canvasStepPage === "map"
        ? <TutorialNote placement="canvas" step={2} page={{ current: 2, total: 2 }} pageKey="map"
          title="接下来，去地图看看" onClose={closeTutorial}
          actions={<>
            <button type="button" className="tutorial-action" onClick={showTutorialMap}>
              去地图看看<Icon name="arrow" size={15} className="arrow-nudge" />
            </button>
            <button type="button" className="tutorial-action quiet" onClick={() => setTutorial((current) =>
              current === activeTutorialCanvas ? { ...current, page: "read" } : current)}>返回</button>
          </>}>
          <p>每次探索都会自动留在「地图」上，方便以后随时找回。点击「去地图看看」或顶部「地图」，看看刚才的问题落在了哪里。</p>
        </TutorialNote>
        : <TutorialNote placement="canvas" step={2} page={tutorialMapId ? { current: 1, total: 2 } : undefined} pageKey="read"
          title={!tutorialHasCards ? "这一轮已经回复完毕" : canvasView === "detail" ? "慢慢读一读这段经历" : canvasView === "group" ? "挑一位当事人进去看看" : "画布已经铺好了"}
          onClose={closeTutorial}
          actions={tutorialMapId
            ? <button type="button" className="tutorial-action" onClick={() => setTutorial((current) =>
              current === activeTutorialCanvas ? { ...current, page: "map" } : current)}>好的</button>
            : <button type="button" className="tutorial-action" onClick={() => beginTutorial()}>回到开始</button>}>
          <p>{!tutorialHasCards
            ? "可以在「探索对话」里读一读回复，或者继续补充条件追问。"
            : canvasView === "detail"
              ? "每篇背后都是真实的知乎分享，底部还能点开原链接。读完后随时可以返回画布。"
              : canvasView === "group"
                ? "悬停或长按明信片能先看摘要，点进去是完整故事。"
                : tutorialHasGroups
                  ? "先随便读一读：经历卡可以点进去看别人的故事，念头、问题和小实验能在卡片上直接互动，也能在「探索对话」继续追问。"
                  : "先读一读画布上的卡片——可以直接在卡片上选方向或做实验，也能在「探索对话」里继续追问。"}</p>
        </TutorialNote>);

  function restartDebug() {
    const message = lastDebugMessage.current || examples[0].draft;
    startOver();
    setHomeDraft(message);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }

  function openAgentStatus() {
    setLetterEntering(false);
    setSidebarView("agent");
    setSidebarOpen(true);
  }

  const replay = playback.player;
  const shareableCanvasId = section === "canvas" && !readOnly && !debugConversation ? liveChat.conversationId : undefined;
  return (
    <div className={inResearch ? "workbench canvas-workbench experience-workbench" : "workbench"} onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      if (historyOpen) closeHistory();
      else if (atlasOpen) showStart();
      else if (sidebarOpen) collapseSidebar();
      else if (readOnly) playback.exit();
    }}>
      <header className="workbench-header" inert={historyOpen}>
        <div className="workspace-nav">
          <a className="wordmark" href="/" aria-label="PathLab 首页">PathLab<span>.</span></a>
          <span className="wordmark-cn">路径实验室</span>
          <span className="header-divider" aria-hidden="true" />
          <WorkspaceTabs
            active={activeTab}
            startRef={startNav}
            guideMap={Boolean(tutorialMapId && !pending && canvasStepPage === "map")}
            onSelect={(next) => { if (next === "start") showStart(); else showTutorialMap(); }}
            onManageShares={() => setSharePanel({ type: "manage" })}
            onTutorial={() => beginTutorial()} />
        </div>
        <div className="top-actions">
          {(inResearch || atlasOpen) && <button className="toolbar-button new-chat" type="button" onClick={() => {
            closeTutorial();
            closeAtlas(false);
            startOver();
            setHomeDraft("");
            window.requestAnimationFrame(() => inputRef.current?.focus());
          }}
            aria-label="新建探索" title="新建探索">
            <Icon name="new" size={15} /> <span>新建探索</span>
          </button>}
          {!connected && <span className="offline-label" role="status">{checkingConnection ? "正在连接" : sessionExpired ? "登录已失效" : "连接未确认"}</span>}
          <QuotaIndicator quota={quota} connected={connected} accountName={accountName}
            onOpen={refreshQuota} onLogout={() => { playback.exit(false); onLogout(); }} />
        </div>
      </header>
      <div className="workbench-layout">
        {historyOpen && <button type="button" className={historyClosing ? "drawer-scrim is-closing" : "drawer-scrim"} tabIndex={-1} aria-label="关闭记录管理" onClick={closeHistory} />}
        {atlasOpen && <ExplorationAtlas items={historyItems} accountId={accountId} headingRef={atlasHeading} loading={historyLoading}
          opening={opening} error={atlasError || historyError} offline={!connected}
          onLoadDetail={downloadPreview} onRename={renameConversation} onDelete={deleteConversation}
          onShare={(id) => setSharePanel({ type: "publish", id })}
          manageRef={manageRecords} managing={historyOpen} onManage={() => {
            setAtlasError("");
            setHistoryClosing(false);
            setHistoryOpen(true);
            void refreshHistory();
          }}
          onOpen={openAtlasPlace} onTopic={startAtlasTopic}
          tutorial={tutorial?.step === "map" || tutorial?.step === "done"
            ? {
                id: tutorial.id,
                done: tutorial.step === "done",
                onInspect: () => {
                  saveTutorialPreference("completed");
                  setTutorial((current) => current?.step === "map" && current.id === tutorial.id
                    ? { step: "done", id: tutorial.id } : current);
                },
                onComplete: () => {
                  saveTutorialPreference("completed");
                  closeTutorial();
                },
                onClose: closeTutorial,
                onRefresh: () => { void refreshHistory(); },
              }
            : undefined} />}
        <main className="workbench-main" id="workbench-main" ref={workspaceMain} tabIndex={-1} hidden={atlasOpen} aria-busy={busy}>
          {inResearch && <div className="experience-pane">
            <ExperienceGallery key={playback.view ? "replay-" + playback.view.pass : "live"}
              collection={experiences ?? { query: chat.turns[0]?.message ?? "", revision: 0, groups: [], items: [], order: [] }}
              title={playback.view ? chat.titleInfo?.title ?? newExplorationTitle : explorationTitle}
              draftPaths={draftPaths}
              draftFallbacks={chat.canvasDrafts?.kinds}
              draftedTitles={chat.draftedTitles}
              snapshot={playback.view?.seekSnapshot} paused={playback.view?.status === "paused"}
              activity={canvasActivity}
              finished={!atlasOpen && !pending && latest?.status === "done"}
              failed={latest?.status === "error" || latest?.status === "stopped"}
              canStage={canStage}
              activeInteraction={playback.view ? playback.view.answer?.interactionId : activeInteraction}
              interactionError={playback.view ? "" : answerError} submitting={playback.view ? Boolean(playback.view.answer) : answerSubmitting}
              questionDraft={questionDraftFor} onQuestionDraft={updateQuestionDraft}
              stagedActionFor={stagedActionFor} onStage={stageCanvasAction} onUnstage={removeStagedItem}
              onViewChange={setCanvasView}
              overviewAction={shareableCanvasId && <button type="button" className="paper-action canvas-share-button"
                aria-haspopup="dialog" disabled={!connected || opening} title={!connected ? "联网后可分享探索" : undefined}
                onClick={() => setSharePanel({ type: "publish", id: shareableCanvasId })}>
                <Icon name="share" size={14} /><span>分享探索</span>
              </button>} />
            {(liveChat.hasReplay || playback.view) && <ReplayControls
              session={playback.view && replay ? { player: replay, status: playback.view.status } : undefined}
              entryRef={replayToggle} playButtonRef={replayControl} loading={playback.loading} disabled={busy}
              error={playback.error} onOpen={() => { void playback.open(); }} onExit={() => playback.exit()} />}
            {canvasTutorialNote}
          </div>}
          {inResearch && <aside className="conversation-rail" aria-label="已收起的侧栏"
            data-collapsed={sidebarOpen ? "true" : undefined}
            inert={sidebarOpen} aria-hidden={sidebarOpen || undefined}>
            <button type="button" ref={conversationToggle} aria-controls="research-conversation" aria-expanded={false}
              aria-label={!readOnly && stagedItems.length ? `展开侧栏，${stagedItems.length} 项暂存内容` : "展开侧栏"} onClick={() => {
                setSidebarOpen(true);
                window.requestAnimationFrame(() => conversationCollapse.current?.focus());
              }}>
              <span className="conversation-rail-chevron"><Icon name="chevron" size={15} /></span>
              <span>{agentStatusOpen ? "Agent 状态" : "探索对话"}</span>
              {!readOnly && stagedItems.length > 0 && <small className="rail-answer-count" aria-hidden="true">{stagedItems.length}</small>}
            </button>
          </aside>}
          <WorkspaceSidebar isSidebar={inResearch || agentStatusOpen} hidden={inResearch && !sidebarOpen}>
          {(inResearch || agentStatusOpen) && <header className="panel-heading workspace-sidebar-heading">
            <div className="sidebar-view-tabs" role="tablist" aria-label="侧栏视图" onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
              event.preventDefault();
              const next: SidebarView = event.key === "Home" ? "conversation"
                : event.key === "End" ? "agent"
                  : agentStatusOpen ? "conversation" : "agent";
              if (next === "conversation") {
                setSidebarView("conversation");
                conversationTabRef.current?.focus();
              } else {
                openAgentStatus();
                agentTabRef.current?.focus();
              }
            }}>
              <button type="button" role="tab" ref={conversationTabRef} id="sidebar-tab-conversation"
                className="sidebar-view-tab" aria-selected={!agentStatusOpen} aria-controls="research-conversation"
                tabIndex={!agentStatusOpen ? 0 : -1}
                onClick={() => setSidebarView("conversation")}>
                探索对话
              </button>
              <button type="button" role="tab" ref={agentTabRef} id="sidebar-tab-agent"
                className="sidebar-view-tab" aria-selected={agentStatusOpen} aria-controls="agent-status-panel"
                tabIndex={agentStatusOpen ? 0 : -1}
                onClick={() => openAgentStatus()}>
                Agent 状态
              </button>
            </div>
            <div className="workspace-sidebar-actions">
              <button type="button" className="icon-button sidebar-collapse" ref={conversationCollapse}
                aria-label={inResearch ? "收起侧栏" : "关闭 Agent 状态"} aria-expanded
                aria-controls={agentStatusOpen ? "agent-status-panel" : "research-conversation"}
                onClick={collapseSidebar}><Icon name="chevron" size={17} /></button>
            </div>
          </header>}
          <section className={inResearch ? "conversation canvas-conversation" : "conversation is-empty"}
            id="research-conversation" aria-label="研究对话" hidden={agentStatusOpen}>
          <div className="conversation-scroll" ref={scrollRef} onScroll={(event) => {
            const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
            follow.current = scrollHeight - scrollTop - clientHeight < 72;
          }}>
            <div className="conversation-content">
              {(inResearch ? chat.turns : []).map((turn, turnIndex) => {
                const turnNumber = playback.view ? turn.id : turnIndex + 1;
                const visibleEntries = turn.entries.filter((entry) => entry.kind === "assistant" || !entry.interrupted);
                const last = visibleEntries.at(-1);
                const reply = turn.status === "done" && last?.kind === "assistant" ? last : undefined;
                const process = reply ? visibleEntries.slice(0, -1) : visibleEntries;
                const canvasQuestions = turnCanvasQuestions(process);
                const ended = turn.status !== "running";
                const showSummary = ended && process.some((entry) => entry.kind !== "model" || entry.error || modelThought(entry));
                const entries = process.map((entry, index) => {
                  if (entry.kind === "assistant") return <AssistantMessage key={`${entry.id}-${index}`} text={entry.text}
                    streaming={turn === latest && entry.id === activeModel?.id && (!activeModel.streamPhase || activeModel.streamPhase === "answer")} />;
                  return (
                    <InlineCall key={entry.id} call={entry} ended={ended}
                      live={visibleStreaming && turn === latest && turn.status === "running"} />
                  );
                });
                return (
                  <section className="turn" key={turn.id} aria-label={`第 ${turnNumber} 轮对话`} aria-busy={turn.status === "running"}>
                    <span className="turn-index" aria-hidden="true">{String(turnNumber).padStart(2, "0")}</span>
                    {turn.canvasSubmission ? <CanvasSubmissionCard submission={turn.canvasSubmission} />
                      : <p className="user-message">{turn.message}</p>}
                    <div className="response-flow">
                      {entries.length > 0 && <ConversationProcess showSummary={showSummary} hasReply={reply !== undefined} elapsedMs={turn.elapsedMs}>
                        {entries}
                      </ConversationProcess>}
                      {reply && <AssistantMessage text={reply.text} />}
                      {<ModelDraftRows drafts={turn === latest ? liveDrafts : undefined} />}
                      {canvasQuestions.map(({ key, canvasId, question }) => {
                        const prompt = canvasId ? experiences?.questions?.find((item) => item.id === canvasId) : undefined;
                        if (!prompt) return <p key={key} className="assistant-message canvas-question-message">{question}</p>;
                        return <ConversationQuestion key={key} question={prompt}
                          answeredInConversation={answeredInConversation.has(prompt.id)}
                          draft={questionDraftFor(prompt)} onDraftChange={(next) => updateQuestionDraft(prompt, next)}
                          stagedAnswer={stagedQuestionAnswerFor(prompt)} disabled={!canStage} onStage={stageCanvasAction} onUnstage={removeStagedItem} />;
                      })}
                      {turn.status === "running" && !(turn === latest && (liveDrafts || isThinking)) && (
                        pending ? <p className="working" role="status"><span />
                          {turn === latest && preparingTool ? "正在准备工具调用" : "正在处理"}</p>
                          : <p className="muted" role="status">进度暂未确认，已保存的内容仍可查看。</p>
                      )}
                      {turn.status === "stopped" && <p className="muted" role="status">本轮已停止，已保存的进度仍可查看。</p>}
                      {turn.error && <p className="call-error" role="alert">{turn.error.message}</p>}
                      {turn === latest && chat.resumableRunId && !debugMode && !readOnly && ended && <div>
                        <button className="secondary" type="button" onClick={resumeTurn} disabled={!connected || Boolean(quotaNotice) || busy || stopping}>继续</button>
                      </div>}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
          <ComposerPanel
            inResearch={inResearch} atlasOpen={atlasOpen} opening={opening} readOnly={readOnly}
            busy={busy} hasCanvas={hasCanvas} pending={pending} connected={connected}
            checkingConnection={checkingConnection} connectionError={connectionError} sessionExpired={sessionExpired}
            loadError={loadError} hasConversation={Boolean(chat.conversationId)}
            canSend={canSend} canStop={canStop} visibleStopping={visibleStopping} sendBlockedReason={sendBlockedReason}
            composerNotice={composerNotice} preferencesReady={preferencesReady} zhihuReady={zhihuReady}
            letterEntering={letterEntering} modelCatalog={modelCatalog} model={model} reasoningOptions={reasoningOptions}
            reasoningLevel={reasoningLevel} invalidReasoning={invalidReasoning} selection={selection}
            selectionLocked={selectionLocked} draft={draft} modelUsage={modelUsage} lastContext={lastContext}
            stagedItems={stagedItems} unavailableItems={unavailableItems} canvasSendError={activeInteraction === undefined ? answerError : ""}
            onRemoveItem={removeStagedItem}
            inputRef={inputRef}
            onDraftChange={setDraft} onSubmit={submit} onStop={() => { void stopRun(); }}
            onLetterSettled={() => setLetterEntering(false)}
            onReconcile={() => { void reconcile(chat.conversationId!); }}
            onChangeSelection={changeSelection}
            onOpenAgentStatus={() => {
              openAgentStatus();
              window.requestAnimationFrame(() => conversationCollapse.current?.focus());
            }}
            onShowCurrentCanvas={showCurrentCanvas} onLogout={onLogout} onReconnect={onReconnect}
            tutorialReasoning={Boolean(tutorialSend)}
            tutorialHighlight={tutorialSend && !opening ? {
              reasoning: Boolean(preferencesReady && !selectionLocked && !tutorialSend.reasoningTouched && reasoningOptions && reasoningOptions.reasoningLevels.length > 1),
              send: Boolean(canSend && !busy && draft.trim()),
              example: !draft.trim(),
            } : undefined}
            onTutorialReasoningInteract={tutorialSend ? () => setTutorial((current) =>
              current?.step === "send" && !current.reasoningTouched ? { ...current, reasoningTouched: true } : current) : undefined} />
          </section>
          <section className="agent-status-panel" id="agent-status-panel" aria-labelledby="sidebar-tab-agent" hidden={!agentStatusOpen}>
            <AgentStatus key={playback.view ? "replay-" + playback.view.pass : chat.conversationId} turns={chat.turns}
              modelUsage={modelUsage} />
          </section>
          </WorkspaceSidebar>
          {!inResearch && !atlasOpen && startTutorialNote}
        </main>
        {historyOpen && <HistoryPanel items={historyView} activeId={historyConversationId} loading={historyLoading} error={atlasError || historyError}
          disabled={opening} readOnly={!connected} notice={[deletionNotice || (!connected ? "当前显示本机历史。可删除本机记录，联网后同步删除。" : ""), localError || cacheError].filter(Boolean).join(" ")}
          closing={historyClosing} onClose={closeHistory} onClosed={finishHistoryClose} onOpen={(id) => { void openConversation(id, "atlas"); }}
          onRename={renameConversation} onDelete={deleteConversation} />}
      </div>
      {sharePanel?.type === "publish" && <CanvasShareDialog key={sharePanel.id}
        accountId={accountId} conversationId={sharePanel.id} onClose={() => setSharePanel(undefined)} />}
      {sharePanel?.type === "manage" && <CanvasShareManager accountId={accountId}
        connected={connected} onClose={() => setSharePanel(undefined)} />}
      {debugMode && !atlasOpen && <DebugPanel slow={motionSlow} onSlow={() => setMotionSlow((slow) => !slow)} onRestart={restartDebug} />}
    </div>
  );
}
