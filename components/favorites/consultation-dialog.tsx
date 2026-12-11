"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ComposerQuestionDraft } from "@/components/agent/composer-questions";
import { AgentToolCall } from "@/components/agent/tool-call";
import { AgentWorkspace } from "@/components/agent/agent-workspace";
import type { AgentView } from "@/components/agent/agent-conversation";
import { RevertDialog } from "@/components/agent/turn-revert-dialog";
import { MessageComments } from "@/components/agent/message-comments";
import { ConsultationDraftChange } from "@/components/favorites/consultation-draft-change";
import { MessageQuoteDisclosure } from "@/components/agent/message-quotes";
import { messageQuoteCount, messageQuoteLimit } from "@/lib/message-quotes";
import { DraftQuoteMarks } from "@/components/favorites/draft-quote-marks";
import { DraftQuoteSelection } from "@/components/favorites/draft-quote-selection";
import { DraftUpdateHighlight } from "@/components/favorites/draft-update-highlight";
import { ShareDialog } from "@/components/shares/canvas-preview-dialog";
import { Icon } from "@/components/ui/icons";
import { PaperSwitch } from "@/components/ui/paper-switch";
import { useCompactWorkbench } from "@/hooks/use-compact-workbench";
import { TutorialNote } from "@/components/ui/tutorial-note";
import { ComposerSendButton } from "@/components/agent/agent-composer";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { api, ApiRequestError, readAgentTurnResult } from "@/lib/client/client-api";
import { copyText } from "@/lib/client/clipboard";
import { consultationReplayWindow, restoreRecordedConsultation, type ConsultationBranch,
  type ConsultationDrafts, type ConsultationTurn } from "@/lib/client/consultation-session";
import { agentQuestionReplyExtra, agentQuestionTextLimit, answerForQuestion, formatQuestionResponse,
  type AgentQuestion, type AgentQuestionResponse } from "@/lib/agent-questions";
import { consultationDraftLimit, consultationHistoryLimit, consultationMessageLimit, consultationOpeningMessage, consultationPath,
  consultationTimeoutMs, consultationTools, type ConsultationArchive, type ConsultationBranchHead, type ConsultationEvent, type ConsultationQuote,
  type ConsultationRecording, type ConsultationReplayTurn, type ConsultationTarget } from "@/lib/consultation";
import { consultationDraftDiff, consultationUpdatedParagraphs } from "@/lib/consultation-diff";
import { resolveModelSelection, type ModelCatalog, type ModelSelection } from "@/lib/model-options";
import { turnBranchNavigation } from "@/lib/turn-branches";
import { playDebugProbe } from "@/lib/client/debug-probe";
import { consultationTutorialNote, consultationTutorialQuote, consultationTutorialRounds, matchesConsultationQuote,
  matchesConsultationTutorialRound } from "@/lib/client/tutorial-consultation";

function followup(entry: AgentTurn["entries"][number]): AgentQuestion[] | undefined {
  if (entry.kind !== "tool" || entry.name !== consultationTools.ask || entry.error) return;
  const value = entry.output;
  if (!value || typeof value !== "object") return;
  if ("items" in value && Array.isArray(value.items) && value.items.length) return value.items as AgentQuestion[];
  if ("question" in value && typeof value.question === "string" && "options" in value &&
      Array.isArray(value.options) && value.options.every((option) => typeof option === "string")) {
    return [{ label: "请教问题", question: value.question.slice(0, agentQuestionTextLimit), type: "single_choice", options: value.options }];
  }
}

function questionGroup(turns: ConsultationTurn[], before = turns.length) {
  let index = before - 1;
  while (index >= 0 && turns[index].status !== "done") index--;
  const call = turns[index]?.entries.findLast((entry) => followup(entry));
  const items = call && followup(call);
  return call && items ? { id: call.id, items } : undefined;
}

function savedDraftOffset(draft: string, offset: number) {
  // textarea 的选区下标将 CRLF 计为一个字符。
  for (let index = draft.indexOf("\r\n"); index >= 0 && index < offset; index = draft.indexOf("\r\n", index + 2)) offset++;
  return offset;
}

async function recordedConsultation(accountId: string, target: ConsultationTarget, signal: AbortSignal) {
  let turns: ConsultationRecording[] = [];
  let branches: ConsultationBranchHead[] = [];
  const query = new URLSearchParams(target);
  for (;;) {
    const page = await api<ConsultationArchive>(`${consultationPath}?${query}`, undefined, "GET", accountId, { signal });
    turns = [...page.turns, ...turns];
    if (page.branches) branches = page.branches;
    if (page.nextBefore === undefined) return restoreRecordedConsultation(turns, branches);
    query.set("before", String(page.nextBefore));
  }
}

function lastRecordedId(turns: ConsultationTurn[]) {
  return turns.findLast((turn) => turn.status === "done" && turn.recordingId)?.recordingId ?? null;
}

