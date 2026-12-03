"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ComposerQuestionDraft } from "@/components/agent/composer-questions";
import { AgentToolCall } from "@/components/agent/tool-call";
import { AgentWorkspace } from "@/components/agent/agent-workspace";
import type { AgentView } from "@/components/agent/agent-conversation";
import { RevertDialog } from "@/components/agent/turn-revert-dialog";
import { ConsultationComments } from "@/components/favorites/consultation-comments";
import { ConsultationDraftChange } from "@/components/favorites/consultation-draft-change";
import { ConsultationQuotes } from "@/components/favorites/consultation-quotes";
import { DraftQuoteMarks } from "@/components/favorites/draft-quote-marks";
import { DraftQuoteSelection } from "@/components/favorites/draft-quote-selection";
import { ShareDialog } from "@/components/shares/canvas-preview-dialog";
import { Icon } from "@/components/ui/icons";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { readAgentTurnResult } from "@/lib/client/client-api";
import { copyText } from "@/lib/client/clipboard";
import { consultationReplayWindow, restoreConsultationSession, type ConsultationBranch, type ConsultationDrafts, type ConsultationSession,
  type ConsultationTurn } from "@/lib/client/consultation-session";
import { localConsultation, saveLocalConsultation } from "@/lib/client/local-history";
import { agentQuestionReplyExtra, agentQuestionTextLimit, formatQuestionResponse,
  type AgentQuestion, type AgentQuestionResponse } from "@/lib/agent-questions";
import { consultationDraftLimit, consultationHistoryLimit, consultationMessageLimit, consultationOpeningMessage, consultationPath,
  consultationQuoteCount, consultationQuoteLimit, consultationTimeoutMs, consultationTools, type ConsultationEvent, type ConsultationQuote,
  type ConsultationReplayTurn, type ConsultationTarget } from "@/lib/consultation";
import { consultationDraftDiff } from "@/lib/consultation-diff";
import { resolveModelSelection, type ModelCatalog, type ModelSelection } from "@/lib/model-options";
import { turnBranchNavigation } from "@/lib/turn-branches";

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

