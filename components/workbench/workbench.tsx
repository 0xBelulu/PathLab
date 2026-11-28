"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import type { ConversationDetail, ConversationRevert } from "@/lib/probe-events";
import { hasExperienceCards, newExplorationTitle } from "@/lib/experiences";
import { concreteSelection, configuredSelection, type ModelCatalog, type ModelSelection } from "@/lib/model-options";
import { HistoryPanel } from "@/components/workbench/history-panel";
import { clearPendingModel, pendingModel, preferredModel, rememberModel } from "@/lib/client/model-preferences";
import { ReplayControls } from "@/components/replay/replay-controls";
import type { ModelCall } from "@/lib/client/call-utils";
import { Icon } from "@/components/ui/icons";
import { AgentStatus } from "@/components/agent/trace-inspector";
import { ExperienceGallery } from "@/components/experiences/experience-gallery";
import { ExplorationAtlas } from "@/components/atlas/exploration-atlas";
import { WorkspaceTabs } from "@/components/workbench/workspace-tabs";
import { SidebarViewTabs } from "@/components/workbench/sidebar-view-tabs";
import { CanvasShareDialog, CanvasShareManager } from "@/components/shares/share-dialog";
import { QaDialog } from "@/components/workbench/help-dialog";
import { useReplay, type SidebarView } from "@/hooks/use-replay";
import { useHistorySync } from "@/hooks/use-history-sync";
import { applyReplayStep, experienceActivity, reduceChat, visibleDraftPaths } from "@/lib/client/chat-state";
export { applyReplayStep };
import { modelDraftActivity } from "@/components/agent/model-call";
import { WorkspaceSidebar } from "@/components/workbench/workspace-sidebar";
import { completedModelCalls, contextTokens, summarizeModelUsage } from "@/lib/client/usage-stats";
import { createDebugSession, debugEnabled, isDebugConversation, type DebugSession } from "@/lib/client/debug-probe";
import { runFirstSendTransition } from "@/lib/client/motion";
import { DebugPanel } from "@/components/agent/debug-panel";
import { ComposerPanel } from "@/components/workbench/composer-panel";
import { QuotaIndicator } from "@/components/workbench/daily-quota";
import { useDailyQuota } from "@/hooks/use-daily-quota";
import { quotaBusy, quotaExhausted } from "@/lib/daily-quota";
import { examples } from "@/lib/client/examples";
import { replaceActiveConversation } from "@/lib/client/conversation-url";
import type { Tutorial } from "@/lib/client/tutorial";
import { useCanvasStaging } from "@/hooks/use-canvas-staging";
import { useConversationSync } from "@/hooks/use-conversation-sync";
import { useProbeRunner, type LocalRun, type RetryProbeSubmission } from "@/hooks/use-probe-runner";
import { ConversationTurns } from "@/components/workbench/conversation-turns";
import { RevertDialog } from "@/components/workbench/revert-dialog";
import { api, ApiRequestError } from "@/lib/client/client-api";
import { saveLocalConversation } from "@/lib/client/local-history";
import { CanvasTutorialNote, StartTutorialNote } from "@/components/workbench/tutorial-notes";
import { NotebookPanel } from "@/components/notebook/notebook-panel";
import { NotebookWindow } from "@/components/notebook/notebook-window";
import { NotebookSelection } from "@/components/notebook/notebook-selection";
import { useNotebook } from "@/hooks/use-notebook";
import { notebookQuoteLimit, type NotebookEntry, type NotebookTarget } from "@/lib/notebook";
import { notebookCardContent, type NotebookArrival } from "@/lib/client/notebook-source";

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
  const [helpOpen, setHelpOpen] = useState(false);
  const [section, setSection] = useState<"start" | "map" | "canvas">("start");
  const [canvasView, setCanvasView] = useState<"overview" | "group" | "detail">("overview");
  const [notebookView, setNotebookView] = useState<"floating" | "full">();
  const [notebookClosing, setNotebookClosing] = useState(false);
  const [pickingBookId, setPickingBookId] = useState<string>();
  const [notebookJump, setNotebookJump] = useState<NotebookEntry>();
  const [notebookNotice, setNotebookNotice] = useState<{ text: string; undo?: string }>();
  const [notebookArrival, setNotebookArrival] = useState<NotebookArrival>();
  const notebookNav = useRef<HTMLButtonElement>(null);
  const notebookClose = useRef<HTMLButtonElement>(null);
  const notebookArrived = useCallback((id: string) => {
    setNotebookArrival((current) => current?.id === id ? undefined : current);
  }, []);
  const notebook = useNotebook(accountId, connected, Boolean(notebookView));
  const pickingCards = Boolean(pickingBookId && pickingBookId === notebook.activeBook?.id);
  const fullNotebook = notebookView === "full";
  const floatingNotebook = notebookView === "floating" && section === "canvas";
  useEffect(() => {
    if (floatingNotebook) return;
    setNotebookClosing(false);
    setPickingBookId(undefined);
    setNotebookArrival(undefined);
  }, [floatingNotebook]);
  const notebookSourceMissing = useCallback(() => {
    setNotebookNotice({ text: "原内容已变动，保存时的内容仍可在手记中查看。" });
  }, []);
  const [tutorial, setTutorial] = useState<Tutorial>();
  const [tutorialPrompt, setTutorialPrompt] = useState(false);
  const tutorialKey = `pathlab:tutorial:${accountId}`;
  const atlasOpen = section === "map";
  const activeTab = section === "start" || section === "map" ? section : undefined;
  const [atlasError, setAtlasError] = useState("");
  const [opening, setOpening] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [answerError, setAnswerError] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [debugMode, setDebugMode] = useState(false);
  const [motionSlow, setMotionSlow] = useState(false);
  const [answerSubmitting, setAnswerSubmitting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [remoteRunning, setRemoteRunning] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [revertTarget, setRevertTarget] = useState<{ id: string; revision: number; turnIndex: number; laterTurns: number }>();
  const [reverting, setReverting] = useState(false);
  const [revertError, setRevertError] = useState("");
  const revertInFlight = useRef(false);
  const [retrySubmission, setRetrySubmission] = useState<RetryProbeSubmission>();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarView, setSidebarView] = useState<SidebarView>("conversation");
  const agentStatusOpen = sidebarView === "agent";
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const workspaceMain = useRef<HTMLElement>(null);
  const experiencePane = useRef<HTMLDivElement>(null);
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
  const recoveryPlan = useRef<LocalRun["recovery"] | undefined>(undefined);
  const debugRun = useRef<DebugSession | null>(null);
  const lastDebugMessage = useRef("");
  const follow = useRef(true);
  const replayUi = useRef({ open: false, view: "conversation" as SidebarView });
  replayUi.current = { open: sidebarOpen, view: sidebarView };
  const busyRef = useRef(false);
  const chatIdRef = useRef<string | undefined>(undefined);
  const resumeStreamRef = useRef<(turnCount: number, conversationId: string, runId: string, remainingAttempts: number) => void>(() => {});
  const cancelRequestsRef = useRef<() => void>(() => {});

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
    revertedAtRevision: liveChat.revertedAtRevision,
    isBusy: () => busyRef.current || revertInFlight.current, getSidebar: () => replayUi.current,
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
  const busy = pending || opening || reverting;
  const selectionLocked = readOnly || !preferencesReady || busy;
  const canStage = inResearch && !readOnly && !debugMode && !busy && Boolean(chat.conversationId);
  const canRevert = connected && !busy && !readOnly && !debugMode && !stopping && !recovering &&
    latest?.status !== "running" && !liveChat.activeRunId;
  const notebookEnabled = section === "canvas" && !readOnly && !debugMode && Boolean(liveChat.conversationId) && !isDebugConversation(liveChat.conversationId);
  const liveCanvasHasCards = hasExperienceCards(liveChat.experiences);
  const canPickNotebook = notebookEnabled && !notebook.loading && Boolean(notebook.activeBook) && !opening && liveCanvasHasCards;
  const savedNotebookCards = useMemo(() => new Set(notebook.entries.filter(({ conversationId, kind }) =>
    kind === "card" && conversationId === liveChat.conversationId).map(({ target }) => target)), [liveChat.conversationId, notebook.entries]);
  const liveExperiences = liveChat.experiences;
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
  const canvasHasCards = hasExperienceCards(experiences);
  const tutorialMapId = activeTutorialCanvas && canvasHasCards && !busy && !debugConversation ? liveChat.conversationId : undefined;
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

  const staging = useCanvasStaging({
    liveExperiences, readOnly, canStage, busy, sending,
    hasReplaySession: () => Boolean(playback.session.current),
    setAnswerError, setSidebarView, setSidebarOpen, setCanvasDraft,
  });
  const sync = useConversationSync({
    accountId, connected, quotaNotice,
    localRun, sending, viewId, viewRevision, detailRequest, nextTurn, pendingAtlasDetail,
    recoveryPlan, deletedConversations,
    pendingCanvasSend: staging.pendingCanvasSend,
    liveConversationId: liveChat.conversationId, remoteRunning,
    dispatch, setLocalError, setLoadError, setRemoteRunning, setRecovering, setRetrySubmission, setStopping, setOpening, setAtlasError, setSection,
    refreshHistory, clearHistoryError, invalidateHistory, recheckConnection: onReconnect,
    restore, startOver, showCurrentCanvas, showAtlas, closeAtlas,
    exitReplay: () => playback.exit(false),
    focusMain: () => window.requestAnimationFrame(() => workspaceMain.current?.focus()),
    confirmCanvasSend: staging.confirmCanvasSend,
    resumeStream: (...args) => resumeStreamRef.current(...args),
    cancelCurrentRequests: () => cancelRequestsRef.current(),
  });
  const runner = useProbeRunner({
    accountId, selection,
    localRun, sending, sendVersion, detailRequest, nextTurn, viewId, deletedConversations,
    recoveryPlan, debugRun,
    dispatch, setStreaming, setAnswerSubmitting, setStopping, setRemoteRunning, setRecovering, setRetrySubmission,
    setLoadError, setAnswerError, setSidebarOpen, setTutorial, setCanvasDraft,
    refreshHistory, refreshQuota,
    pendingCanvasSend: staging.pendingCanvasSend,
    confirmCanvasSend: staging.confirmCanvasSend,
    cancelPendingSend: staging.cancelPendingSend,
    draft: canvasDraft, stagedItems: staging.stagedItems,
    downloadConversation: sync.downloadConversation,
    reconcile: sync.reconcile,
    restore,
    chat, stopState: { stopping },
    hasReplaySession: () => Boolean(playback.session.current),
  });
  resumeStreamRef.current = (turnCount, conversationId, runId, remainingAttempts) => {
    void runner.streamTurn(turnCount, { conversationId, resume: { runId } }, false, remainingAttempts);
  };
  cancelRequestsRef.current = runner.cancelCurrentRequests;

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
    if ((!sidebarOpen && inResearch) || agentStatusOpen || !container) return;
    if (follow.current) container.scrollTop = container.scrollHeight;
  }, [chat.turns, sidebarOpen, inResearch, agentStatusOpen]);

  useEffect(() => {
    if (!notebookNotice) return;
    const timer = window.setTimeout(() => setNotebookNotice(undefined), 5200);
    return () => window.clearTimeout(timer);
  }, [notebookNotice]);

  useEffect(() => () => {
    const request = localRun.current;
    localRun.current = null;
    request?.controller.abort();
    const debug = debugRun.current;
    debugRun.current = null;
    debug?.controller.abort();
  }, []);

  function reconcile(id: string, silent = false) {
    return sync.reconcile(id, silent);
  }

  function restore(conversation: ConversationDetail) {
    viewId.current = conversation.id;
    viewRevision.current = -1;
    sync.applyDetail(conversation);
    const saved = pendingModel(conversation.id) ?? conversation.modelSelection ?? browserSelection.current;
    setSelection(saved && concreteSelection(saved, modelCatalog.models));
    setStopping(false);
    setSidebarOpen(conversation.status === "running" || !window.matchMedia("(max-width: 850px)").matches);
    setCanvasDraft("");
    setAnswerError("");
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
      await runner.streamDebugTurn(session);
      return;
    }
    await runner.streamTurn(id, {
      message, conversationId, modelId: model.id, reasoningLevel: reasoningLevel ?? undefined,
      ...(!conversationId && { mode: "experiences" }),
    }, false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!canSend || busy || sending.current || revertInFlight.current || playback.session.current) return;
    if (inResearch && staging.stagedItems.length) {
      if (!latest || !chat.conversationId || staging.unavailableItems.size) return;
      setAnswerError("");
      setLoadError("");
      setTutorial((current) => current?.step === "canvas" ? { ...current, page: "read" } : current);
      follow.current = true;
      const actions = staging.stagedItems.map(({ action }) => action);
      void runner.streamTurn(latest.id, { conversationId: chat.conversationId,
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
    setSidebarOpen(false);
    if (!inResearch) {
      setSidebarView("conversation");
      return;
    }
    window.requestAnimationFrame(() => conversationToggle.current?.focus());
  }

  function resumeTurn() {
    if (debugMode || playback.session.current || readOnly || !latest || !chat.conversationId || !chat.resumableRunId ||
        !connected || quotaNotice || busy || sending.current || revertInFlight.current) return;
    ++detailRequest.current;
    setLoadError("");
    follow.current = true;
    void runner.streamTurn(latest.id, { conversationId: chat.conversationId, resume: { runId: chat.resumableRunId } }, false);
  }

  function requestRevert(turnIndex: number) {
    const id = liveChat.conversationId;
    if (!id || viewId.current !== id || !canRevert || sending.current || revertInFlight.current ||
        playback.session.current || !liveChat.turns[turnIndex]?.revertible) return;
    const revision = Math.max(viewRevision.current, titleInfo?.revision ?? -1);
    setRevertError("");
    setRevertTarget({ id, turnIndex, revision, laterTurns: liveChat.turns.length - turnIndex - 1 });
  }

  async function confirmRevert() {
    const target = revertTarget;
    if (!target || revertInFlight.current || sending.current || playback.session.current) return;
    const { id, revision, turnIndex } = target;
    if (!canRevert || viewId.current !== id) {
      setRevertError("探索状态已变化，请同步后再撤回。");
      return;
    }
    const attempt = ++detailRequest.current;
    const current = () => viewId.current === id && detailRequest.current === attempt && !deletedConversations.current.has(id);
    revertInFlight.current = true;
    setReverting(true);
    setRevertError("");
    let focusInput = false;
    try {
      const { conversation, input } = await api<ConversationRevert>("/api/conversations",
        { id, revision, targetTurnIndex: turnIndex }, "POST", accountId);
      await saveLocalConversation(accountId, conversation)
        .catch(() => setLocalError("无法保存到本机，联网后仍可查看。"));
      setRevertTarget(undefined);
      if (current() && conversation.revision >= viewRevision.current) {
        runner.cancelCurrentRequests();
        setRetrySubmission(undefined);
        setLoadError("");
        staging.restoreStaging(conversation.experiences, input);
        sync.applyDetail(conversation);
        setCanvasView("overview");
        setSidebarView("conversation");
        setSidebarOpen(true);
        follow.current = true;
        focusInput = true;
      }
      void refreshHistory();
    } catch (error) {
      if (!current()) return;
      const message = error instanceof Error ? error.message : "暂时无法撤回，请重试。";
      if (error instanceof ApiRequestError && (error.status === 409 || error.status === 404)) {
        setRevertTarget(undefined);
        setLoadError(message);
        void sync.reconcile(id, true);
      } else {
        setRevertError(message);
      }
    } finally {
      revertInFlight.current = false;
      setReverting(false);
      if (focusInput) window.requestAnimationFrame(() => { if (current()) inputRef.current?.focus(); });
    }
  }

  function startOver(conversationId?: string) {
    const debug = debugRun.current;
    debugRun.current = null;
    debug?.controller.abort();
    playback.exit(false);
    runner.cancelCurrentRequests();
    setRetrySubmission(undefined);
    setRevertTarget(undefined);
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
    staging.clearStaging();
    setSidebarView("conversation");
    setCanvasDraft("");
    setCanvasView("overview");
    setNotebookView(undefined);
    setPickingBookId(undefined);
    setNotebookJump(undefined);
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
    void sync.openConversation(id, "atlas", () => {
      if (!current) return;
      if (current.step === "map" && current.id === id) saveTutorialPreference("completed");
      if (current.step === "map" || current.step === "done") {
        setTutorial((active) => active === current ? undefined : active);
      }
    });
  }

  const canvasStepFailed = Boolean(!pending && !canvasHasCards && (latest?.status === "error" || latest?.status === "stopped"));
  const canvasStepPage = activeTutorialCanvas?.page === "map" && tutorialMapId ? "map" : "read";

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

  function closeNotebook() {
    if (notebookClosing) return;
    if (floatingNotebook) {
      setNotebookClosing(true);
      return;
    }
    finishNotebookClose();
  }

  function finishNotebookClose() {
    setNotebookClosing(false);
    setPickingBookId(undefined);
    setNotebookArrival(undefined);
    setNotebookView(undefined);
    window.requestAnimationFrame(() => notebookNav.current?.focus());
  }

  function openNotebook(view: "floating" | "full") {
    setNotebookClosing(false);
    setPickingBookId(undefined);
    setNotebookArrival(undefined);
    setNotebookView(view);
    window.requestAnimationFrame(() => notebookClose.current?.focus());
  }

  async function captureNotebook(target: NotebookTarget, kind: "card" | "quote", quote = "", origin?: DOMRect) {
    const conversationId = liveChat.conversationId;
    if (!notebookEnabled || notebook.loading || !conversationId || (kind === "card" && (!floatingNotebook || !pickingCards))) return;
    if (quote.length > notebookQuoteLimit) {
      setNotebookNotice({ text: `一次可摘录 ${notebookQuoteLimit} 字，请缩短选区。` });
      return;
    }
    const content = target.startsWith("reply:") ? { title: "Agent 回复", text: "", face: undefined } : notebookCardContent(liveExperiences, target);
    if (!content) return;
    const destination = notebook.activeBook?.title;
    if (!destination) {
      openNotebook("floating");
      return;
    }
    const entry = await notebook.add({ conversationId, target, kind, exploration: explorationTitle.slice(0, 100),
      title: content.title.slice(0, 240), text: kind === "quote" ? quote : content.text.slice(0, notebookQuoteLimit),
      ...(kind === "card" && content.face && { face: content.face }) });
    if (!entry) {
      setNotebookNotice({ text: `这条内容已在「${destination}」里。` });
      return;
    }
    if (origin) setNotebookArrival({ origin, id: entry.id });
    setNotebookNotice({ text: `${kind === "quote" ? "已摘录到" : "卡片已收进"}「${destination}」`, undo: entry.id });
  }

  async function openNotebookSource(entry: NotebookEntry) {
    if (opening) return;
    let opened = false;
    await sync.openConversation(entry.conversationId, "atlas", () => {
      opened = true;
      setNotebookView(undefined);
      setPickingBookId(undefined);
      if (entry.target.startsWith("reply:")) {
        follow.current = false;
        setSidebarView("conversation");
        setSidebarOpen(true);
      }
      setNotebookJump({ ...entry });
    });
    if (!opened) setNotebookNotice({ text: connected ? "暂时无法打开原探索，手记内容仍可查看。" : "原探索未保存在本机，联网后可打开。" });
  }

  const notebookPanel = {
    accountId,
    books: notebook.books, activeBook: notebook.activeBook, entries: notebook.entries, entriesByBook: notebook.entriesByBook,
    loading: notebook.loading, pending: notebook.pendingCount, error: notebook.error,
    onSelectBook: notebook.selectBook, onCreateBook: notebook.createBook, onRenameBook: notebook.renameBook, onDeleteBook: notebook.deleteBook,
    closeRef: notebookClose, onClose: closeNotebook, onOpen: (entry: NotebookEntry) => { void openNotebookSource(entry); },
    onRemove: (id: string) => { void notebook.remove(id); }, onMove: notebook.move,
    onSync: connected ? () => { void notebook.refresh(); } : undefined,
  };
  const readyNotebookJump = notebookEnabled && !opening && notebookJump?.conversationId === liveChat.conversationId ? notebookJump : undefined;

  const replay = playback.player;
  const replayControls = (liveChat.hasReplay || playback.view) && <ReplayControls
    session={playback.view && replay ? { player: replay, status: playback.view.status } : undefined}
    entryRef={replayToggle} playButtonRef={replayControl} loading={playback.loading} disabled={busy}
    error={playback.error} onOpen={() => { void playback.open(); }} onExit={() => playback.exit()} />;
  const shareableCanvasId = section === "canvas" && !readOnly && !debugConversation && liveChat.turns.length > 0
    ? liveChat.conversationId : undefined;
  return (
    <div className={inResearch ? "workbench canvas-workbench experience-workbench" : "workbench"} onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      if (historyOpen) closeHistory();
      else if (floatingNotebook && pickingCards) setPickingBookId(undefined);
      else if (notebookView) closeNotebook();
      else if (atlasOpen) showStart();
      else if (agentStatusOpen || (sidebarOpen && inResearch)) collapseSidebar();
      else if (readOnly) playback.exit();
    }}>
      <header className="workbench-header" inert={historyOpen}>
        <div className="workspace-nav">
          <a className="wordmark" href="/" aria-label="PathLab 首页">PathLab<span>.</span></a>
          <span className="wordmark-cn">路径实验室</span>
          <span className="header-divider" aria-hidden="true" />
          <WorkspaceTabs
            active={fullNotebook ? undefined : activeTab}
            startRef={startNav}
            notebook={notebookView} notebookRef={notebookNav}
            onNotebook={() => notebookView ? closeNotebook() : openNotebook(inResearch && !atlasOpen ? "floating" : "full")}
            guideMap={Boolean(tutorialMapId && !pending && canvasStepPage === "map")}
            onSelect={(next) => {
              setNotebookView(undefined);
              setPickingBookId(undefined);
              setNotebookJump(undefined);
              if (next === "start") showStart(); else showTutorialMap();
            }}
            onManageShares={() => setSharePanel({ type: "manage" })}
            onOpenHelp={() => setHelpOpen(true)}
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
        {fullNotebook && <NotebookPanel {...notebookPanel} compact={false} />}
        {atlasOpen && !fullNotebook && <ExplorationAtlas items={historyItems} accountId={accountId} headingRef={atlasHeading} loading={historyLoading}
          opening={opening} error={atlasError || historyError} offline={!connected}
          onLoadDetail={sync.downloadPreview} onRename={renameConversation} onDelete={deleteConversation}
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
        <main className="workbench-main" id="workbench-main" ref={workspaceMain} tabIndex={-1} hidden={atlasOpen || fullNotebook} aria-busy={busy}>
          {inResearch && <div className="experience-pane" ref={experiencePane}>
            <ExperienceGallery key={playback.view ? "replay-" + playback.view.pass : `live-${chat.revertedAtRevision ?? 0}`}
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
              activeInteraction={playback.view?.answer?.interactionId}
              interactionError={playback.view ? "" : answerError} submitting={playback.view ? Boolean(playback.view.answer) : answerSubmitting}
              questionDraft={staging.questionDraftFor} onQuestionDraft={staging.updateQuestionDraft}
              stagedActionFor={staging.stagedActionFor} onStage={staging.stageCanvasAction} onUnstage={staging.removeStagedItem}
              onViewChange={setCanvasView}
              notebook={notebookEnabled ? { picking: floatingNotebook && pickingCards && canPickNotebook, saved: savedNotebookCards,
                onSelect: (target, origin) => { void captureNotebook(target, "card", "", origin); },
                jump: readyNotebookJump, onJumpMissing: notebookSourceMissing } : undefined}
              overviewAction={shareableCanvasId && <button type="button" className="paper-action canvas-share-button"
                aria-haspopup="dialog" disabled={!connected || opening} title={!connected ? "联网后可分享探索" : undefined}
                onClick={() => setSharePanel({ type: "publish", id: shareableCanvasId })}>
                <Icon name="share" size={14} /><span>分享探索</span>
              </button>} />
            {replayControls}
            <CanvasTutorialNote tutorial={activeTutorialCanvas} pending={pending} hasCards={canvasHasCards}
              activity={canvasActivity} failed={canvasStepFailed} page={canvasStepPage} mapId={tutorialMapId}
              canvasView={canvasView} hasGroups={tutorialHasGroups} retryDraft={liveChat.turns[0]?.message}
              onClose={closeTutorial} onBegin={beginTutorial} onShowMap={showTutorialMap}
              onPage={(target, page) => setTutorial((current) => current === target ? { ...current, page } : current)} />
          </div>}
          {inResearch && <aside className="conversation-rail" aria-label="已收起的侧栏"
            data-collapsed={sidebarOpen ? "true" : undefined}
            inert={sidebarOpen} aria-hidden={sidebarOpen || undefined}>
            <button type="button" ref={conversationToggle} aria-controls="research-conversation" aria-expanded={false}
              aria-label={!readOnly && staging.stagedItems.length ? `展开侧栏，${staging.stagedItems.length} 项暂存内容` : "展开侧栏"} onClick={() => {
                setSidebarOpen(true);
                window.requestAnimationFrame(() => conversationCollapse.current?.focus());
              }}>
              <span className="conversation-rail-chevron"><Icon name="chevron" size={15} /></span>
              <span>{agentStatusOpen ? "Agent 状态" : "探索对话"}</span>
              {!readOnly && staging.stagedItems.length > 0 && <small className="rail-answer-count" aria-hidden="true">{staging.stagedItems.length}</small>}
            </button>
          </aside>}
          <WorkspaceSidebar isSidebar={inResearch || agentStatusOpen} hidden={inResearch && !sidebarOpen}>
          {(inResearch || agentStatusOpen) && <header className="panel-heading workspace-sidebar-heading">
            <SidebarViewTabs view={sidebarView}
              conversationRef={conversationTabRef} agentRef={agentTabRef}
              onSelect={(next) => next === "conversation" ? setSidebarView("conversation") : openAgentStatus()} />
            <button type="button" className="icon-button sidebar-collapse" ref={conversationCollapse}
              aria-label={inResearch ? "收起侧栏" : "关闭 Agent 状态"} aria-expanded
              aria-controls={agentStatusOpen ? "agent-status-panel" : "research-conversation"}
              onClick={collapseSidebar}><Icon name="chevron" size={17} /></button>
          </header>}
          <section className={inResearch ? "conversation canvas-conversation" : "conversation is-empty"}
            id="research-conversation" aria-label="探索对话" hidden={agentStatusOpen}>
          <div className="conversation-scroll" ref={scrollRef} onScroll={(event) => {
            const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
            follow.current = scrollHeight - scrollTop - clientHeight < 72;
          }}>
            <div className="conversation-content">
              <ConversationTurns turns={inResearch ? chat.turns : []} latest={latest}
                playbackView={Boolean(playback.view)} visibleStreaming={visibleStreaming}
                activeModel={activeModel} liveDrafts={liveDrafts} isThinking={isThinking}
                pending={pending} preparingTool={preparingTool} experiences={experiences}
                answeredInConversation={answeredInConversation} canStage={canStage}
                debugMode={debugMode} readOnly={readOnly} connected={connected} quotaNotice={quotaNotice}
                busy={busy} stopping={stopping} resumableRunId={chat.resumableRunId}
                questionDraftFor={staging.questionDraftFor} updateQuestionDraft={staging.updateQuestionDraft}
                stagedQuestionAnswerFor={staging.stagedQuestionAnswerFor}
                stageCanvasAction={staging.stageCanvasAction} removeStagedItem={staging.removeStagedItem}
                notebookEnabled={notebookEnabled} notebookJump={readyNotebookJump?.target.startsWith("reply:") ? readyNotebookJump : undefined}
                onNotebookSourceMissing={notebookSourceMissing}
                onResume={resumeTurn} canRevert={canRevert} onRevert={requestRevert} />
            </div>
          </div>
          <ComposerPanel
            inResearch={inResearch} atlasOpen={atlasOpen} opening={opening} readOnly={readOnly}
            busy={busy} hasCanvas={hasCanvas} pending={pending} connected={connected}
            checkingConnection={checkingConnection} connectionError={connectionError} sessionExpired={sessionExpired}
            loadError={loadError} hasConversation={Boolean(chat.conversationId)} recovering={recovering}
            canSend={canSend} canStop={canStop} visibleStopping={visibleStopping} sendBlockedReason={sendBlockedReason}
            composerNotice={composerNotice} preferencesReady={preferencesReady} zhihuReady={zhihuReady}
            letterEntering={letterEntering} modelCatalog={modelCatalog} model={model} reasoningOptions={reasoningOptions}
            reasoningLevel={reasoningLevel} invalidReasoning={invalidReasoning} selection={selection}
            selectionLocked={selectionLocked} draft={draft} modelUsage={modelUsage} lastContext={lastContext}
            stagedItems={staging.stagedItems} unavailableItems={staging.unavailableItems}
            canvasSendError={answerError}
            onRemoveItem={staging.removeStagedItem}
            inputRef={inputRef}
            onDraftChange={setDraft} onSubmit={submit} onStop={() => { void runner.stopRun(); }}
            onLetterSettled={() => setLetterEntering(false)}
            onReconcile={() => { if (chat.conversationId) sync.retryProgress(chat.conversationId); }}
            onResume={!recovering && !quotaNotice && chat.resumableRunId ? resumeTurn : undefined}
            onResend={!quotaNotice && retrySubmission ? () => {
              if (busy || sending.current || playback.session.current) return;
              follow.current = true;
              runner.resendSubmission(retrySubmission);
            } : undefined}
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
          {!inResearch && !atlasOpen && <StartTutorialNote invite={inviteToTutorial} tutorialSend={tutorialSend}
            opening={opening} draft={draft} reasoningOptions={reasoningOptions} recommendedReasoning={recommendedReasoning}
            onBegin={beginTutorial} onDismiss={() => saveTutorialPreference("dismissed")} onClose={closeTutorial} />}
        </main>
        {floatingNotebook && <NotebookWindow {...notebookPanel} canvasRef={experiencePane}
          closing={notebookClosing} onClosed={finishNotebookClose}
          picking={pickingCards && canPickNotebook} canPick={canPickNotebook} arrival={notebookArrival} onArrived={notebookArrived}
          onExpand={() => openNotebook("full")} onPick={() => {
            if (!pickingCards) window.getSelection()?.removeAllRanges();
            setPickingBookId(pickingCards ? undefined : notebook.activeBook?.id);
          }} />}
        {historyOpen && <HistoryPanel items={historyView} activeId={historyConversationId} loading={historyLoading} error={atlasError || historyError}
          disabled={opening} readOnly={!connected} notice={[deletionNotice || (!connected ? "当前显示本机历史。可删除本机记录，联网后同步删除。" : ""), localError || cacheError].filter(Boolean).join(" ")}
          closing={historyClosing} onClose={closeHistory} onClosed={finishHistoryClose} onOpen={(id) => { void sync.openConversation(id, "atlas"); }}
          onRename={renameConversation} onDelete={deleteConversation} />}
      </div>
      {notebookEnabled && !notebook.loading && !fullNotebook && !pickingCards && <NotebookSelection key={liveChat.conversationId}
        onSave={(target, text) => { void captureNotebook(target, "quote", text); }} />}
      {notebookNotice && <div className="notebook-notice">
        <span role="status">{notebookNotice.text}</span>
        {notebookNotice.undo && <button type="button" className="text-button" onClick={() => {
          void notebook.remove(notebookNotice.undo!);
          setNotebookNotice({ text: "已撤销" });
        }}>撤销</button>}
      </div>}
      {revertTarget && <RevertDialog turnIndex={revertTarget.turnIndex} laterTurns={revertTarget.laterTurns}
        submitting={reverting} error={revertError} onClose={() => setRevertTarget(undefined)} onConfirm={() => void confirmRevert()} />}
      {sharePanel?.type === "publish" && <CanvasShareDialog key={sharePanel.id}
        accountId={accountId} conversationId={sharePanel.id} onClose={() => setSharePanel(undefined)} />}
      {sharePanel?.type === "manage" && <CanvasShareManager accountId={accountId}
        connected={connected} onClose={() => setSharePanel(undefined)} />}
      {helpOpen && <QaDialog onClose={() => setHelpOpen(false)} />}
      {debugMode && !atlasOpen && <DebugPanel slow={motionSlow} onSlow={() => setMotionSlow((slow) => !slow)} onRestart={restartDebug} />}
    </div>
  );
}
