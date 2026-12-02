"use client";

import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { AgentComposer } from "@/components/agent/agent-composer";
import { AgentConversation } from "@/components/agent/agent-conversation";
import { AssistantMessage } from "@/components/agent/conversation-body";
import { AgentQuestionCard, AgentQuestionFields } from "@/components/agent/question-card";
import { SearchToolCall } from "@/components/agent/search-tool-call";
import { AgentToolCall } from "@/components/agent/tool-call";
import type { AgentToolRenderer } from "@/components/agent/agent-turn";
import { TurnBranchMenu } from "@/components/agent/turn-user";
import { atlasPreviewConfirmId } from "@/components/atlas/atlas-preview";
import { Icon } from "@/components/ui/icons";
import { KanshanGreeting } from "@/components/ui/kanshan";
import { RevertDialog } from "@/components/agent/turn-revert-dialog";
import { useAtlasInterview } from "@/hooks/use-atlas-interview";
import {
  interviewAnswerLimit, interviewOpening, interviewOpeningText, interviewProgress, type InterviewRecommendation, type InterviewTurn,
} from "@/lib/atlas-interview";
import type { AgentTurn } from "@/lib/client/agent-turn";
import { record } from "@/lib/client/call-utils";
import { restoreInterviewTurn } from "@/lib/client/interview-turn";
import { resolveModelSelection, type ModelCatalog, type ModelSelection } from "@/lib/model-options";
import { toolNames } from "@/lib/tool-names";

type Interview = ReturnType<typeof useAtlasInterview>;

function splitQuestion(text: string, required: boolean) {
  const match = [...text.matchAll(/[^。！？!?\n]+[？?]+/gu)].at(-1);
  if (match?.index !== undefined) {
    return { before: text.slice(0, match.index).trim(), title: match[0].trim(), after: text.slice(match.index + match[0].length).trim() };
  }
  if (required) return { title: text };
}

function InterviewQuestion({ title, options, answered, disabled, working, onAnswer }: {
  title: string; options: string[]; answered: boolean; disabled: boolean; working: boolean;
  onAnswer: (text: string) => void;
}) {
  const [choice, setChoice] = useState("");
  const [custom, setCustom] = useState("");
  if (answered) return <AgentQuestionCard title={title} answered />;
  const value = custom.trim() || choice;
  return <AgentQuestionCard title={title} disabled={disabled} alwaysOpen
    state={value ? "draft" : "idle"} status={working ? "提交中" : undefined}
    onSubmit={(event) => { event.preventDefault(); if (value && !disabled) onAnswer(value); }}
    fields={<AgentQuestionFields title={title} maxLength={interviewAnswerLimit} options={options.length ? options : undefined}
      choices={choice ? [choice] : []} custom={custom}
      onChoice={(next) => { setChoice(next); setCustom(""); }}
      onCustom={(text) => { setCustom(text); if (text.trim()) setChoice(""); }} />}
    actions={<button className="cq-submit" type="submit" disabled={disabled || !value}>提交回答 <Icon name="arrow" size={14} /></button>} />;
}

function RecommendationList({ recommendations, pendingTopic, activePreviewKey, disabled, onSelect }: {
  recommendations: InterviewRecommendation[];
  pendingTopic?: string;
  activePreviewKey?: number;
  disabled: boolean;
  onSelect: (question: string, trigger: HTMLButtonElement) => void;
}) {
  return <ul className="atlas-topic-list atlas-interview-recommendations">
    {recommendations.map(({ question, reason }) => <li key={question}>
      <button type="button" disabled={disabled} aria-expanded={pendingTopic === undefined ? undefined : question === pendingTopic}
        aria-controls={question === pendingTopic && activePreviewKey !== undefined ? atlasPreviewConfirmId(activePreviewKey) : undefined}
        onClick={(event) => onSelect(question, event.currentTarget)}>
        <span className="atlas-interview-topic-copy"><span>{question}</span><small>{reason}</small></span>
        <Icon name="arrow" size={15} className="arrow-nudge" />
      </button>
    </li>)}
  </ul>;
}

