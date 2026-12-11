"use client";

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import type { ConversationDetail, ConversationRevert } from "@/lib/probe-events";
import { newExplorationTitle } from "@/lib/experiences";
import { concreteSelection, configuredSelection, type ModelCatalog, type ModelSelection } from "@/lib/model-options";
import { HistoryPanel } from "@/components/workbench/history-panel";
import { clearPendingModel, pendingModel, preferredModel, rememberModel } from "@/lib/client/model-preferences";
import { ReplayControls } from "@/components/replay/replay-controls";
import { Icon } from "@/components/ui/icons";
import { PaperSwitch } from "@/components/ui/paper-switch";
import { revisitLanding, type RevisitLanding } from "@/lib/client/experience-view";
import { ExperienceGallery } from "@/components/experiences/experience-gallery";
import { ExplorationAtlas } from "@/components/atlas/exploration-atlas";
import { WorkspaceHeader, WorkspaceTabs } from "@/components/workbench/workspace-tabs";
import { CanvasShareDialog, CanvasShareManager } from "@/components/shares/share-dialog";
import { QaDialog } from "@/components/workbench/help-dialog";
import { useReplay, type SidebarView } from "@/hooks/use-replay";
import { useHistorySync } from "@/hooks/use-history-sync";
import { applyReplayStep, reduceChat } from "@/lib/client/chat-state";
export { applyReplayStep };
import { ConversationWorkspace, useTurnPresentation } from "@/components/workbench/conversation-workspace";
import { createDebugSession, debugEnabled, isDebugConversation, type DebugSession } from "@/lib/client/debug-probe";
import { nextDeskMotion, type DeskMotionState, type DeskSection } from "@/lib/client/desk-motion";
import { runFirstSendTransition } from "@/lib/client/motion";
import { DebugPanel } from "@/components/agent/debug-panel";
import { ComposerPanel } from "@/components/workbench/composer-panel";
import { QuotaIndicator } from "@/components/workbench/daily-quota";
import { useDailyQuota } from "@/hooks/use-daily-quota";
import { useAtlasInterview } from "@/hooks/use-atlas-interview";
import { quotaNotice as dailyQuotaNotice } from "@/lib/daily-quota";
import { examples } from "@/lib/client/examples";
import {
  readWorkbenchLocation, recentConversation, rememberRecentConversation, replaceActiveConversation, replaceWorkbenchTab,
} from "@/lib/client/conversation-url";
import { useCanvasStaging } from "@/hooks/use-canvas-staging";
import { useConversationSync } from "@/hooks/use-conversation-sync";
import { useCompactWorkbench } from "@/hooks/use-compact-workbench";
import { useWorkbenchKeyboard } from "@/hooks/use-workbench-keyboard";
import { useProbeRunner, type LocalRun, type RetryProbeSubmission } from "@/hooks/use-probe-runner";
import { RevertDialog } from "@/components/agent/turn-revert-dialog";
import { api, ApiRequestError } from "@/lib/client/client-api";
import { saveLocalConversation } from "@/lib/client/local-history";
import { useWorkspaceFavorites } from "@/components/workbench/workspace-favorites";
import { FavoriteButton } from "@/components/favorites/favorite-button";
import { rememberTutorialOptOut, shouldInviteToTutorial } from "@/lib/client/tutorial-preferences";
import { TutorialCatalog, TutorialInvitation } from "@/components/workbench/tutorial-catalog";
import { TutorialWorkbench } from "@/components/workbench/tutorial-workbench";
import type { TutorialChapter } from "@/lib/client/tutorial";
import { AboutPage, type ChangelogEntry } from "@/components/about/about-page";
import { defaultUserAvatar, UserAvatarProvider } from "@/components/ui/user-avatar";
import type { KanshanAvatarVariant } from "@/lib/person-avatars";