async function submissionKey(request: object) {
  const bytes = new TextEncoder().encode(JSON.stringify(request));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function stillShowingReceivedDraft(drafts: ConsultationDrafts, turn: ConsultationTurn) {
  if (!turn.receivedDrafts?.length || drafts.current !== drafts.versions.length - 1) return false;
  const versions = [...turn.draftsBefore.versions, ...turn.receivedDrafts];
  return drafts.versions.length === versions.length && drafts.versions.every((version, index) => version === versions[index]);
}

export function ConsultationDialog({ target, sourceUrl, open, connected, accountId, modelCatalog, defaultSelection, incomingQuote,
  onClose, onModelUse, onTurnSaved, tutorial }: {
  target: ConsultationTarget; sourceUrl: string; open: boolean; connected: boolean; accountId: string;
  modelCatalog: ModelCatalog; defaultSelection?: ModelSelection;
  incomingQuote?: ConsultationQuote;
  onClose: () => void; onModelUse?: () => void; onTurnSaved?: () => void; tutorial?: () => void;
}) {
  const compact = useCompactWorkbench() && !tutorial;
  const [pane, setPane] = useState<"conversation" | "draft">("conversation");
  const [turns, setTurns] = useState<ConsultationTurn[]>([]);
  const [branchId, setBranchId] = useState("original");
  const [archives, setArchives] = useState<ConsultationBranch[]>([]);
  const [chat, setChat] = useState<string>(consultationOpeningMessage);
  const [quotes, setQuotes] = useState<ConsultationQuote[]>([]);
  const [view, setView] = useState<AgentView>("conversation");
  const [draftSelection, setDraftSelection] = useState<{ from: number; to: number; start: number; text: string }>();
  const [editingQuote, setEditingQuote] = useState<{
    quote: ConsultationQuote; selection: { from: number; to: number }; marker: HTMLButtonElement;
  }>();
  const [quoteNotice, setQuoteNotice] = useState("");
  const [questionDraft, setQuestionDraft] = useState<ComposerQuestionDraft>();
  const [drafts, setDrafts] = useState<ConsultationDrafts>({ versions: [], current: -1 });
  const [restored, setRestored] = useState(Boolean(tutorial));
  const [archiveError, setArchiveError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState("");
  const [draftPreview, setDraftPreview] = useState<string>();
  const [draftUpdate, setDraftUpdate] = useState<{ body: string; ranges: ReturnType<typeof consultationUpdatedParagraphs> }>();
  const [reviewing, setReviewing] = useState(false);
  const [draftPulse, setDraftPulse] = useState(0);
  const [copyStatus, setCopyStatus] = useState("");
  const [modelChoice, setModelChoice] = useState<ModelSelection>();
  const [editTarget, setEditTarget] = useState<{ id: number; draft: string }>();
  const [revertIndex, setRevertIndex] = useState<number>();
  const [commentOpen, setCommentOpen] = useState(false);
  const [compared, setCompared] = useState(false);
  const [copiedLesson, setCopiedLesson] = useState(false);
  const draftId = useId();
  const diffId = `${draftId}-diff`;
  const panelGroup = `${draftId}-attachments`;
  const draftInput = useRef<HTMLTextAreaElement>(null);
  const draftReview = useRef<HTMLButtonElement>(null);
  const lastDraftEditAt = useRef(-Infinity);
  const chatInput = useRef<HTMLTextAreaElement>(null);
  const handledQuote = useRef<ConsultationQuote | undefined>(undefined);
  const follow = useRef(true);
  const followDraft = useRef(true);
  const active = useRef<AbortController | undefined>(undefined);
  const movePending = useRef(false);
  const refreshOnOpen = useRef(false);
  const nextTurn = useRef(0);
  const editRevision = useRef(0);
  const draft = drafts.versions[drafts.current] ?? "";
  const draftBase = drafts.bases?.[drafts.current] ?? draft;
  const diff = useMemo(() => draftBase !== draft ? consultationDraftDiff(draftBase, draft) : undefined, [draftBase, draft]);
  const viewingDiff = reviewing && Boolean(diff);
  const showingDraftUpdate = draftPreview === undefined && !viewingDiff && drafts.current === drafts.versions.length - 1 && draftUpdate?.body === draft;
  const selection = resolveModelSelection(modelCatalog, modelChoice, defaultSelection);
  const canSend = restored && connected && !moving && Boolean(selection);
  const disabledReason = !connected ? "联网后可以继续请教。" : archiveError ? "暂时无法读取请教记录。"
    : !restored ? "正在读取请教记录…" : moving ? "正在更新对话…"
    : !selection ? modelCatalog.error ?? "模型尚未配置。" : "";
  const latest = turns.at(-1);
  const busy = latest?.status === "running";
  const canChange = restored && connected && !busy && !moving && !tutorial;
  const navigation = turnBranchNavigation(branchId, turns.map(({ id }) => String(id)), archives.map((branch) => ({
    id: branch.id, title: branch.turns.at(-1)?.message.slice(0, 80) || "请教开场", keys: branch.turns.map(({ id }) => String(id)),
  })));
  const pending = busy ? undefined : questionGroup(turns);
  const recordedRound = tutorial ? consultationTutorialRounds[turns.filter(({ status }) => status === "done").length] : undefined;
  const guidedAnswer = recordedRound?.response.answers?.find(({ question, answer }) =>
    answerForQuestion(questionDraft?.answers ?? [], question) !== answer);
  const lessonCanSend = Boolean(tutorial && !busy && matchesConsultationTutorialRound(recordedRound,
    { text: chat, answers: questionDraft?.group === pending?.id ? questionDraft?.answers : undefined }, quotes));
  const readyToCopy = Boolean(tutorial && !busy && drafts.versions.length === 2 && compared && drafts.current === 1);

  useEffect(() => {
    if (tutorial || !open || !connected || restored) return;
    const controller = new AbortController();
    setArchiveError(false);
    void recordedConsultation(accountId, target, controller.signal).then((session) => {
      if (controller.signal.aborted) return;
      nextTurn.current = session.lastTurnId;
      setBranchId(session.branchId);
      setArchives(session.archives);
      setTurns(session.turns);
      setDrafts(session.drafts);
      setChat(session.chat);
      setQuotes([]);
      setQuestionDraft(undefined);
      setRestored(true);
    }).catch(() => { if (!controller.signal.aborted) setArchiveError(true); });
    return () => controller.abort();
  }, [accountId, target, open, connected, restored, loadAttempt, tutorial]);

  useLayoutEffect(() => {
    const input = draftInput.current;
    if (draftPreview !== undefined && input && followDraft.current) input.scrollTop = input.scrollHeight;
  }, [draftPreview]);

  useLayoutEffect(() => {
    if (!draftPulse || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const glow = draftReview.current?.animate([
      { easing: "ease-out" },
      { backgroundColor: "var(--amber-wash)", borderColor: "color-mix(in srgb, var(--amber) 45%, var(--line))", offset: .24, easing: "ease-out" },
      {},
    ], 560);
    return () => glow?.cancel();
  }, [draftPulse]);

  function openQuoteEditor(index: number, selection: { from: number; to: number }, marker: HTMLButtonElement) {
    const quote = quotes[index];
    if (!quote || active.current) return;
    setDraftSelection(undefined);
    setEditingQuote((previous) => previous?.quote === quote ? undefined : { quote, selection, marker });
  }

  const addQuote = useCallback((quote: ConsultationQuote) => {
    setView("conversation");
    if (quotes.length >= messageQuoteCount) {
      setQuoteNotice(`每轮最多添加 ${messageQuoteCount} 段引用。`);
      return;
    }
    follow.current = true;
    setPane("conversation");
    setQuotes([...quotes, quote]);
    setQuoteNotice("");
    if (!turns.length && chat === consultationOpeningMessage) setChat("");
    requestAnimationFrame(() => {
      const input = chatInput.current;
      input?.closest(".compose-area")?.scrollIntoView({ block: "nearest" });
      input?.focus({ preventScroll: true });
    });
  }, [chat, quotes, turns.length]);

  function removeQuote(index?: number) {
    const remaining = index === undefined ? [] : quotes.filter((_, position) => position !== index);
    if (!remaining.length) {
      if (tutorial && !turns.length && !chat.trim()) setChat(consultationOpeningMessage);
      chatInput.current?.focus({ preventScroll: true });
    }
    setQuotes(remaining);
    setQuoteNotice("");
  }

  useEffect(() => {
    if (!restored || !incomingQuote || handledQuote.current === incomingQuote) return;
    handledQuote.current = incomingQuote;
    addQuote(incomingQuote);
  }, [restored, incomingQuote, addQuote]);

  function dismissDraftQuote() {
    setDraftSelection(undefined);
    setEditingQuote(undefined);
    setCommentOpen(false);
  }

  function updateTurn(id: number, event: Parameters<typeof reduceAgentTurn>[1], replay?: ConsultationReplayTurn) {
    setTurns((previous) => previous.map((turn) => turn.id === id ? reduceAgentTurn(replay ? { ...turn, replay } : turn, event) : turn));
  }

  async function send(response: AgentQuestionResponse, fromTurnId?: number) {
    if (!canSend || !selection || active.current || movePending.current) return;
    const message = formatQuestionResponse(response);
    const index = fromTurnId === undefined ? turns.length : turns.findIndex(({ id }) => id === fromTurnId);
    if (index < 0) return;
    const original = turns[index];
    const submittedQuotes = original ? original.quotes : quotes.length ? quotes : undefined;
    if (tutorial && (original || !matchesConsultationTutorialRound(recordedRound, response, submittedQuotes ?? []))) return;
    if (!message && !submittedQuotes?.length) return;
    if (original?.message.trim() === message) return;
    const retained = original ? turns.slice(0, index) : turns;
    const controller = new AbortController();
    active.current = controller;
    const editAtStart = editRevision.current;
    const id = nextTurn.current + 1;
    setMoveError("");
    const { replay, replayFrom } = consultationReplayWindow(retained, id);
    const history = replay.length ? [] : retained.filter((turn) => turn.status === "done").slice(-consultationHistoryLimit)
      .map((turn) => ({
        message: turn.message,
        quotes: turn.quotes,
        reply: turn.entries.filter((entry) => entry.kind === "assistant").map(({ text }) => text).join("\n").trim().slice(0, 900) || undefined,
        questions: turn.entries.map(followup).findLast(Boolean)?.map(({ question }) => question),
      }));
    const fields = {
      ...target, action: "chat", message: response.text, answers: response.answers, quotes: submittedQuotes, history, replay, modelId: selection.modelId,
      reasoningLevel: selection.reasoningLevel ?? undefined, sessionBranchId: original ? crypto.randomUUID() : branchId,
      previousId: lastRecordedId(retained) ?? undefined, currentBranch: { id: branchId, headId: lastRecordedId(turns) },
    };
    const previous = !original && latest?.status !== "done" ? latest : undefined;
    const carried = previous && stillShowingReceivedDraft(drafts, previous) ? previous : undefined;
    function requestFor(working: ConsultationDrafts) {
      const draft = working.versions[working.current] ?? "";
      const base = working.bases?.[working.current];
      return { ...fields, draft, draftBase: base === draft ? undefined : base };
    }
    const currentDrafts = original?.draftsBefore ?? drafts;
    let draftsBefore = carried?.draftsBefore ?? currentDrafts;
    let request = requestFor(draftsBefore);
    let recordingKey: string;
    try {
      recordingKey = tutorial ? `tutorial-${id}` : await submissionKey(request);
      if (carried && carried.recordingKey !== recordingKey) {
        draftsBefore = currentDrafts;
        request = requestFor(draftsBefore);
        recordingKey = await submissionKey(request);
      }
    } catch {
      if (active.current === controller) {
        active.current = undefined;
        setCopyStatus("暂时无法提交请教，请重试。");
      }
      return;
    }
    if (active.current !== controller) return;
    const retry = previous?.recordingKey === recordingKey ? previous : undefined;
    const recordingId = tutorial ? `tutorial-letter-${id}` : retry?.recordingId ?? crypto.randomUUID();
    const existingDrafts = retry === carried ? carried?.receivedDrafts ?? [] : [];
    let receivedDrafts = [...existingDrafts];
    let matchingDrafts = true;
    let draftCount = 0;
    let previousAgentDraft = request.draft;
    if (original) {
      setDrafts(draftsBefore);
      setEditTarget(undefined);
    }
    dismissDraftQuote();
    setReviewing(false);
    setDraftUpdate(undefined);
    follow.current = true;
    followDraft.current = true;
    nextTurn.current = id;
    setChat("");
    setQuotes([]);
    setQuoteNotice("");
    setCopyStatus("");
    setTurns([...retained, { id, message, status: "running", entries: [], draftsBefore, response, quotes: submittedQuotes, replayFrom,
      recordingId, recordingKey, receivedDrafts }]);
    let completedReplay: ConsultationReplayTurn | undefined;
    function restoreInput(error: string) {
      if (original) {
        setTurns(turns);
        setDrafts(drafts);
        setDraftUpdate(undefined);
        setEditTarget({ id: original.id, draft: response.text });
        setMoveError(error);
        return;
      }
      setChat(response.text);
      setQuotes(submittedQuotes ?? []);
    }
    function onEvent(event: ConsultationEvent): true | undefined {
      if (active.current !== controller) return true;
      if (event.type === "consultation.replay") {
        completedReplay = event.turn;
        return;
      }
      if (event.type === "consultation.draft.preview") {
        if (editRevision.current === editAtStart) {
          setDraftUpdate(undefined);
          setDraftPreview(event.body);
        }
        return;
      }
      if (event.type === "consultation.draft") {
        setDraftPreview(undefined);
        const before = previousAgentDraft;
        previousAgentDraft = event.body;
        const applied = matchingDrafts && existingDrafts[draftCount] === event.body;
        draftCount++;
        if (applied) return;
        matchingDrafts = false;
        receivedDrafts = [...receivedDrafts, event.body];
        setTurns((previous) => previous.map((turn) => turn.id === id ? { ...turn, receivedDrafts } : turn));
        const keepEdit = editRevision.current !== editAtStart;
        setDrafts((previous) => {
          const versions = [...previous.versions, event.body];
          return { ...previous, versions, current: keepEdit ? previous.current : versions.length - 1 };
        });
        const ranges = before.trim() ? consultationUpdatedParagraphs(before, event.body) : [];
        setDraftUpdate(ranges.length ? { body: event.body, ranges } : undefined);
        setCopyStatus(keepEdit ? "已写好新一版，可切换查看。" : "");
        if (tutorial && !before.trim()) window.requestAnimationFrame(() => { if (draftInput.current) draftInput.current.scrollTop = 0; });
        return;
      }
      if (event.type === "model.start" || event.type === "run.end" || event.type === "run.error" ||
          ((event.type === "tool.finish" || event.type === "model.finish") && event.error)) setDraftPreview(undefined);
      updateTurn(id, event, event.type === "run.end" ? completedReplay : undefined);
      if (event.type === "run.error") {
        if (event.error.code === "consultation_context_changed") refreshOnOpen.current = true;
        restoreInput(event.error.message);
      }
      if (event.type === "run.end") {
        if (original) {
          setArchives([{ id: branchId, turns, drafts }, ...archives]);
          setBranchId(request.sessionBranchId);
        }
        setQuestionDraft(undefined);
        if (request.draftBase !== undefined) setDrafts((previous) => ({
          ...previous, bases: { ...previous.bases, [draftsBefore.current]: request.draft },
        }));
        if (!tutorial) onTurnSaved?.();
      }
      if (event.type === "run.end" || event.type === "run.error") return true;
    }
    try {
      if (tutorial) {
        if (!recordedRound) return;
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const frames = reducedMotion ? recordedRound.frames.map((frame, index) => ({ ...frame, at: index * 12 })) : recordedRound.frames;
        await playDebugProbe(frames, controller.signal, onEvent);
      } else {
        await readAgentTurnResult<ConsultationEvent, true>(consultationPath, { ...request, operationId: recordingId }, accountId, {
          signal: controller.signal, timeoutMs: consultationTimeoutMs, errorPrefix: "consultation", onEvent,
        });
      }
    } catch (error) {
      if (active.current !== controller) return;
      setDraftPreview(undefined);
      if (error instanceof ApiRequestError && error.code === "consultation_context_changed") refreshOnOpen.current = true;
      const message = error instanceof Error ? error.message : "暂时无法继续请教，请重试。";
      updateTurn(id, { type: "run.error", error: { code: "consultation_request_failed", message } });
      restoreInput(message);
    } finally {
      if (active.current === controller) {
        active.current = undefined;
        if (!tutorial) onModelUse?.();
      }
    }
  }

  useEffect(() => () => {
    active.current?.abort();
    active.current = undefined;
  }, []);

  function close() {
    dismissDraftQuote();
    setReviewing(false);
    setQuoteNotice("");
    setView("conversation");
    setDraftPreview(undefined);
    setDraftUpdate(undefined);
    setEditTarget(undefined);
    setRevertIndex(undefined);
    setMoveError("");
    if (refreshOnOpen.current) {
      refreshOnOpen.current = false;
      setRestored(false);
    }
    if (active.current) {
      active.current.abort();
      active.current = undefined;
      if (tutorial && latest?.status === "running") {
        setTurns((previous) => previous.slice(0, -1));
        setDrafts(latest.draftsBefore);
        setChat(latest.response.text);
        setQuotes(latest.quotes ?? []);
      } else if (!tutorial) setRestored(false);
      onModelUse?.();
    }
    if (!turns.length && !chat.trim() && !quotes.length) setChat(consultationOpeningMessage);
    setPane("conversation");
    onClose();
  }

  async function moveBranch(action: { action: "switch_branch"; targetBranchId: string } | { action: "revert"; targetTurnId: string }) {
    movePending.current = true;
    setMoving(true);
    setMoveError("");
    try {
      await api<ConsultationBranchHead>(consultationPath, { ...target, ...action,
        currentBranch: { id: branchId, headId: lastRecordedId(turns) } }, "POST", accountId);
      return true;
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === "consultation_context_changed") refreshOnOpen.current = true;
      setMoveError(error instanceof Error ? error.message : "暂时无法更新请教对话，请重试。");
      return false;
    } finally {
      movePending.current = false;
      setMoving(false);
    }
  }

  async function switchBranch(id: string) {
    if (!canChange || active.current || movePending.current) return;
    const branch = archives.find((version) => version.id === id);
    if (!branch || !await moveBranch({ action: "switch_branch", targetBranchId: id })) return;
    follow.current = false;
    setArchives([{ id: branchId, turns, drafts }, ...archives.filter((version) => version.id !== id)]);
    setBranchId(id);
    setTurns(branch.turns);
    setDrafts(branch.drafts);
    setDraftUpdate(undefined);
    setChat("");
    setQuotes([]);
    setQuoteNotice("");
    dismissDraftQuote();
    setReviewing(false);
    setQuestionDraft(undefined);
    setCopyStatus("");
    setEditTarget(undefined);
  }

  async function revert() {
    if (revertIndex === undefined || !canChange || active.current || movePending.current) return;
    const turn = turns[revertIndex];
    if (!turn) return;
    const recorded = turns.slice(revertIndex).find((entry) => entry.status === "done" && entry.recordingId);
    if (recorded?.recordingId && !await moveBranch({ action: "revert", targetTurnId: recorded.recordingId })) return;
    follow.current = true;
    const retained = turns.slice(0, revertIndex);
    setTurns(retained);
    setDrafts(turn.draftsBefore);
    setDraftUpdate(undefined);
    setCopyStatus("");
    const questions = questionGroup(retained);
    setChat(turn.response.text);
    setQuotes(turn.quotes ?? []);
    setQuoteNotice("");
    dismissDraftQuote();
    setReviewing(false);
    setQuestionDraft(questions && turn.response.answers ? { group: questions.id, answers: turn.response.answers } : undefined);
    setEditTarget(undefined);
    setRevertIndex(undefined);
    requestAnimationFrame(() => chatInput.current?.focus());
  }

  function edit(text: string) {
    dismissDraftQuote();
    if (showingDraftUpdate) setDraftUpdate(undefined);
    editRevision.current++;
    setCopyStatus("");
    setDraftPreview(undefined);
    const now = performance.now();
    const base = draftPreview ?? draftBase;
    if (text === base) lastDraftEditAt.current = -Infinity;
    else {
      if (now - lastDraftEditAt.current >= 600) setDraftPulse((value) => value + 1);
      lastDraftEditAt.current = now;
    }
    setDrafts(({ versions, current, bases }) => {
      const index = draftPreview === undefined ? Math.max(0, current) : versions.length;
      const next = [...versions];
      next[index] = text;
      return { versions: next, current: index, bases: { ...bases, [index]: bases?.[index] ?? draftPreview ?? versions[index] ?? "" } };
    });
  }

  function showVersion(change: number) {
    dismissDraftQuote();
    if (showingDraftUpdate) setDraftUpdate(undefined);
    setReviewing(false);
    editRevision.current++;
    setCopyStatus("");
    setDraftPreview(undefined);
    if (tutorial && change < 0) setCompared(true);
    setDrafts((previous) => ({ ...previous, current: previous.current + change }));
  }

  function toggleDiff() {
    dismissDraftQuote();
    if (showingDraftUpdate) setDraftUpdate(undefined);
    setReviewing(!viewingDiff);
    if (compact && !viewingDiff) setPane("draft");
  }

  function selectTutorialParagraph() {
    const input = draftInput.current;
    if (!input) return;
    const { start: from, text } = consultationTutorialQuote;
    const to = from + text.length;
    input.focus({ preventScroll: true });
    input.scrollTop = 0;
    input.setSelectionRange(from, to);
    setDraftSelection({ from, to, start: from, text });
  }

  if (!open) return null;
  const guideStep = busy ? "reply" : copiedLesson ? "complete" : lessonCanSend ? "send"
    : guidedAnswer ? "question" : drafts.versions.length === 2 ? !compared ? "earlier" : drafts.current === 0 ? "latest" : "copy"
      : commentOpen ? "comment" : draftSelection ? "quote" : "select";
  const guidedQuestionIndex = guidedAnswer && recordedRound?.response.answers
    ? recordedRound.response.answers.indexOf(guidedAnswer) : undefined;
  const guideNote = tutorial ? consultationTutorialNote({
    step: guideStep,
    turnsCount: turns.length,
    questionIndex: guidedQuestionIndex,
    hasQuotes: quotes.length > 0,
  }) : undefined;
  const editingQuoteIndex = editingQuote ? quotes.indexOf(editingQuote.quote) : -1;
  return <ShareDialog title="写消息给作者" size="wide" className={`consultation-dialog${tutorial ? " consultation-tutorial" : ""}${compact ? " is-single-pane" : ""}`}
    closeLabel="关闭窗口" closeOnBackdrop={false} onClose={close} tutorialScope={Boolean(tutorial)}>
    {compact && <div className="agent-mobile-switch"><PaperSwitch label="写信视图" value={pane}
      options={[{ value: "conversation", label: "对话" }, { value: "draft", label: drafts.versions.length ? `草稿 · ${drafts.versions.length}` : "草稿" }]}
      onChange={(next) => {
        dismissDraftQuote();
        setPane(next);
      }} /></div>}
    <div className="consultation-layout" data-pane={compact ? pane : undefined}>
      <section className="consultation-paper" aria-label="草稿" aria-busy={draftPreview !== undefined}>
        <header className="consultation-paper-head">
          <label htmlFor={draftId}>草稿</label>
          <div className="consultation-paper-actions">
            {drafts.versions.length > 1 && <div className="consultation-versions" role="group" aria-label="草稿版本">
              <button type="button" className="icon-button" aria-label="上一版草稿" disabled={drafts.current <= 0}
                data-tutorial-highlight={tutorial && guideStep === "earlier" ? "target" : undefined} onClick={() => showVersion(-1)}>
                <Icon name="chevron" size={15} />
              </button>
              <span aria-live="polite">{drafts.current + 1} / {drafts.versions.length}</span>
              <button type="button" className="icon-button" aria-label="下一版草稿" disabled={drafts.current >= drafts.versions.length - 1}
                data-tutorial-highlight={tutorial && guideStep === "latest" ? "target" : undefined} onClick={() => showVersion(1)}>
                <Icon name="chevron" size={15} />
              </button>
            </div>}
            {diff && <button type="button" className="paper-action consultation-review" ref={draftReview}
              aria-controls={diffId} aria-expanded={viewingDiff} onClick={toggleDiff}>
              <Icon name="eye" size={14} />{viewingDiff ? "返回正文" : "查看改动"}
            </button>}
          </div>
        </header>
        <div className="consultation-draft-editor">
          <textarea id={draftId} ref={draftInput} hidden={viewingDiff} value={draftPreview ?? draft} disabled={!restored} readOnly={Boolean(tutorial)}
            data-tutorial-highlight={tutorial && guideStep === "select" ? "target" : undefined} onChange={(event) => edit(event.currentTarget.value)}
            onSelect={(event) => {
              if (busy || editingQuote || (tutorial && recordedRound?.quote === undefined) || event.currentTarget !== document.activeElement) return;
              const { value, selectionStart, selectionEnd } = event.currentTarget;
              const raw = value.slice(selectionStart, selectionEnd);
              const from = selectionStart + raw.length - raw.trimStart().length;
              const to = selectionStart + raw.trimEnd().length;
              const start = savedDraftOffset(draft, from);
              const end = savedDraftOffset(draft, to);
              const text = draft.slice(start, end);
              setDraftSelection(text && text.length <= messageQuoteLimit ? { from, to, start, text } : undefined);
            }}
            onKeyDown={(event) => {
              if (draftSelection && event.key === "Escape" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                dismissDraftQuote();
                event.currentTarget.setSelectionRange(event.currentTarget.selectionEnd, event.currentTarget.selectionEnd);
              }
            }}
            onScroll={(event) => {
              const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
              followDraft.current = scrollHeight - scrollTop - clientHeight <= 12;
            }}
            maxLength={consultationDraftLimit} placeholder="草稿会写在这里，也可以直接编辑。" />
          {showingDraftUpdate && <DraftUpdateHighlight key={drafts.current} input={draftInput} ranges={draftUpdate.ranges}
            onEnd={() => setDraftUpdate(undefined)} />}
          {diff && <div id={diffId} className="consultation-diff" role="region" aria-label="草稿改动" tabIndex={0} hidden={!viewingDiff}>
            {viewingDiff && diff.parts.map(({ kind, text }, index) => kind === "same" ? text : kind === "removed"
              ? <del key={index} className="consultation-diff-removed"><span className="visually-hidden">删除：</span>{text}</del>
              : <ins key={index} className="consultation-diff-added"><span className="visually-hidden">新增：</span>{text}</ins>)}
          </div>}
          {!viewingDiff && !busy && quotes.some(({ source }) => source === "draft") &&
            <DraftQuoteMarks input={draftInput} draft={draft} quotes={quotes} editingIndex={editingQuoteIndex} onOpen={openQuoteEditor} />}
        </div>
        {draftSelection && !busy && <DraftQuoteSelection input={draftInput} selection={draftSelection}
          tutorialComment={tutorial ? consultationTutorialQuote.comment : undefined} onCommentOpen={tutorial ? () => setCommentOpen(true) : undefined}
          onDismiss={dismissDraftQuote} onAdd={(comment) => {
            const { start, text } = draftSelection;
            dismissDraftQuote();
            const quote = { source: "draft", start, text, comment } as const;
            if (tutorial && !matchesConsultationQuote(quote)) {
              setQuoteNotice("请选中称呼下方的完整第一段。");
              return;
            }
            if (tutorial && comment !== consultationTutorialQuote.comment) {
              setQuoteNotice("请使用便签里的示例评论。");
              return;
            }
            addQuote(quote);
          }} />}
        {editingQuote && editingQuoteIndex >= 0 && !busy && <DraftQuoteSelection key={editingQuoteIndex}
          input={draftInput} selection={editingQuote.selection} editing={{ marker: editingQuote.marker, comment: editingQuote.quote.comment }}
          onDismiss={dismissDraftQuote} onAdd={(comment) => {
            setQuotes((previous) => previous.map((quote) => quote === editingQuote.quote ? { ...quote, comment } : quote));
            dismissDraftQuote();
          }} />}
        <footer className="consultation-paper-footer">
          <div className="consultation-paper-actions">
            <button type="button" className="paper-action consultation-copy" disabled={draftPreview !== undefined || !draft.trim() || Boolean(tutorial && !readyToCopy)}
              data-tutorial-highlight={tutorial && guideStep === "copy" ? "target" : undefined} onClick={async () => {
              const copied = await copyText(draft);
              setCopyStatus(copied ? "已复制草稿" : "复制失败，可以选中草稿文字手动复制。");
              if (tutorial && copied) setCopiedLesson(true);
            }}>复制草稿</button>
            <a className="text-button" href={sourceUrl} target="_blank" rel="noreferrer"><Icon name="external" size={14} />查看知乎原文</a>
          </div>
          <p className="consultation-copy-status" role="status">{draftPreview !== undefined ? "正在写草稿…" : quoteNotice || copyStatus}</p>
        </footer>
      </section>
      <AgentWorkspace turns={turns} follow={follow} statusKey={branchId} view={view} onViewChange={setView} active={!compact || pane === "conversation"}
        renderUserContext={(turn) => (turn.status === "done" || turn.status === "running") && turn.quotes?.length
          ? <MessageQuoteDisclosure quotes={turn.quotes} /> : null}
        opening={restored && !turns.length && !quotes.length && <div className="consultation-context">
          <h3>以下内容会被直接参考</h3>
          <dl>
            <dt>人物经历</dt><dd>各阶段的经历和原文摘录</dd>
            <dt>原探索对话</dt><dd>最初的问题和近三轮对话</dd>
            <dt>画布索引</dt><dd>当前画布上的卡片目录</dd>
          </dl>
          <p>聊过的背景可以略过，直接提问。</p>
        </div>}
        branches={navigation.otherBranches} controlsDisabled={!canChange} onSwitchBranch={(id) => { void switchBranch(id); }}
        questionsFor={(index) => questionGroup(turns, index)?.items}
        controlsFor={(turn, index) => {
          if (tutorial || turn.status === "running") return;
          const versions = navigation.turnVersions?.[index];
          return {
            edit: { enabled: canChange, hint: !connected ? "联网后可编辑" : "请教空闲后可编辑",
              onEdit: () => { follow.current = false; setEditTarget({ id: turn.id, draft: turn.message }); } },
            revert: { enabled: canChange, hint: !connected ? "联网后可撤回" : busy ? "请教空闲后可撤回" : undefined,
              onRevert: () => { setMoveError(""); setRevertIndex(index); } },
            editing: editTarget?.id === turn.id ? {
              draft: editTarget.draft, error: "", busy, canSubmit: canSend && canChange, maxLength: consultationMessageLimit + agentQuestionReplyExtra,
              onChange: (draft) => setEditTarget({ id: turn.id, draft }),
              onCancel: () => setEditTarget(undefined),
              onSubmit: () => { void send({ text: editTarget.draft.trim() }, turn.id); },
            } : undefined,
            versions: versions && { value: versions, enabled: canChange, onSelect: (id) => { void switchBranch(id); } },
          };
        }}
        notice={(disabledReason || moveError) && <p className="consultation-offline" role="status">
          {disabledReason || moveError}
          {connected && archiveError && <> <button type="button" className="text-button" onClick={() => setLoadAttempt((value) => value + 1)}>重试</button></>}
        </p>}
        renderTool={(call, { ended }) => {
          if (call.name === consultationTools.write || call.name === consultationTools.edit) {
            return <AgentToolCall call={call} ended={ended} icon="edit"
              result={call.error ? null : <p className="tool-result-note">{call.output ? "已写入草稿。" :
                ended ? "写稿中断。" : "正在写入草稿…"}</p>} />;
          }
          const items = followup(call);
          if (items) return <AgentToolCall call={call} ended={ended} icon="question"
            result={<ul className="agent-question-receipt">{items.map(({ question }) => <li key={question}>{question}</li>)}</ul>} />;
        }}
        composerProps={{
          draft: chat, onDraftChange: setChat, onSubmitAnswers: (text, answers) => {
            void send({ text, answers: answers.length ? answers : undefined });
          },
          models: modelCatalog.models, selection, onChangeSelection: setModelChoice, busy, disabled: !canSend,
          readOnlyDraft: Boolean(tutorial), selectionLocked: tutorial ? true : undefined,
          hasAttachments: Boolean(quotes.length),
          leading: (diff || quotes.length > 0) && <div className="composer-message-attachments">
            {diff && <ConsultationDraftChange removed={diff.removed} added={diff.added} diffId={diffId} expanded={viewingDiff}
              onToggle={toggleDiff} panelGroup={panelGroup} />}
            {quotes.length > 0 && <MessageComments quotes={quotes} disabled={busy || Boolean(editTarget)} onRemove={removeQuote} panelGroup={panelGroup} />}
          </div>,
          inputRef: chatInput, inputDisabled: !canSend || busy || Boolean(editTarget),
          sendDisabled: tutorial ? !lessonCanSend : editTarget ? true : undefined,
          action: tutorial && <ComposerSendButton disabled={!lessonCanSend} highlightSend={lessonCanSend} title="发送这一轮"
            label={pending && questionDraft?.answers.length ? `发送 ${questionDraft.answers.length} 项回答` : "发送消息"} />,
          maxLength: chat.length > consultationMessageLimit ? consultationMessageLimit + agentQuestionReplyExtra : consultationMessageLimit,
          disabledReason, placeholder: quotes.length ? "补充一句（选填）" : pending ? "也可以补充你想问的事…" : "想问什么，或想怎么改？",
          questions: pending && { ...pending,
            guidedOption: tutorial && typeof guidedAnswer?.answer === "string" ? guidedAnswer.answer : undefined,
            answers: questionDraft?.group === pending.id ? questionDraft.answers : [],
            onChange: (answers) => setQuestionDraft({ group: pending.id, answers }) },
        }} />
    </div>
    {tutorial && guideNote && <TutorialNote chapter={guideNote.chapter} completed={guideStep === "complete"}
      pageKey={`${turns.length}:${guideStep}:${guidedAnswer?.question ?? ""}`}
      title={guideNote.title} targetSelector="[data-tutorial-highlight]:not(:disabled)" scrollTarget
      actions={guideStep === "select" ? <button className="tutorial-action" type="button" onClick={selectTutorialParagraph}>选中第一段</button>
        : guideStep === "complete" && <button className="tutorial-action" type="button" onClick={tutorial}><Icon name="check" size={15} />完成教程</button>}>
      {guideNote.paragraphs.map((text, index) => <p key={index}>{text}</p>)}
    </TutorialNote>}
    {revertIndex !== undefined && <RevertDialog turnIndex={revertIndex} laterTurns={turns.length - revertIndex - 1}
      submitting={moving} error={connected ? moveError : "联网后可撤回。"}
      description={<>将回到第 {revertIndex + 1} 轮发送前，清除本轮
        {revertIndex < turns.length - 1 && <>及之后的 <strong>{turns.length - revertIndex - 1}</strong> 轮</>}
        对话，并恢复当时的草稿。原消息会回到底部输入框。</>}
      onClose={() => { setMoveError(""); setRevertIndex(undefined); }} onConfirm={() => { void revert(); }} />}
  </ShareDialog>;
}