const interviewTool: AgentToolRenderer = (call, { ended }) => {
  if (call.name === toolNames.searchWeb) return <SearchToolCall call={call} ended={ended} />;
  if (call.name !== "recommend_next_stops") return;
  const result = record(call.output);
  const recommendations = result?.recommendations as InterviewRecommendation[] | undefined;
  return <AgentToolCall call={call} ended={ended} title="推荐下一站" icon="compass"
    result={recommendations ? <ul className="atlas-interview-receipts">
      {recommendations.map(({ question, sourceTurns }) => <li key={question}>
        {question}<small>参考第 {sourceTurns.join("、")} 轮回答</small>
      </li>)}
    </ul> : result?.unchanged ? <p className="tool-result-note">沿用当前题卡。</p> : undefined} />;
};

function ResetInterviewDialog({ working, error, onCancel, onConfirm }: {
  working: boolean; error: string; onCancel: () => void; onConfirm: () => void;
}) {
  const heading = useId();
  const description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    cancel.current?.focus();
    return () => element?.close();
  }, []);
  return <dialog className="share-dialog revert-dialog paper-surface" ref={dialog} aria-labelledby={heading} aria-describedby={description}
    aria-busy={working} onCancel={(event) => { event.preventDefault(); event.stopPropagation(); if (!working) onCancel(); }}>
    <header className="share-dialog-heading panel-heading"><h2 id={heading}>重新认识</h2></header>
    <div className="revert-dialog-copy">
      <p id={description}>会清空这段采访的全部对话和「下一站」推荐。确认后可以重新和小山聊。</p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <footer className="share-dialog-footer revert-dialog-actions">
      <button ref={cancel} type="button" className="paper-action" disabled={working} onClick={onCancel}>取消</button>
      <button type="button" className="paper-action is-danger" disabled={working} onClick={onConfirm}>{working ? "正在清空…" : "确认清空"}</button>
    </footer>
  </dialog>;
}