export function ConsultationDialog({ target, sourceUrl, open, connected, accountId, modelCatalog, defaultSelection, incomingQuote, onClose, onModelUse }: {
  target: ConsultationTarget; sourceUrl: string; open: boolean; connected: boolean; accountId: string;
  modelCatalog: ModelCatalog; defaultSelection?: ModelSelection;
  incomingQuote?: ConsultationQuote;
  onClose: () => void; onModelUse?: () => void;
}) {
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
  const [restored, setRestored] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [draftPreview, setDraftPreview] = useState<string>();
  const [reviewing, setReviewing] = useState(false);
  const [draftPulse, setDraftPulse] = useState(0);
  const [copyStatus, setCopyStatus] = useState("");
  const [modelChoice, setModelChoice] = useState<ModelSelection>();
  const [editTarget, setEditTarget] = useState<{ id: number; draft: string }>();
  const [revertIndex, setRevertIndex] = useState<number>();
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
  const nextTurn = useRef(0);
  const editRevision = useRef(0);
  const savedSession = useRef<ConsultationSession | undefined>(undefined);
  const draft = drafts.versions[drafts.current] ?? "";
  const draftBase = drafts.bases?.[drafts.current] ?? draft;
  const diff = useMemo(() => draftBase !== draft ? consultationDraftDiff(draftBase, draft) : undefined, [draftBase, draft]);
  const viewingDiff = reviewing && Boolean(diff);
  const selection = resolveModelSelection(modelCatalog, modelChoice, defaultSelection);
  const canSend = restored && connected && Boolean(selection);
  const disabledReason = !restored ? "正在读取本机的请教记录…" : !connected ? "联网后可以继续请教。"
    : !selection ? modelCatalog.error ?? "模型尚未配置。" : "";
  const latest = turns.at(-1);
  const busy = latest?.status === "running";
  const canChange = restored && connected && !busy;
  const navigation = turnBranchNavigation(branchId, turns.map(({ id }) => String(id)), archives.map((branch) => ({
    id: branch.id, title: branch.turns.at(-1)?.message.slice(0, 80) || "请教开场", keys: branch.turns.map(({ id }) => String(id)),
  })));
  const pending = busy ? undefined : questionGroup(turns);

  useEffect(() => {
    let cancelled = false;
    void localConsultation(accountId, target).then((record) => {
      if (!record || cancelled) return;
      const session = restoreConsultationSession(record);
      savedSession.current = session;
      nextTurn.current = session.lastTurnId;
      setBranchId(session.branchId);
      setArchives(session.archives);
      setTurns(session.turns);
      setDrafts(session.drafts);
      setChat(session.chat);
      setQuotes(session.quotes ?? []);
      setQuestionDraft(session.questionDraft);
    }).catch(() => { if (!cancelled) setStorageError(true); })
      .finally(() => { if (!cancelled) setRestored(true); });
    return () => { cancelled = true; };
  }, [accountId, target]);

  useLayoutEffect(() => {
    if (!restored) return;
    const previous = savedSession.current;
    if (!previous && !turns.length && !drafts.versions.length && !questionDraft && !quotes.length && chat === consultationOpeningMessage) return;
    if (previous?.branchId === branchId && previous.archives === archives && previous.drafts === drafts &&
        previous.chat === chat && previous.quotes === quotes && previous.questionDraft === questionDraft) {
      const lastSavedTurn = previous.turns.at(-1);
      // 流式片段完成后统一保存，已写入的草稿仍在收到时立即保存。
      if (previous.turns === turns || (lastSavedTurn?.status === "running" && latest?.status === "running" && lastSavedTurn.id === latest.id)) return;
    }
    const session = { branchId, archives, turns, drafts, chat, quotes, questionDraft, lastTurnId: nextTurn.current };
    savedSession.current = session;
    void saveLocalConsultation(accountId, target, session).then(() => setStorageError(false), () => setStorageError(true));
  }, [accountId, target, restored, branchId, archives, turns, latest, drafts, chat, quotes, questionDraft]);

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

  function addQuote(quote: ConsultationQuote) {
    setView("conversation");
    if (quotes.length >= consultationQuoteCount) {
      setQuoteNotice(`每轮最多添加 ${consultationQuoteCount} 段引用。`);
      return;
    }
    follow.current = true;
    setQuotes([...quotes, quote]);
    setQuoteNotice("");
    if (!turns.length && chat === consultationOpeningMessage) setChat("");
    requestAnimationFrame(() => {
      const input = chatInput.current;
      input?.closest(".compose-area")?.scrollIntoView({ block: "nearest" });
      input?.focus({ preventScroll: true });
    });
  }

  function removeQuote(index?: number) {
    const remaining = index === undefined ? [] : quotes.filter((_, position) => position !== index);
    if (!remaining.length) chatInput.current?.focus({ preventScroll: true });
    setQuotes(remaining);
    setQuoteNotice("");
  }

  useEffect(() => {
    if (!restored || !incomingQuote || handledQuote.current === incomingQuote) return;
    handledQuote.current = incomingQuote;
    addQuote(incomingQuote);
  }, [restored, incomingQuote]);

  function dismissDraftQuote() {
    setDraftSelection(undefined);
    setEditingQuote(undefined);
  }

  function updateTurn(id: number, event: Parameters<typeof reduceAgentTurn>[1], replay?: ConsultationReplayTurn) {
    setTurns((previous) => previous.map((turn) => turn.id === id ? reduceAgentTurn(replay ? { ...turn, replay } : turn, event) : turn));
  }

  async function send(response: AgentQuestionResponse, fromTurnId?: number) {
    if (!canSend || !selection || active.current) return;
    const message = formatQuestionResponse(response);
    const index = fromTurnId === undefined ? turns.length : turns.findIndex(({ id }) => id === fromTurnId);
    if (index < 0) return;
    const original = turns[index];
    const submittedQuotes = original ? original.quotes : quotes.length ? quotes : undefined;
    if (!message && !submittedQuotes?.length) return;
    if (original?.message.trim() === message) return;
    const retained = original ? turns.slice(0, index) : turns;
    const draftsBefore = original?.draftsBefore ?? drafts;
    const draftIndex = draftsBefore.current;
    const submittedDraft = draftsBefore.versions[draftIndex] ?? "";
    const base = draftsBefore.bases?.[draftIndex] ?? submittedDraft;
    if (original) {
      setArchives([{ id: branchId, turns, drafts }, ...archives]);
      setBranchId(crypto.randomUUID());
      setDrafts(draftsBefore);
      setEditTarget(undefined);
    }
    dismissDraftQuote();
    setReviewing(false);
    const controller = new AbortController();
    active.current = controller;
    follow.current = true;
    followDraft.current = true;
    const editAtStart = editRevision.current;
    const id = ++nextTurn.current;
    const { replay, replayFrom } = consultationReplayWindow(retained, id);
    const history = replay.length ? [] : retained.filter((turn) => turn.status === "done").slice(-consultationHistoryLimit)
      .map((turn) => ({
        message: turn.message,
        quotes: turn.quotes,
        reply: turn.entries.filter((entry) => entry.kind === "assistant").map(({ text }) => text).join("\n").trim().slice(0, 900) || undefined,
        questions: turn.entries.map(followup).findLast(Boolean)?.map(({ question }) => question),
      }));
    setChat("");
    setQuotes([]);
    setQuoteNotice("");
    setCopyStatus("");
    setTurns([...retained, { id, message, status: "running", entries: [], draftsBefore, response, quotes: submittedQuotes, replayFrom }]);
    let completedReplay: ConsultationReplayTurn | undefined;
    function restoreInput() {
      setChat(response.text);
      setQuotes(submittedQuotes ?? []);
    }
    try {
      await readAgentTurnResult<ConsultationEvent, true>(consultationPath, {
        ...target, action: "chat", message: response.text, answers: response.answers, quotes: submittedQuotes, history,
        draft: submittedDraft, draftBase: base === submittedDraft ? undefined : base, replay, modelId: selection.modelId,
        reasoningLevel: selection.reasoningLevel ?? undefined,
      }, accountId, {
        signal: controller.signal, timeoutMs: consultationTimeoutMs, errorPrefix: "consultation",
        onEvent(event) {
          if (active.current !== controller) return true;
          if (event.type === "consultation.replay") {
            completedReplay = event.turn;
            return;
          }
          if (event.type === "consultation.draft.preview") {
            if (editRevision.current === editAtStart) setDraftPreview(event.body);
            return;
          }
          if (event.type === "consultation.draft") {
            setDraftPreview(undefined);
            const keepEdit = editRevision.current !== editAtStart;
            setDrafts((previous) => {
              const versions = [...previous.versions, event.body];
              return { ...previous, versions, current: keepEdit ? previous.current : versions.length - 1 };
            });
            setCopyStatus(keepEdit ? "已写好新一版，可切换查看。" : "");
            return;
          }
          if (event.type === "model.start" || event.type === "run.end" || event.type === "run.error" ||
              ((event.type === "tool.finish" || event.type === "model.finish") && event.error)) setDraftPreview(undefined);
          updateTurn(id, event, event.type === "run.end" ? completedReplay : undefined);
          if (event.type === "run.error") restoreInput();
          if (event.type === "run.end") {
            setQuestionDraft(undefined);
            if (base !== submittedDraft) setDrafts((previous) => ({ ...previous, bases: { ...previous.bases, [draftIndex]: submittedDraft } }));
          }
          if (event.type === "run.end" || event.type === "run.error") return true;
        },
      });
    } catch (error) {
      if (active.current !== controller) return;
      setDraftPreview(undefined);
      updateTurn(id, { type: "run.error", error: { code: "consultation_request_failed",
        message: error instanceof Error ? error.message : "暂时无法继续请教，请重试。" } });
      restoreInput();
    } finally {
      if (active.current === controller) {
        active.current = undefined;
        onModelUse?.();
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
    setEditTarget(undefined);
    setRevertIndex(undefined);
    if (active.current) {
      active.current.abort();
      active.current = undefined;
      if (latest?.status === "running") {
        updateTurn(latest.id, { type: "run.stopped" });
        setChat(latest.response.text);
        setQuotes(latest.quotes ?? []);
      }
      onModelUse?.();
    }
    if (!turns.length && !chat.trim() && !quotes.length) setChat(consultationOpeningMessage);
    onClose();
  }

  function switchBranch(id: string) {
    if (!canChange || active.current) return;
    const branch = archives.find((version) => version.id === id);
    if (!branch) return;
    follow.current = false;
    setArchives([{ id: branchId, turns, drafts }, ...archives.filter((version) => version.id !== id)]);
    setBranchId(id);
    setTurns(branch.turns);
    setDrafts(branch.drafts);
    setChat("");
    setQuotes([]);
    setQuoteNotice("");
    dismissDraftQuote();
    setReviewing(false);
    setQuestionDraft(undefined);
    setCopyStatus("");
    setEditTarget(undefined);
  }

  function revert() {
    if (revertIndex === undefined || !canChange || active.current) return;
    const turn = turns[revertIndex];
    if (!turn) return;
    follow.current = true;
    const retained = turns.slice(0, revertIndex);
    setTurns(retained);
    setDrafts(turn.draftsBefore);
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
    setReviewing(false);
    editRevision.current++;
    setCopyStatus("");
    setDraftPreview(undefined);
    setDrafts((previous) => ({ ...previous, current: previous.current + change }));
  }

  function toggleDiff() {
    dismissDraftQuote();
    setReviewing(!viewingDiff);
  }

  if (!open) return null;
  const editingQuoteIndex = editingQuote ? quotes.indexOf(editingQuote.quote) : -1;
  return <ShareDialog title="写消息给作者" size="wide" className="consultation-dialog" closeLabel="关闭窗口"
    closeOnBackdrop={false} onClose={close}>
    <div className="consultation-layout">
      <section className="consultation-paper" aria-label="草稿" aria-busy={draftPreview !== undefined}>
        <header className="consultation-paper-head">
          <label htmlFor={draftId}>草稿</label>
          <div className="consultation-paper-actions">
            {drafts.versions.length > 1 && <div className="consultation-versions" role="group" aria-label="草稿版本">
              <button type="button" className="icon-button" aria-label="上一版草稿" disabled={drafts.current <= 0} onClick={() => showVersion(-1)}>
                <Icon name="chevron" size={15} />
              </button>
              <span aria-live="polite">{drafts.current + 1} / {drafts.versions.length}</span>
              <button type="button" className="icon-button" aria-label="下一版草稿" disabled={drafts.current >= drafts.versions.length - 1} onClick={() => showVersion(1)}>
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
          <textarea id={draftId} ref={draftInput} hidden={viewingDiff} value={draftPreview ?? draft} disabled={!restored} onChange={(event) => edit(event.currentTarget.value)}
            onSelect={(event) => {
              if (busy || editingQuote || event.currentTarget !== document.activeElement) return;
              const { value, selectionStart, selectionEnd } = event.currentTarget;
              const raw = value.slice(selectionStart, selectionEnd);
              const from = selectionStart + raw.length - raw.trimStart().length;
              const to = selectionStart + raw.trimEnd().length;
              const start = savedDraftOffset(draft, from);
              const end = savedDraftOffset(draft, to);
              const text = draft.slice(start, end);
              setDraftSelection(text && text.length <= consultationQuoteLimit ? { from, to, start, text } : undefined);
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
          {diff && <div id={diffId} className="consultation-diff" role="region" aria-label="草稿改动" tabIndex={0} hidden={!viewingDiff}>
            {viewingDiff && diff.parts.map(({ kind, text }, index) => kind === "same" ? text : kind === "removed"
              ? <del key={index} className="consultation-diff-removed"><span className="visually-hidden">删除：</span>{text}</del>
              : <ins key={index} className="consultation-diff-added"><span className="visually-hidden">新增：</span>{text}</ins>)}
          </div>}
          {!viewingDiff && !busy && quotes.some(({ source }) => source === "draft") &&
            <DraftQuoteMarks input={draftInput} draft={draft} quotes={quotes} editingIndex={editingQuoteIndex} onOpen={openQuoteEditor} />}
        </div>
        {draftSelection && !busy && <DraftQuoteSelection input={draftInput} selection={draftSelection}
          onDismiss={dismissDraftQuote} onAdd={(comment) => {
            const { start, text } = draftSelection;
            dismissDraftQuote();
            addQuote({ source: "draft", start, text, comment });
          }} />}
        {editingQuote && editingQuoteIndex >= 0 && !busy && <DraftQuoteSelection key={editingQuoteIndex}
          input={draftInput} selection={editingQuote.selection} editing={{ marker: editingQuote.marker, comment: editingQuote.quote.comment }}
          onDismiss={dismissDraftQuote} onAdd={(comment) => {
            setQuotes((previous) => previous.map((quote) => quote === editingQuote.quote ? { ...quote, comment } : quote));
            dismissDraftQuote();
          }} />}
        <footer className="consultation-paper-footer">
          <div className="consultation-paper-actions">
            <button type="button" className="paper-action consultation-copy" disabled={draftPreview !== undefined || !draft.trim()} onClick={async () => {
              const copied = await copyText(draft);
              setCopyStatus(copied ? "已复制草稿" : "复制失败，可以选中草稿文字手动复制。");
            }}>复制草稿</button>
            <a className="text-button" href={sourceUrl} target="_blank" rel="noreferrer"><Icon name="external" size={14} />查看知乎原文</a>
          </div>
          <p className="consultation-copy-status" role="status">{draftPreview !== undefined ? "正在写草稿…" :
            quoteNotice || copyStatus || (storageError ? "暂时无法在本机保存请教记录。" : "")}</p>
        </footer>
      </section>
      <AgentWorkspace turns={turns} follow={follow} statusKey={branchId} view={view} onViewChange={setView}
        renderUserContext={(turn) => (turn.status === "done" || turn.status === "running") && turn.quotes?.length
          ? <ConsultationQuotes quotes={turn.quotes} /> : null}
        opening={restored && !turns.length && !quotes.length && <div className="consultation-context">
          <h3>以下内容会被直接参考</h3>
          <dl>
            <dt>人物经历</dt><dd>各阶段的经历和原文摘录</dd>
            <dt>原探索对话</dt><dd>最初的问题和近三轮对话</dd>
            <dt>画布索引</dt><dd>当前画布上的卡片目录</dd>
          </dl>
          <p>聊过的背景可以略过，直接提问。</p>
        </div>}
        branches={navigation.otherBranches} controlsDisabled={!canChange} onSwitchBranch={switchBranch}
        questionsFor={(index) => questionGroup(turns, index)?.items}
        controlsFor={(turn, index) => {
          if (turn.status === "running") return;
          const versions = navigation.turnVersions?.[index];
          return {
            edit: { enabled: canChange, hint: !connected ? "联网后可编辑" : "请教空闲后可编辑",
              onEdit: () => { follow.current = false; setEditTarget({ id: turn.id, draft: turn.message }); } },
            revert: { enabled: canChange, hint: !connected ? "联网后可撤回" : busy ? "请教空闲后可撤回" : undefined,
              onRevert: () => setRevertIndex(index) },
            editing: editTarget?.id === turn.id ? {
              draft: editTarget.draft, error: "", busy, canSubmit: canSend && canChange, maxLength: consultationMessageLimit + agentQuestionReplyExtra,
              onChange: (draft) => setEditTarget({ id: turn.id, draft }),
              onCancel: () => setEditTarget(undefined),
              onSubmit: () => { void send({ text: editTarget.draft.trim() }, turn.id); },
            } : undefined,
            versions: versions && { value: versions, enabled: canChange, onSelect: switchBranch },
          };
        }}
        notice={disabledReason && <p className="consultation-offline" role="status">{disabledReason}</p>}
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
          hasAttachments: Boolean(quotes.length),
          leading: (diff || quotes.length > 0) && <div className="consultation-attachments">
            {diff && <ConsultationDraftChange removed={diff.removed} added={diff.added} diffId={diffId} expanded={viewingDiff}
              onToggle={toggleDiff} panelGroup={panelGroup} />}
            {quotes.length > 0 && <ConsultationComments quotes={quotes} disabled={busy || Boolean(editTarget)} onRemove={removeQuote} panelGroup={panelGroup} />}
          </div>,
          inputRef: chatInput, inputDisabled: !canSend || busy || Boolean(editTarget),
          sendDisabled: editTarget ? true : undefined,
          maxLength: chat.length > consultationMessageLimit ? consultationMessageLimit + agentQuestionReplyExtra : consultationMessageLimit,
          disabledReason, placeholder: quotes.length ? "补充一句（选填）" : pending ? "也可以补充你想问的事…" : "想问什么，或想怎么改？",
          questions: pending && { ...pending,
            answers: questionDraft?.group === pending.id ? questionDraft.answers : [],
            onChange: (answers) => setQuestionDraft({ group: pending.id, answers }) },
        }} />
    </div>
    {revertIndex !== undefined && <RevertDialog turnIndex={revertIndex} laterTurns={turns.length - revertIndex - 1}
      submitting={false} error={connected ? "" : "联网后可撤回。"}
      description={<>将回到第 {revertIndex + 1} 轮发送前，清除本轮
        {revertIndex < turns.length - 1 && <>及之后的 <strong>{turns.length - revertIndex - 1}</strong> 轮</>}
        对话，并恢复当时的草稿。原消息会回到底部输入框。</>}
      onClose={() => setRevertIndex(undefined)} onConfirm={revert} />}
  </ShareDialog>;
}