export function Workbench({ modelCatalog, zhihuReady, accountId, accountName, avatar, savingAvatar, onSaveAvatar,
  connected, checkingConnection, connectionError, onReconnect, cacheError, onLogout, onTutorialChange, changelog }: {
  modelCatalog: ModelCatalog; zhihuReady: boolean; accountId: string; accountName?: string; connected: boolean;
  avatar?: KanshanAvatarVariant; savingAvatar: boolean; onSaveAvatar: (avatar: KanshanAvatarVariant) => Promise<void>;
  checkingConnection: boolean; connectionError: string; onReconnect: () => void;
  cacheError: string; onLogout: () => void; onTutorialChange?: (active: boolean) => void;
  changelog: readonly ChangelogEntry[];
}) {
  const [tutorialEntry, setTutorialEntry] = useState<TutorialChapter>();
  const compact = useCompactWorkbench();
  const workbenchRoot = useRef<HTMLDivElement>(null);
  const canvasSwitch = useRef<HTMLDivElement>(null);
  useWorkbenchKeyboard(workbenchRoot, compact && !tutorialEntry);
  const [tutorialDialog, setTutorialDialog] = useState<"invitation" | "catalog">();
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const tutorialShownOnStart = useRef(false);
  const tutorialOptedOut = useRef(false);
  const suspended = useRef(false);
  const { quota, refreshQuota } = useDailyQuota(accountId, connected, suspended);
  const quotaNotice = dailyQuotaNotice(quota);
  const configuredModel = modelCatalog.models.find(({ id }) => id === modelCatalog.defaultId) ?? modelCatalog.models[0];
  const [liveChat, dispatch] = useReducer(reduceChat, { turns: [] });

  const replayToggle = useRef<HTMLButtonElement>(null);
  const replayControl = useRef<HTMLButtonElement>(null);
  const [homeDraft, setHomeDraft] = useState("");
  const [savedHomeDraft, setSavedHomeDraft] = useState("");
  const homeDraftKey = `pathlab:home-draft:${accountId}`;
  const [recentConversationId, setRecentConversationId] = useState<string>();
  const [homeStickersVisible, setHomeStickersVisible] = useState(true);
  const homeStickersKey = `pathlab:home-stickers:${accountId}`;
  const [canvasDraft, setCanvasDraft] = useState("");
  const [letterEntering, setLetterEntering] = useState(false);
  const [selection, setSelection] = useState(() => configuredModel ? configuredSelection(configuredModel) : undefined);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const browserSelection = useRef<ModelSelection | undefined>(selection);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyClosing, setHistoryClosing] = useState(false);
  const [sharePanel, setSharePanel] = useState<{ type: "manage" } | { type: "publish"; id: string }>();
  const [helpOpen, setHelpOpen] = useState(false);
  const [initialTab] = useState(() => readWorkbenchLocation().tab);
  const [aboutOpen, setAboutOpen] = useState(initialTab === "about");
  const [section, setSection] = useState<"start" | "map" | "canvas">(initialTab === "map" ? "map" : "start");
  const atlasOpen = section === "map";
  const activeTab = section === "start" || section === "map" ? section : undefined;
  const [atlasError, setAtlasError] = useState("");
  const [atlasLaunchFlash, setAtlasLaunchFlash] = useState(false);
  const [mapBadge, setMapBadge] = useState(false);
  const [studioBadge, setStudioBadge] = useState(false);
  const knownHistoryIds = useRef(new Set<string>());
  const hasHistoryBaseline = useRef(false);
  const visibleDesk = useRef<DeskSection>("start");
  const recordExploration = useCallback((id: string, notify = true) => {
    if (knownHistoryIds.current.has(id)) return;
    knownHistoryIds.current.add(id);
    if (notify && visibleDesk.current !== "map") setMapBadge(true);
  }, []);
  const workbenchLayoutRef = useRef<HTMLDivElement>(null);
  const [opening, setOpening] = useState(false);
  const [revisitEntry, setRevisitEntry] = useState<{ conversationId: string; branchId: string; serial: number; landing: RevisitLanding }>();
  const revisitSerial = useRef(0);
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
  const [editTarget, setEditTarget] = useState<{ id: string; branchId?: string; revision: number; turnIndex: number; draft: string }>();
  const [retrySubmission, setRetrySubmission] = useState<RetryProbeSubmission>();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarView, setSidebarView] = useState<SidebarView>("conversation");
  const agentStatusOpen = sidebarView === "agent";
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const workspaceMain = useRef<HTMLElement>(null);
  const manageRecords = useRef<HTMLButtonElement>(null);
  const startNav = useRef<HTMLButtonElement>(null);
  const aboutNav = useRef<HTMLButtonElement>(null);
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
    accountId, connected, suspended,
    isCurrentConversation: (id) => chatIdRef.current === id || viewId.current === id || localRun.current?.conversationId === id,
    onStartOver: () => startOver(),
    onReconcile: (id) => reconcile(id),
    onRename: (conversation) => dispatch({ type: "rename", conversation }),
    onClearPendingModel: (id) => clearPendingModel(id),
  });
  const { historyItems, historyError, localError, setLocalError, deletionNotice, historyLoading, historyLoaded, historyReady,
    deletedConversations, refreshHistory, renameConversation, deleteConversation, clearHistoryError,
    invalidateHistory } = history;
  const playback = useReplay({
    connected, accountId, conversationId: liveChat.conversationId, hasReplay: liveChat.hasReplay,
    revertedAtRevision: liveChat.revertedAtRevision, branchId: liveChat.branchId,
    isBusy: () => busyRef.current || revertInFlight.current, getSidebar: () => replayUi.current,
    sending, viewId, viewRevision, deletedConversations, follow,
    setHistoryOpen, setSidebarView, setSidebarOpen, replayToggle, replayControl,
  });
  const chat = playback.view?.chat ?? liveChat;
  chatIdRef.current = chat.conversationId;
  const visibleStreaming = playback.view ? Boolean(playback.view.streaming) : streaming;
  const pending = visibleStreaming || (!playback.view && remoteRunning);
  const { progress, modelUsage, lastContext, draftPaths, canvasActivity } = useTurnPresentation(chat, visibleStreaming, pending);
  const { latest } = progress;
  const experiences = chat.experiences;
  const canStop = playback.view ? visibleStreaming : (debugMode || connected) && (streaming || remoteRunning || Boolean(liveChat.activeRunId));
  const visibleStopping = playback.view ? playback.view.stopping : stopping;
  const hasCanvas = Boolean(playback.view || latest || chat.conversationId);
  const inResearch = section !== "start" && hasCanvas;
  const readOnly = inResearch && Boolean(playback.view || playback.loading);
  const draft = inResearch ? canvasDraft : homeDraft;
  const setDraft = inResearch ? setCanvasDraft : setHomeDraft;
  const model = modelCatalog.models.find(({ id }) => id === selection?.modelId);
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
  const editing = editTarget?.id === liveChat.conversationId && editTarget?.branchId === liveChat.branchId ? editTarget : undefined;
  const favoritesEnabled = section === "canvas" && !readOnly && !debugMode && Boolean(liveChat.conversationId) && !isDebugConversation(liveChat.conversationId);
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
  const historyConversationId = isDebugConversation(liveChat.conversationId) ? undefined : liveChat.conversationId;
  const historyItem = historyItems.find(({ id }) => id === historyConversationId);
  const titleInfo = liveChat.titleInfo;
  const explorationTitle = titleInfo && (!historyItem || titleInfo.revision >= historyItem.revision)
    ? titleInfo.title : historyItem?.title ?? newExplorationTitle;
  const canvasTitle = playback.view ? chat.titleInfo?.title ?? newExplorationTitle : explorationTitle;
  const recentCanvas = historyItems.find(({ id }) => id === recentConversationId && !deletedConversations.current.has(id));
  const homeCanvas = hasCanvas ? { title: canvasTitle, pending } : recentCanvas && {
    title: recentCanvas.title, pending: recentCanvas.status === "running",
  };
  const staging = useCanvasStaging({
    liveExperiences, readOnly, canStage, busy, sending, quoteScope: JSON.stringify([liveChat.conversationId, liveChat.branchId ?? "original"]),
    hasReplaySession: () => Boolean(playback.session.current),
    setAnswerError, setSidebarView, setSidebarOpen, setCanvasDraft,
  });
  const favorites = useWorkspaceFavorites({
    accountId, avatar, savingAvatar, onSaveAvatar, initiallyOpen: initialTab === "studio", visible: !aboutOpen,
    connected, suspended, enabled: favoritesEnabled && !opening, deleted: deletedConversations,
    consultation: debugMode ? undefined : { modelCatalog, defaultSelection: browserSelection.current, onModelUse: refreshQuota },
    conversationId: liveChat.conversationId, branchId: liveChat.branchId, experiences: liveExperiences, title: explorationTitle,
    question: historyItem?.atlas?.question || liveExperiences?.query || liveChat.turns[0]?.message,
    onQuoteToExploration: canStage && !editing ? (quote) => {
      staging.stageQuote(quote);
      window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    } : undefined,
    onShareExploration: (id) => setSharePanel({ type: "publish", id }),
    onStudioInflow: () => {
      if (visibleDesk.current !== "studio") setStudioBadge(true);
    },
    onOpenExploration: (id, onOpened, onError, target) => {
      if (!target) {
        void sync.openConversation(id, "atlas", { onOpened, onError });
        return;
      }
      const onLand = (landing: RevisitLanding, branchId: string) =>
        setRevisitEntry({ conversationId: id, branchId, serial: ++revisitSerial.current, landing });
      const branchId = liveChat.branchId ?? "original";
      if (id === liveChat.conversationId && (branchId === target.branchId || sending.current || remoteRunning || reverting)) {
        playback.exit(false);
        closeAtlas(false);
        setSection("canvas");
        onLand(revisitLanding(target, branchId, liveExperiences, reverting
          ? "探索正在切换分支，暂时无法回到原分支。"
          : "这条探索正在运行，暂时无法切回原分支，已打开探索总览。"), branchId);
        onOpened();
        return;
      }
      void sync.openConversation(id, "atlas", { onOpened, onError, revisit: { target, onLand } });
    },
  });
  const atlasInterview = useAtlasInterview(accountId, connected, atlasOpen && !favorites.open && !aboutOpen && !debugMode && !tutorialEntry, refreshQuota);
  const activeRevisit = !playback.view && revisitEntry?.conversationId === chat.conversationId &&
    revisitEntry?.branchId === (chat.branchId ?? "original") ? revisitEntry : undefined;
  const historyView = historyItem && historyItem.title !== explorationTitle
    ? historyItems.map((item) => item === historyItem ? { ...item, title: explorationTitle } : item)
    : historyItems;

  const sync = useConversationSync({
    accountId, connected, quotaNotice, suspended,
    localRun, sending, viewId, viewRevision, detailRequest, nextTurn, pendingAtlasDetail,
    recoveryPlan, deletedConversations,
    pendingComposerSend: staging.pendingComposerSend,
    liveConversationId: liveChat.conversationId, remoteRunning,
    dispatch, setLocalError, setLoadError, setRemoteRunning, setRecovering, setRetrySubmission, setStopping, setOpening, setAtlasError, setSection,
    refreshHistory, clearHistoryError, invalidateHistory, recheckConnection: onReconnect,
    restore, startOver, showCurrentCanvas, showAtlas, closeAtlas,
    exitReplay: () => playback.exit(false),
    focusMain: () => window.requestAnimationFrame(() => workspaceMain.current?.focus()),
    confirmComposerSend: staging.confirmComposerSend,
    resumeStream: (...args) => resumeStreamRef.current(...args),
    cancelCurrentRequests: () => cancelRequestsRef.current(),
  });
  const runner = useProbeRunner({
    accountId, selection, suspended,
    localRun, sending, sendVersion, detailRequest, nextTurn, viewId, deletedConversations,
    recoveryPlan, debugRun,
    dispatch, setStreaming, setAnswerSubmitting, setStopping, setRemoteRunning, setRecovering, setRetrySubmission,
    setLoadError, setAnswerError, setSidebarOpen, setCanvasDraft,
    refreshHistory, refreshQuota,
    pendingComposerSend: staging.pendingComposerSend,
    confirmComposerSend: staging.confirmComposerSend,
    cancelPendingSend: staging.cancelPendingSend,
    draft: canvasDraft, stagedItems: staging.stagedItems,
    downloadConversation: sync.downloadConversation,
    reconcile: sync.reconcile,
    restore,
    chat, stopState: { stopping },
    onExplorationCreated: recordExploration,
    onForkAccepted: () => {
      setEditTarget(undefined);
      staging.clearStaging();
      setCanvasDraft("");
      follow.current = true;
    },
    hasReplaySession: () => Boolean(playback.session.current),
  });
  resumeStreamRef.current = (turnCount, conversationId, runId, remainingAttempts) => {
    void runner.streamTurn(turnCount, { conversationId, resume: { runId } }, false, remainingAttempts);
  };
  cancelRequestsRef.current = runner.cancelCurrentRequests;

  useLayoutEffect(() => {
    try { setHomeStickersVisible(localStorage.getItem(homeStickersKey) !== "hidden"); }
    catch { setHomeStickersVisible(true); }
  }, [homeStickersKey]);

  useLayoutEffect(() => {
    const read = () => {
      try { setSavedHomeDraft(localStorage.getItem(homeDraftKey) ?? ""); }
      catch { setSavedHomeDraft(""); }
    };
    const syncDraft = (event: StorageEvent) => {
      if (event.key === homeDraftKey || event.key === null) read();
    };
    read();
    window.addEventListener("storage", syncDraft);
    return () => window.removeEventListener("storage", syncDraft);
  }, [homeDraftKey]);

  useLayoutEffect(() => {
    setRecentConversationId(recentConversation(accountId));
  }, [accountId]);

  useLayoutEffect(() => {
    if (!historyConversationId || tutorialEntry) return;
    rememberRecentConversation(accountId, historyConversationId);
    setRecentConversationId(historyConversationId);
  }, [accountId, historyConversationId, tutorialEntry]);

  // 信纸动画不只在首次挂载时播放：每次回到「探索」页都重新触发，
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
    if (previous === undefined && (initialTab !== "start" || readWorkbenchLocation().conversationId)) return;
    if (window.matchMedia("(prefers-reduced-motion: no-preference)").matches) setLetterEntering(true);
  }, [section, initialTab]);

  useEffect(() => {
    if (!historyReady) return;
    for (const { id } of historyItems) recordExploration(id, hasHistoryBaseline.current);
    hasHistoryBaseline.current = true;
  }, [historyReady, historyItems, recordExploration]);

  const deskSection: DeskSection = aboutOpen ? "about" : favorites.open ? "studio" : atlasOpen ? "map" : "start";
  useLayoutEffect(() => {
    if (tutorialEntry) return;
    // 探索链接加载期间仍显示开始页，保留地址中的会话供同步逻辑读取。
    const conversationId = section === "canvas" ? historyConversationId : readWorkbenchLocation().conversationId;
    replaceWorkbenchTab(deskSection, conversationId);
  }, [deskSection, section, historyConversationId, tutorialEntry]);

  useLayoutEffect(() => {
    visibleDesk.current = deskSection;
    if (deskSection === "map") setMapBadge(false);
    if (deskSection === "studio") setStudioBadge(false);
  }, [deskSection]);

  const deskRef = useRef<DeskMotionState>({ section: deskSection, fromAbout: false, seq: 0 });
  deskRef.current = nextDeskMotion(deskRef.current, deskSection);
  const desk = deskRef.current;

  useLayoutEffect(() => {
    const node = workbenchLayoutRef.current;
    if (!node || !desk.fromAbout || desk.section === "about") return;
    if (typeof node.animate !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = node.animate(
      [{ opacity: 0.45, transform: "translateX(-22px)" }, { opacity: 1, transform: "translateX(0)" }],
      { duration: 280, easing: "cubic-bezier(.22, .86, .34, 1)" },
    );
    return () => animation.cancel();
  }, [desk.seq, desk.fromAbout, desk.section]);

  useEffect(() => {
    setDebugMode(debugEnabled());
  }, []);

  const startVisible = section === "start" && !aboutOpen && !favorites.open;
  const tutorialInvitationVisible = !compact && startVisible && tutorialDialog === "invitation";
  useEffect(() => {
    if (!startVisible) {
      tutorialShownOnStart.current = false;
      if (tutorialDialog === "invitation") setTutorialDialog(undefined);
      return;
    }
    if (compact || tutorialEntry || tutorialDialog || tutorialShownOnStart.current || tutorialOptedOut.current ||
      busy || historyOpen || helpOpen || sharePanel || debugEnabled()) return;
    const linked = readWorkbenchLocation().conversationId;
    if (linked && linked !== liveChat.conversationId) return;
    tutorialShownOnStart.current = true;
    if (shouldInviteToTutorial(accountId)) setTutorialDialog("invitation");
  }, [accountId, compact, startVisible, tutorialEntry, tutorialDialog, busy, historyOpen, helpOpen, sharePanel, liveChat.conversationId]);

  useEffect(() => {
    if (!tutorialEntry) return;
    onTutorialChange?.(true);
    return () => { onTutorialChange?.(false); };
  }, [onTutorialChange, tutorialEntry]);

  useEffect(() => {
    const root = document.documentElement;
    if (motionSlow && !tutorialEntry) root.dataset.motionSlow = "";
    else delete root.dataset.motionSlow;
    return () => { delete root.dataset.motionSlow; };
  }, [motionSlow, tutorialEntry]);

  useEffect(() => {
    if (suspended.current) return;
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
  }, [modelCatalog, tutorialEntry]);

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
    setEditTarget(undefined);
    setAnswerError("");
    setSidebarView("conversation");
    follow.current = true;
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
    setAtlasLaunchFlash(false);
    setSection("start");
    if (focus) startNav.current?.focus();
  }

  function showStart() {
    if (opening && pendingAtlasDetail.current === undefined) {
      ++detailRequest.current;
      setOpening(false);
    }
    replaceWorkbenchTab("start");
    setSidebarView("conversation");
    closeAtlas();
  }

  function showCurrentCanvas() {
    setSection("canvas");
    window.requestAnimationFrame(() => workspaceMain.current?.focus());
  }

  function openHomeCanvas() {
    if (hasCanvas) showCurrentCanvas();
    else if (recentCanvas) void sync.openConversation(recentCanvas.id, "atlas", { onError: setLoadError });
  }

  function toggleHomeStickers() {
    const visible = !homeStickersVisible;
    setHomeStickersVisible(visible);
    try { localStorage.setItem(homeStickersKey, visible ? "visible" : "hidden"); }
    catch { /* 浏览器拒绝写入时，仍可在当前页面切换。 */ }
  }

  function saveHomeDraft() {
    if (!homeDraft.trim()) return false;
    try {
      localStorage.setItem(homeDraftKey, homeDraft);
      setSavedHomeDraft(homeDraft);
      return true;
    } catch {
      return false;
    }
  }

  function clearHomeDraft() {
    try {
      const current = localStorage.getItem(homeDraftKey) ?? "";
      if (current !== savedHomeDraft) {
        setSavedHomeDraft(current);
        return false;
      }
      localStorage.removeItem(homeDraftKey);
      setSavedHomeDraft("");
      return true;
    } catch {
      return false;
    }
  }

  function showAtlas(error = "", flashLaunch = false) {
    setHistoryOpen(false);
    setAtlasError(error);
    setAtlasLaunchFlash(flashLaunch);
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
      ...(conversationId && { branchId: liveChat.branchId ?? "original" }),
      ...(!conversationId && { mode: "experiences" }),
    }, false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!canSend || editing || busy || sending.current || revertInFlight.current || playback.session.current) return;
    if (inResearch && (staging.stagedItems.length || staging.quotes.length)) {
      if (!latest || !chat.conversationId || staging.unavailableItems.size) return;
      if (compact && inputRef.current === document.activeElement) inputRef.current?.blur();
      setAnswerError("");
      setLoadError("");
      follow.current = true;
      const actions = staging.stagedItems.map(({ action }) => action);
      void runner.streamTurn(latest.id, { conversationId: chat.conversationId,
        branchId: liveChat.branchId ?? "original",
        ...(actions.length ? { canvasAction: { type: "submit_canvas", actions, ...(message && { message }) } } : { message }),
        ...(staging.quotes.length && { quotes: staging.quotes }),
        modelId: model?.id, reasoningLevel: reasoningLevel ?? undefined }, true);
      return;
    }
    if (!message) return;
    if (compact && inputRef.current === document.activeElement) inputRef.current?.blur();
    if (!inResearch && hasCanvas) {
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
    if (!compact) inputRef.current?.focus();
    inputRef.current?.form?.requestSubmit();
  }

  function collapseSidebar() {
    setSidebarOpen(false);
    if (!inResearch) {
      setSidebarView("conversation");
      return;
    }
    window.requestAnimationFrame(() => {
      if (compact) canvasSwitch.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
      else conversationToggle.current?.focus();
    });
  }

  function resumeTurn() {
    if (debugMode || playback.session.current || readOnly || !latest || !chat.conversationId || !chat.resumableRunId ||
        !connected || quotaNotice || busy || sending.current || revertInFlight.current) return;
    ++detailRequest.current;
    setLoadError("");
    follow.current = true;
    void runner.streamTurn(latest.id, { conversationId: chat.conversationId, resume: { runId: chat.resumableRunId } }, false);
  }

  const retryRunId = chat.activeRunId ?? (recoveryPlan.current?.conversationId === chat.conversationId
    ? recoveryPlan.current?.runId : undefined);

  function retryTurn() {
    const id = chat.conversationId;
    if (debugMode || playback.session.current || readOnly || !id || viewId.current !== id || !retryRunId ||
        !connected || quotaNotice || !latest || sending.current || opening || revertInFlight.current || stopping) return;
    ++detailRequest.current;
    setRemoteRunning(false);
    follow.current = true;
    void runner.streamTurn(latest.id, { conversationId: id, resume: { runId: retryRunId, retry: true } }, false);
  }

  function requestRevert(turnIndex: number) {
    const id = liveChat.conversationId;
    if (!id || viewId.current !== id || !canRevert || sending.current || revertInFlight.current ||
        playback.session.current || !liveChat.turns[turnIndex]?.revertible) return;
    const revision = Math.max(viewRevision.current, titleInfo?.revision ?? -1);
    setRevertError("");
    setRevertTarget({ id, turnIndex, revision, laterTurns: liveChat.turns.length - turnIndex - 1 });
  }

  function requestEdit(turnIndex: number) {
    const id = liveChat.conversationId;
    const turn = liveChat.turns[turnIndex];
    if (!id || viewId.current !== id || !canRevert || sending.current || revertInFlight.current ||
        playback.session.current || !turn?.revertible || turn.canvasSubmission || !turn.message) return;
    setLoadError("");
    follow.current = false;
    setEditTarget({ id, branchId: liveChat.branchId, revision: Math.max(viewRevision.current, titleInfo?.revision ?? -1), turnIndex, draft: turn.message });
  }

  function submitEdit() {
    if (!editing || !canSend || !canRevert || !model || sending.current || revertInFlight.current || playback.session.current) return;
    const { id, branchId, revision, turnIndex } = editing;
    const message = editing.draft.trim();
    if (!message || message === liveChat.turns[turnIndex]?.message.trim()) return;
    ++detailRequest.current;
    void runner.streamTurn(turnIndex + 1, { message, conversationId: id, branchId: branchId ?? "original", edit: { revision, turnIndex },
      modelId: model.id, reasoningLevel: reasoningLevel ?? undefined }, false);
  }

  async function switchBranch(branchId: string) {
    const id = liveChat.conversationId;
    if (!id || viewId.current !== id || !canRevert || sending.current || revertInFlight.current || playback.session.current) return;
    const revision = Math.max(viewRevision.current, titleInfo?.revision ?? -1);
    const attempt = ++detailRequest.current;
    const current = () => viewId.current === id && detailRequest.current === attempt && !deletedConversations.current.has(id);
    revertInFlight.current = true;
    setReverting(true);
    setRevisitEntry(undefined);
    setLoadError("");
    try {
      const { conversation } = await api<{ conversation: ConversationDetail }>("/api/conversations", { id, revision, branchId }, "POST", accountId);
      void saveLocalConversation(accountId, conversation).catch(() => setLocalError("无法保存到本机，联网后仍可查看。"));
      if (!current() || conversation.revision < viewRevision.current) return;
      runner.cancelCurrentRequests();
      setRetrySubmission(undefined);
      setEditTarget(undefined);
      setCanvasDraft("");
      setAnswerError("");
      staging.clearStaging();
      const saved = pendingModel(id) ?? conversation.modelSelection ?? browserSelection.current;
      setSelection(saved && concreteSelection(saved, modelCatalog.models));
      follow.current = false;
      sync.applyDetail(conversation);
      void refreshHistory();
    } catch (error) {
      if (!current()) return;
      setLoadError(error instanceof Error ? error.message : "暂时无法切换版本，请重试。");
      void sync.reconcile(id, true);
    } finally {
      revertInFlight.current = false;
      setReverting(false);
    }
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
        setEditTarget(undefined);
        setLoadError("");
        staging.restoreStaging(conversation.experiences, input);
        sync.applyDetail(conversation);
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
    setEditTarget(undefined);
    ++detailRequest.current;
    viewId.current = conversationId;
    viewRevision.current = -1;
    setOpening(false);
    dispatch({ type: "reset" });
    setRevisitEntry(undefined);
    if (!suspended.current) replaceActiveConversation(conversationId);
    setSelection(browserSelection.current);
    setRemoteRunning(false);
    setStopping(false);
    setSidebarOpen(false);
    setLoadError("");
    setAnswerError("");
    staging.clearStaging();
    setSidebarView("conversation");
    setCanvasDraft("");
    favorites.hide();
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

  function beginTutorial(entry: TutorialChapter) {
    setTutorialDialog(undefined);
    suspended.current = true;
    setAboutOpen(false);
    playback.exit(false);
    setTutorialEntry(entry);
  }

  function finishTutorial(outcome: "exited" | "completed") {
    tutorialShownOnStart.current = true;
    suspended.current = false;
    setTutorialEntry(undefined);
    const resetToStart = tutorialEntry === "intro" && outcome === "completed";
    if (resetToStart) {
      favorites.hide();
      setHomeDraft("");
      showStart();
    }
    window.requestAnimationFrame(() => {
      if (tutorialEntry !== "intro") moreTriggerRef.current?.focus({ preventScroll: true });
      else if (resetToStart || section === "start") inputRef.current?.focus({ preventScroll: true });
      else if (section === "map") atlasHeading.current?.focus({ preventScroll: true });
      else workspaceMain.current?.focus({ preventScroll: true });
    });
  }

  function closeTutorialDialog() {
    setTutorialDialog(undefined);
    window.requestAnimationFrame(() => {
      const target = tutorialDialog === "invitation" ? inputRef.current : moreTriggerRef.current;
      target?.focus({ preventScroll: true });
    });
  }

  function optOutOfTutorial() {
    tutorialOptedOut.current = true;
    rememberTutorialOptOut(accountId);
    closeTutorialDialog();
  }

  function restartDebug() {
    const message = lastDebugMessage.current || examples[0];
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
  const replayControls = (liveChat.hasReplay || playback.view) && <ReplayControls compact={compact}
    session={playback.view && replay ? { player: replay, status: playback.view.status } : undefined}
    entryRef={replayToggle} playButtonRef={replayControl} loading={playback.loading} disabled={busy}
    error={playback.error} onOpen={() => { void playback.open(); }} onExit={() => playback.exit()} />;
  const shareableCanvasId = section === "canvas" && !readOnly && !debugConversation && liveChat.turns.length > 0
    ? liveChat.conversationId : undefined;
  if (tutorialEntry) return <TutorialWorkbench chapter={tutorialEntry} changelog={changelog} onExit={finishTutorial} />;

  return (
    <div className={`workbench paper-desk${inResearch ? " canvas-workbench experience-workbench" : ""}`} ref={workbenchRoot}
      data-mobile-dock
      data-tutorial-scope={tutorialInvitationVisible ? "" : undefined} onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      if (historyOpen) closeHistory();
      else if (aboutOpen) {
        setAboutOpen(false);
        (compact ? moreTriggerRef : aboutNav).current?.focus({ preventScroll: true });
      } else if (favorites.open) favorites.close();
      else if (atlasOpen) showStart();
      else if (agentStatusOpen || (sidebarOpen && inResearch)) collapseSidebar();
      else if (readOnly) playback.exit();
    }}><UserAvatarProvider avatar={avatar ?? defaultUserAvatar}>
      <WorkspaceHeader inert={historyOpen} actions={<>
        {(inResearch || atlasOpen) && <button className="toolbar-button new-chat" type="button" onClick={() => {
          setAboutOpen(false);
          closeAtlas(false);
          startOver();
          setHomeDraft("");
          window.requestAnimationFrame(() => inputRef.current?.focus());
        }} aria-label="新建探索" title="新建探索">
          <Icon name="new" size={15} /> <span>新建探索</span>
        </button>}
        {!connected && <span className="offline-label" role="status">{checkingConnection ? "正在连接" : "连接未确认"}</span>}
        <QuotaIndicator quota={quota} connected={connected} accountName={accountName}
          onOpen={() => refreshQuota()} onLogout={() => { playback.exit(false); onLogout(); }} />
      </>}>
        <WorkspaceTabs active={aboutOpen ? "about" : favorites.open ? undefined : activeTab} startRef={startNav}
          mobileDock inExploration={section === "canvas" && !aboutOpen && !favorites.open}
          aboutRef={aboutNav} onAbout={() => setAboutOpen(true)}
          favorites={!aboutOpen && favorites.open} favoritesRef={favorites.tabRef}
          mapBadge={mapBadge} studioBadge={studioBadge}
          onFavorites={() => {
            setAboutOpen(false);
            if (!aboutOpen || !favorites.open) favorites.toggle();
          }}
          onSelect={(next) => {
            setAboutOpen(false);
            favorites.hide();
            if (next === "start") showStart(); else showAtlas();
          }}
          onManageShares={() => setSharePanel({ type: "manage" })}
          homeStickersVisible={homeStickersVisible} onToggleHomeStickers={toggleHomeStickers}
          onOpenHelp={() => setHelpOpen(true)} tutorialDialog moreTriggerRef={moreTriggerRef}
          highlightTutorialEntry={tutorialInvitationVisible}
          onTutorial={() => setTutorialDialog("catalog")} />
      </WorkspaceHeader>
      <div className="workbench-layout" ref={workbenchLayoutRef} hidden={aboutOpen}
        data-desk-motion={desk.fromAbout ? undefined : desk.motion}>
        {historyOpen && <button type="button" className={historyClosing ? "drawer-scrim is-closing" : "drawer-scrim"} tabIndex={-1} aria-label="关闭记录管理" onClick={closeHistory} />}
        {favorites.panel}
        {atlasOpen && !favorites.open && <ExplorationAtlas items={historyView} accountId={accountId} headingRef={atlasHeading}
          loading={historyLoading} loaded={historyLoaded} historyReady={historyReady} suspended={suspended}
          opening={opening} error={atlasError || historyError} offline={!connected}
          interview={debugMode ? undefined : { interview: atlasInterview, modelCatalog, defaultSelection: browserSelection.current }}
          interviewLaunchFlash={atlasLaunchFlash}
          onDismissInterviewLaunchFlash={() => setAtlasLaunchFlash(false)}
          onLoadDetail={sync.downloadPreview} onRename={renameConversation} onDelete={deleteConversation}
          onShare={(id) => setSharePanel({ type: "publish", id })}
          manageRef={manageRecords} managing={historyOpen} onManage={() => {
            setAtlasError("");
            setHistoryClosing(false);
            setHistoryOpen(true);
            void refreshHistory();
          }}
          onOpen={(id) => { void sync.openConversation(id, "atlas"); }} onTopic={startAtlasTopic} />}
        <main className="workbench-main" id="workbench-main" ref={workspaceMain} tabIndex={-1} hidden={atlasOpen || favorites.open} aria-busy={busy}>
          {inResearch && compact && <div className="compact-canvas-switch" ref={canvasSwitch}>
            <PaperSwitch label="探索视图" value={sidebarOpen ? "conversation" : "canvas"} options={[
              { value: "canvas", label: "画布" },
              { value: "conversation", label: staging.stagedItems.length || staging.quotes.length ? "对话 · 待发送" : "对话" },
            ]} onChange={(view) => {
              setSidebarOpen(view === "conversation");
            }} />
            {replayControls}
          </div>}
          {(inResearch || (compact && hasCanvas)) && <div className="experience-pane" hidden={!inResearch || (compact && sidebarOpen)}>
            <ExperienceGallery key={playback.view ? "replay-" + playback.view.pass : `live-${chat.conversationId ?? ""}-${chat.branchId ?? "original"}-${chat.revertedAtRevision ?? 0}-${activeRevisit?.serial ?? 0}`}
              landing={activeRevisit?.landing} compact={compact}
              collection={experiences ?? { query: chat.turns[0]?.message ?? "", revision: 0, groups: [], items: [], order: [] }}
              title={canvasTitle}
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
              favorites={favorites.gallery} onConsultPerson={favorites.consultPerson} onReadPerson={favorites.readPerson}
              overviewAction={(favorites.exploration || shareableCanvasId) && <>
                {favorites.exploration && <FavoriteButton {...favorites.exploration} label="收藏探索" />}
                {shareableCanvasId && <button type="button" className="paper-action canvas-share-button"
                  aria-haspopup="dialog" disabled={!connected || opening} title={!connected ? "联网后可分享探索" : undefined}
                  onClick={() => setSharePanel({ type: "publish", id: shareableCanvasId })}>
                  <Icon name="share" size={14} /><span>分享探索</span>
                </button>}
              </>} />
            {!compact && replayControls}
          </div>}
          <ConversationWorkspace inResearch={inResearch} sidebarOpen={sidebarOpen} sidebarView={sidebarView}
            compact={compact}
            follow={follow} conversationToggle={conversationToggle} conversationCollapse={conversationCollapse}
            stagedCount={readOnly ? 0 : staging.stagedItems.length + staging.quotes.length} onCollapse={collapseSidebar} onExpand={() => {
              setSidebarOpen(true);
              window.requestAnimationFrame(() => conversationCollapse.current?.focus());
            }} onSelect={(next) => next === "conversation" ? setSidebarView("conversation") : openAgentStatus()}
            modelUsage={modelUsage} lastContext={lastContext}
            agentKey={playback.view ? "replay-" + playback.view.pass : `${chat.conversationId ?? ""}-${chat.branchId ?? "original"}`}
            otherBranches={readOnly || debugMode ? undefined : chat.otherBranches}
            branchMenuDisabled={!canRevert} onSwitchBranch={(id) => { void switchBranch(id); }}
            turnProps={{ ...progress, turns: chat.turns, playbackView: Boolean(playback.view),
              experiences, canStage, debugMode, readOnly, connected, quotaNotice, busy, stopping, resumableRunId: chat.resumableRunId,
              ...staging, ...favorites.turnProps, onResume: resumeTurn, canRevert, onRevert: requestRevert, onEdit: requestEdit,
              onSwitchBranch: (id) => { void switchBranch(id); }, edit: editing && {
                turnIndex: editing.turnIndex, draft: editing.draft, error: loadError, canSubmit: canSend && canRevert,
                onChange: (draft) => { setEditTarget({ ...editing, draft }); setLoadError(""); },
                onCancel: () => { setEditTarget(undefined); setLoadError(""); }, onSubmit: submitEdit,
              } }}>
            <ComposerPanel
              accountId={accountId} inResearch={inResearch} atlasOpen={atlasOpen} opening={opening} readOnly={readOnly}
              busy={busy} hasCanvas={hasCanvas} homeCanvas={homeCanvas}
              homeDraftTools={section === "start" ? {
                saved: savedHomeDraft, save: saveHomeDraft, clear: clearHomeDraft,
              } : undefined}
              homeStickersVisible={homeStickersVisible} connected={connected}
              checkingConnection={checkingConnection} connectionError={connectionError}
              loadError={editing && !recovering ? "" : loadError} hasConversation={Boolean(chat.conversationId)} recovering={recovering}
              canSend={canSend && !editing} canStop={canStop} visibleStopping={visibleStopping} sendBlockedReason={sendBlockedReason}
              composerNotice={composerNotice} preferencesReady={preferencesReady} zhihuReady={zhihuReady}
              letterEntering={letterEntering} modelCatalog={modelCatalog} model={model} invalidReasoning={invalidReasoning} selection={selection}
              selectionLocked={selectionLocked} draft={draft} modelUsage={modelUsage} lastContext={lastContext}
              stagedItems={staging.stagedItems} unavailableItems={staging.unavailableItems}
              quotes={staging.quotes} onRemoveQuote={staging.removeQuote}
              canvasSendError={answerError}
              onRemoveItem={staging.removeStagedItem}
              inputRef={inputRef}
              onDraftChange={setDraft} onSubmit={submit} onStop={() => { void runner.stopRun(); }}
              onLetterSettled={() => setLetterEntering(false)}
              onReconcile={() => { if (chat.conversationId) sync.retryProgress(chat.conversationId); }}
              onRetry={!quotaNotice && !stopping && retryRunId ? retryTurn : undefined}
              onResume={!editing && !recovering && !quotaNotice && chat.resumableRunId ? resumeTurn : undefined}
              onResend={!quotaNotice && retrySubmission ? () => {
                if (busy || sending.current || playback.session.current) return;
                follow.current = true;
                runner.resendSubmission(retrySubmission);
              } : undefined}
              onChangeSelection={changeSelection}
              onOpenAvatar={section === "start" ? favorites.openAvatar : undefined}
              onOpenAgentStatus={() => {
                openAgentStatus();
                window.requestAnimationFrame(() => conversationCollapse.current?.focus());
              }}
              onShowCurrentCanvas={openHomeCanvas} onOpenNextStops={() => showAtlas("", true)}
              onReconnect={onReconnect} />
          </ConversationWorkspace>
        </main>
        {historyOpen && <HistoryPanel items={historyView} activeId={historyConversationId} loading={historyLoading} error={atlasError || historyError}
          disabled={opening} readOnly={!connected} notice={!connected ? "当前显示本机历史。可删除本机记录，联网后同步删除。" : ""}
          syncError={[deletionNotice, localError || cacheError].filter(Boolean).join(" ")}
          closing={historyClosing} onClose={closeHistory} onClosed={finishHistoryClose} onOpen={(id) => { void sync.openConversation(id, "atlas"); }}
          onRename={renameConversation} onDelete={deleteConversation} />}
      </div>
      {aboutOpen && <AboutPage changelog={changelog} />}
      {!aboutOpen && favorites.feedback}
      {revertTarget && <RevertDialog turnIndex={revertTarget.turnIndex} laterTurns={revertTarget.laterTurns}
        submitting={reverting} error={revertError} onClose={() => setRevertTarget(undefined)} onConfirm={() => void confirmRevert()} />}
      {sharePanel?.type === "publish" && <CanvasShareDialog key={sharePanel.id}
        accountId={accountId} conversationId={sharePanel.id} onClose={() => setSharePanel(undefined)} />}
      {sharePanel?.type === "manage" && <CanvasShareManager accountId={accountId}
        connected={connected} onClose={() => setSharePanel(undefined)} />}
      {helpOpen && <QaDialog onClose={() => setHelpOpen(false)} />}
      {tutorialInvitationVisible && <TutorialInvitation onOptOut={optOutOfTutorial} onClose={closeTutorialDialog} />}
      {tutorialDialog === "catalog" && <TutorialCatalog onStart={() => beginTutorial("intro")}
        onInterview={() => beginTutorial("interview")} onMessage={() => beginTutorial("message")}
        onGroupChat={() => beginTutorial("group-chat")} onClose={closeTutorialDialog} />}
      {debugMode && !atlasOpen && !aboutOpen && <DebugPanel slow={motionSlow} onSlow={() => setMotionSlow((slow) => !slow)} onRestart={restartDebug} />}
    </UserAvatarProvider></div>
  );
}