function InterviewDialog({ interview, exploredQuestions, connected, modelCatalog, defaultSelection, onClose, onSelect }: {
  interview: Interview;
  exploredQuestions: ReadonlySet<string>;
  connected: boolean;
  modelCatalog: ModelCatalog;
  defaultSelection?: ModelSelection;
  onClose: () => void;
  onSelect: (question: string) => void;
}) {
  const title = useId();
  const conversationId = useId();
  const statusId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const follow = useRef(true);
  const closeButton = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  const [agentStatusOpen, setAgentStatusOpen] = useState(false);
  const [modelChoice, setModelChoice] = useState<ModelSelection>();
  const [resetRevision, setResetRevision] = useState<number>();
  const [revertTarget, setRevertTarget] = useState<{ turnIndex: number; laterTurns: number; turn: InterviewTurn; revision: number }>();
  const [editTarget, setEditTarget] = useState<{ targetTurnId: string; revision: number; draft: string }>();
  const { snapshot, working, activeTurn, error, loadError, submit, refresh, clearError } = interview;
  const turns = snapshot?.turns ?? [];
  const history = useMemo(() => snapshot?.turns.map((turn, index) => restoreInterviewTurn(turn, index + 1)) ?? [], [snapshot?.turns]);
  const visibleTurns = activeTurn ? [...history.slice(0, activeTurn.id - 1), activeTurn] : history;
  const recommendations = activeTurn && activeTurn.id <= turns.length
    ? interviewProgress(turns.slice(0, activeTurn.id - 1)).recommendations : snapshot?.recommendations ?? [];
  const nextStops = recommendations.filter(({ question }) => !exploredQuestions.has(question));
  const latest = turns.at(-1);
  const phase = snapshot?.phase;
  const firstRecommendation = turns.findIndex(({ work }) => work?.recommendations?.length);
  const savedModel = turns.findLast(({ work }) => work?.modelSelection)?.work?.modelSelection;
  const selection = resolveModelSelection(modelCatalog, modelChoice, savedModel, defaultSelection);
  const canRespond = Boolean(snapshot && connected && !working);
  const canAnswer = canRespond && Boolean(selection);
  const disabledReason = !connected ? "联网后可以继续采访。" : !selection
    ? modelCatalog.error ?? "模型尚未配置。" : "";
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    closeButton.current?.focus();
    return () => element?.close();
  }, []);
  async function answer(text: string) {
    if (editTarget) return;
    follow.current = true;
    if (canAnswer && selection && text.trim() && await submit({ action: "answer", text: text.trim(),
      modelId: selection.modelId, reasoningLevel: selection.reasoningLevel ?? undefined })) setDraft("");
  }

  async function sendEdit() {
    if (!editTarget || !canAnswer || !selection) return;
    const { draft, ...edit } = editTarget;
    follow.current = true;
    if (await submit({ action: "answer", text: draft.trim(), edit,
      modelId: selection.modelId, reasoningLevel: selection.reasoningLevel ?? undefined })) {
      setEditTarget(undefined);
      setDraft("");
    }
  }

  async function switchBranch(branchId: string) {
    if (!snapshot || !canRespond) return;
    follow.current = false;
    if (await submit({ action: "switch_branch", revision: snapshot.revision, branchId })) {
      setEditTarget(undefined);
      setDraft("");
    }
  }

  async function reset() {
    if (resetRevision === undefined) return;
    if (await submit({ action: "reset", revision: resetRevision })) {
      setDraft("");
      setEditTarget(undefined);
      setResetRevision(undefined);
      requestAnimationFrame(() => closeButton.current?.focus());
    }
  }

  async function revert() {
    if (!revertTarget) return;
    if (snapshot?.revision !== revertTarget.revision) {
      setRevertTarget(undefined);
      return;
    }
    const { turn, revision } = revertTarget;
    if (!await submit({ action: "revert", revision, targetTurnId: turn.id })) return;
    follow.current = true;
    setRevertTarget(undefined);
    setEditTarget(undefined);
    setAgentStatusOpen(false);
    setDraft(turn.action === "answer" ? turn.answer : "");
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function renderReply(view: AgentTurn) {
    const index = view.id - 1;
    const turn = turns[index];
    if (turn?.action !== "answer" || turn.work?.recommendations?.length || turn.work?.recommendationUnchanged) return;
    const next = turns[index + 1];
    const required = turn.reply.options.length > 0 || firstRecommendation < 0 || index < firstRecommendation;
    const question = splitQuestion(turn.reply.text, required);
    if (!question) return;

    return <>
      {question.before && <AssistantMessage text={question.before} />}
      <InterviewQuestion key={`${turn.id}:${next ? "answered" : "open"}`} title={question.title}
        options={turn.reply.options} answered={Boolean(next)} disabled={!canAnswer || Boolean(editTarget)} working={turn === latest && working}
        onAnswer={(text) => { void answer(text); }} />
      {question.after && <AssistantMessage text={question.after} />}
    </>;
  }

  const resetExpired = resetRevision !== undefined && snapshot?.revision !== resetRevision;
  const revertExpired = revertTarget !== undefined && snapshot?.revision !== revertTarget.revision;
  const quickReplies = !latest && !activeTurn && !working ? interviewOpening.options.map((label) => ({
    label, disabled: !canAnswer, onClick: () => { void answer(label); },
  })) : undefined;

  return <dialog className="share-dialog atlas-interview-dialog paper-surface" data-size="wide" ref={dialog}
    aria-labelledby={title} onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="share-dialog-heading panel-heading">
      <h2 id={title}>让小山认识你</h2>
      <div className="atlas-interview-actions">
        {!agentStatusOpen && <TurnBranchMenu branches={snapshot?.otherBranches} disabled={!canRespond}
          onSelect={(id) => { void switchBranch(id); }} />}
        {snapshot && <button type="button" className="toolbar-button"
          aria-controls={statusId} aria-expanded={agentStatusOpen}
          onClick={() => setAgentStatusOpen((open) => !open)}>{agentStatusOpen ? "返回对话" : "Agent 状态"}</button>}
        {turns.length > 0 && <button className="toolbar-button" type="button" aria-haspopup="dialog" disabled={!canRespond}
          onClick={() => { clearError(); setResetRevision(snapshot?.revision); }}>重新认识</button>}
        <button ref={closeButton} className="toolbar-button" type="button" aria-label="关闭采访" onClick={onClose}><Icon name="close" /></button>
      </div>
    </header>
    <div className="atlas-interview-layout">
      <section className="atlas-interview-conversation" aria-label="采访对话">
        <AgentConversation turns={visibleTurns} view={agentStatusOpen ? "agent" : "conversation"} follow={follow}
          conversationId={conversationId} statusId={statusId} statusKey={snapshot?.branchId} label="采访对话"
          scrollClassName="atlas-interview-scroll" contentClassName="atlas-interview-log" renderReply={renderReply} renderTool={interviewTool}
          controlsFor={(view, turnIndex) => {
            const turn = turns[turnIndex];
            if (!turn || !snapshot || view === activeTurn) return;
            const versions = snapshot.turnVersions?.[turnIndex];
            return {
              revert: {
                enabled: canRespond, hint: !connected ? "联网后可撤回" : working ? "采访空闲后可撤回" : undefined,
                onRevert: () => {
                  clearError();
                  setRevertTarget({ turnIndex, turn, revision: snapshot.revision, laterTurns: turns.length - turnIndex - 1 });
                },
              },
              edit: turn.action === "answer" ? { enabled: canRespond,
                hint: !connected ? "联网后可编辑" : "采访空闲后可编辑",
                onEdit: () => {
                  follow.current = false;
                  clearError();
                  setEditTarget({ targetTurnId: turn.id, revision: snapshot.revision, draft: turn.answer });
                },
              } : undefined,
              editing: editTarget?.targetTurnId === turn.id ? {
                draft: editTarget.draft, error, canSubmit: canAnswer && editTarget.revision === snapshot.revision,
                busy: working, maxLength: interviewAnswerLimit,
                onChange: (draft) => { clearError(); setEditTarget({ ...editTarget, draft }); },
                onCancel: () => { clearError(); setEditTarget(undefined); },
                onSubmit: () => { void sendEdit(); },
              } : undefined,
              versions: versions && { value: versions, enabled: canRespond, onSelect: (id) => { void switchBranch(id); } },
            };
          }}
          opening={snapshot && <AssistantMessage text={interviewOpeningText(turns[0])} />}
          notice={!snapshot ? (loadError || !connected ? <div className="atlas-interview-load">
            <p role="alert">{loadError || "联网后可以打开采访。"}</p>
            {connected && <button className="paper-action" type="button" onClick={() => { void refresh(); }}>重试</button>}
          </div> : <p className="working" role="status"><span />正在读取采访…</p>)
            : !editTarget && error && !revertTarget && resetRevision === undefined ? <p className="atlas-interview-load" role="alert">{error}</p>
            : activeTurn?.status === "error" && <div className="atlas-interview-retry">
              <button className="paper-action" type="button" disabled={!canAnswer}
                onClick={() => { void answer(activeTurn.message); }}>重新发送</button>
            </div>}
          composer={snapshot && <div className="atlas-interview-compose">
            {disabledReason && <p className="muted" role="status">{disabledReason}</p>}
            <AgentComposer draft={activeTurn?.status === "running" ? "" : draft} onDraftChange={setDraft} inputRef={inputRef}
              models={modelCatalog.models} selection={selection} onChangeSelection={setModelChoice}
              busy={working} disabled={!canAnswer} sendDisabled={!canAnswer || Boolean(editTarget) || !draft.trim()}
              quickReplies={quickReplies} quickRepliesClassName="atlas-interview-options"
              label="自定义回答" maxLength={interviewAnswerLimit}
              disabledReason={disabledReason}
              placeholder={phase === "recommended" ? "想继续聊的话就写在这里…"
                : latest ? "也可以自己说一句…" : "也可以直接说想从哪件事聊起…"}
              onSubmitText={(text) => { void answer(text); }} />
          </div>} />
      </section>
      <section className="atlas-interview-destinations" aria-label="下一站">
        <h3>下一站</h3>
        <div aria-live="polite">
          {nextStops.length ? <RecommendationList recommendations={nextStops} disabled={working} onSelect={onSelect} />
            : <p className="muted">{recommendations.length ? "这组题目已探索过。聊聊新的情况，再看看下一站。"
              : "聊清想探索的方向后，小山会把推荐放在这里。"}</p>}
        </div>
      </section>
    </div>
    {resetRevision !== undefined && <ResetInterviewDialog working={working}
      error={resetExpired ? "采访已更新。请返回查看最新记录后，再确认是否清空。" : error}
      onCancel={() => setResetRevision(undefined)} onConfirm={() => {
        if (resetExpired) setResetRevision(undefined);
        else void reset();
      }} />}
    {revertTarget && <RevertDialog turnIndex={revertTarget.turnIndex} laterTurns={revertTarget.laterTurns}
      submitting={working} error={revertExpired ? "采访已更新。请查看最新记录后再撤回。" : error}
      description={<>将回到第 {revertTarget.turnIndex + 1} 轮作答前，清除本轮
        {revertTarget.laterTurns > 0 && <>及之后的 <strong>{revertTarget.laterTurns}</strong> 轮</>}
        对话，并恢复当时的「下一站」。
        {revertTarget.turn.action === "answer" && "原回答会回到底部输入框。"}</>}
      onClose={() => setRevertTarget(undefined)} onConfirm={() => { void revert(); }} />}
  </dialog>;
}

export function AtlasInterviewTopics({ accountId, connected, modelCatalog, defaultSelection, onModelUse, exploredQuestions, opening, pendingTopic,
  activePreviewKey, triggerRef, revealing, onSelect }: {
  accountId: string;
  connected: boolean;
  modelCatalog: ModelCatalog;
  defaultSelection?: ModelSelection;
  onModelUse: () => void;
  exploredQuestions: ReadonlySet<string>;
  opening: boolean;
  pendingTopic?: string;
  activePreviewKey?: number;
  triggerRef: RefObject<HTMLButtonElement | null>;
  revealing: boolean;
  onSelect: (question: string | undefined) => void;
}) {
  const interview = useAtlasInterview(accountId, connected, onModelUse);
  const [open, setOpen] = useState(false);
  const launch = useRef<HTMLButtonElement>(null);
  const recommendations = interview.snapshot?.recommendations ?? [];
  const nextStops = recommendations.filter(({ question }) => !exploredQuestions.has(question));
  return <>
    <section className="atlas-topics atlas-interview-topics" aria-labelledby="atlas-topics-title">
      <button ref={launch} className="paper-action atlas-interview-launch" type="button" aria-haspopup="dialog"
        disabled={opening || !connected && !interview.snapshot} onClick={() => {
          onSelect(undefined);
          setOpen(true);
          if (!interview.working) void interview.refresh();
        }}>
        <Icon name="question" />{interview.snapshot?.turns.length ? "继续和小山聊" : "让小山认识你"}
      </button>
      <h2 id="atlas-topics-title">下一站</h2>
      <div aria-live="polite">
        {nextStops.length ? <RecommendationList recommendations={nextStops} pendingTopic={pendingTopic} activePreviewKey={activePreviewKey}
          disabled={opening} onSelect={(question, button) => {
            triggerRef.current = button;
            onSelect(question === pendingTopic ? undefined : question);
          }} /> : <p>{!connected ? "联网后可查看小山的推荐。" : interview.loadError ? "暂时读不到推荐。可以打开采访重试。"
            : recommendations.length ? "这组题目已探索过。聊聊新的情况，再看看下一站。"
              : interview.snapshot ? "先和小山聊聊，再看看适合你的下一站。" : "正在读取下一站…"}</p>}
      </div>
      <KanshanGreeting pose="atlas" active={revealing} />
    </section>
    {open && <InterviewDialog interview={interview} exploredQuestions={exploredQuestions} connected={connected} modelCatalog={modelCatalog} defaultSelection={defaultSelection}
      onClose={() => setOpen(false)} onSelect={(question) => {
        triggerRef.current = launch.current;
        setOpen(false);
        onSelect(question);
      }} />}
  </>;
}
