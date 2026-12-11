"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { AgentComposer } from "@/components/agent/agent-composer";
import { AgentConversation, type AgentConversationProps } from "@/components/agent/agent-conversation";
import type { ComposerQuestionGroup } from "@/components/agent/composer-questions";
import { AssistantMessage } from "@/components/agent/conversation-body";
import { SearchToolCall } from "@/components/agent/search-tool-call";
import { AgentToolCall } from "@/components/agent/tool-call";
import type { AgentToolRenderer } from "@/components/agent/agent-turn";
import { TurnBranchMenu } from "@/components/agent/turn-user";
import { AtlasInterviewLaunch, AtlasRecommendationList } from "@/components/atlas/atlas-topics";
import { Icon } from "@/components/ui/icons";
import { PaperSwitch } from "@/components/ui/paper-switch";
import { useCompactWorkbench } from "@/hooks/use-compact-workbench";
import { KanshanGreeting } from "@/components/ui/kanshan";
import { RevertDialog } from "@/components/agent/turn-revert-dialog";
import type { useAtlasInterview } from "@/hooks/use-atlas-interview";
import {
  interviewAnswerLimit, interviewOpening, interviewOpeningText, interviewProgress, interviewQuestionGroup, interviewRefreshDirections,
  type InterviewRecommendation, type InterviewTurn,
} from "@/lib/atlas-interview";
import { agentQuestionReplyExtra, askUserQuestionName, type AgentQuestion, type AgentQuestionAnswer,
  type AgentQuestionResponse } from "@/lib/agent-questions";
import { record } from "@/lib/client/call-utils";
import { readInterviewInput, restoreInterviewTurn, writeInterviewInput, type InterviewInputDraft } from "@/lib/client/interview-turn";
import { resolveModelSelection, type ModelCatalog, type ModelSelection } from "@/lib/model-options";
import { toolNames } from "@/lib/tool-names";

export type Interview = ReturnType<typeof useAtlasInterview>;

export function interviewQuestions(turn?: InterviewTurn): ComposerQuestionGroup | undefined {
  const { items } = interviewQuestionGroup(turn?.reply ?? interviewOpening);
  return items.length ? { id: turn?.id ?? "opening", items, layout: "inline", secondaryOption: interviewRefreshDirections } : undefined;
}

const interviewTool: AgentToolRenderer = (call, { ended }) => {
  if (call.name === toolNames.searchWeb) return <SearchToolCall call={call} ended={ended} />;
  if (call.name === askUserQuestionName) {
    const items = record(call.output)?.items as AgentQuestion[] | undefined;
    return <AgentToolCall call={call} ended={ended} icon="question"
      result={items && <ul className="agent-question-receipt">{items.map(({ question }) => <li key={question}>{question}</li>)}</ul>} />;
  }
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

export function AtlasInterviewConversation({ completedTurns, pendingQuestionId, ...props }: Omit<AgentConversationProps, "renderTool" | "questionsFor" | "renderReply"> & {
  completedTurns: readonly InterviewTurn[];
  pendingQuestionId?: string;
}) {
  return <AgentConversation label="采访对话" scrollClassName="atlas-interview-scroll" contentClassName="atlas-interview-log"
    {...props} renderTool={interviewTool} questionsFor={(index) => interviewQuestions(completedTurns[index - 1])?.items}
    renderReply={({ id }) => {
      const turn = completedTurns[id - 1];
      if (turn?.action !== "answer" || turn.work?.recommendations?.length || turn.work?.recommendationUnchanged) return;
      const { text, items } = interviewQuestionGroup(turn.reply);
      if (!items.length) return;
      const content = [text, ...(pendingQuestionId === turn.id ? [] : items.map(({ question }) => question))].filter(Boolean).join("\n\n");
      return <>{content && <AssistantMessage text={content} />}</>;
    }} />;
}

function InterviewDestinationArt() {
  const [ready, setReady] = useState(false);
  return <div className="atlas-interview-destination-art" aria-hidden="true" data-ready={ready || undefined}>
    <div className="atlas-interview-destination-card paper-card paper-inset">
      <span className="about-tape" />
      <div className="atlas-interview-destination-frame">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/pathlab/next-station.webp" alt="" width={600} height={400} loading="lazy" decoding="async"
          onLoad={({ currentTarget: image }) => {
            const reveal = () => setReady(image.naturalWidth > 0);
            if (image.decode) void image.decode().then(reveal, reveal);
            else reveal();
          }} />
      </div>
    </div>
  </div>;
}

export function AtlasInterviewDialog({ conversation, destinations, actions, children, closeButton, onClose, tutorial, guideToDestinations, showDestinationArt, recommendationsCount }: {
  conversation: ReactNode;
  destinations: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  closeButton?: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  tutorial?: boolean;
  guideToDestinations?: boolean;
  showDestinationArt?: boolean;
  recommendationsCount?: number;
}) {
  const compact = useCompactWorkbench() && !tutorial;
  const [pane, setPane] = useState<"conversation" | "destinations">("conversation");
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const defaultClose = useRef<HTMLButtonElement>(null);
  const close = closeButton ?? defaultClose;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    close.current?.focus();
    return () => element?.close();
  }, [close]);

  return <dialog className={`share-dialog atlas-interview-dialog paper-surface${compact ? " is-single-pane" : ""}`} data-tutorial-scope={tutorial || undefined}
    data-size="wide" ref={dialog} aria-labelledby={title} onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="share-dialog-heading panel-heading">
      <h2 id={title}>找到下一站</h2>
      <div className="atlas-interview-actions">
        {actions}
        <button ref={close} className="toolbar-button" type="button" aria-label="关闭采访"
          onClick={onClose}><Icon name="close" /></button>
      </div>
    </header>
    {compact && <div className="agent-mobile-switch"><PaperSwitch label="采访视图" value={pane}
      options={[{ value: "conversation", label: "对话" }, { value: "destinations", label: recommendationsCount ? `下一站 · ${recommendationsCount}` : "下一站" }]}
      onChange={setPane} /></div>}
    <div className="atlas-interview-layout" data-pane={compact ? pane : undefined}>
      <section className="atlas-interview-conversation" aria-label="采访对话">{conversation}</section>
      <section className="atlas-interview-destinations" aria-label="下一站" data-destination-art={showDestinationArt || undefined}>
        <div data-tutorial-note={guideToDestinations ? "next-stops" : undefined}>
          <h3>下一站</h3>
          <div aria-live="polite">{destinations}</div>
        </div>
        {showDestinationArt && <InterviewDestinationArt />}
      </section>
    </div>
    {children}
  </dialog>;
}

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
    <header className="share-dialog-heading panel-heading"><h2 id={heading}>重新寻找</h2></header>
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

function InterviewDialog({ accountId, interview, exploredQuestions, connected, modelCatalog, defaultSelection, onClose, onSelect }: {
  accountId: string;
  interview: Interview;
  exploredQuestions: ReadonlySet<string>;
  connected: boolean;
  modelCatalog: ModelCatalog;
  defaultSelection?: ModelSelection;
  onClose: () => void;
  onSelect: (question: string) => void;
}) {
  const conversationId = useId();
  const statusId = useId();
  const follow = useRef(true);
  const closeButton = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [storedDraft, setStoredDraft] = useState(() => readInterviewInput(accountId));
  const [agentStatusOpen, setAgentStatusOpen] = useState(false);
  const [modelChoice, setModelChoice] = useState<ModelSelection>();
  const [resetRevision, setResetRevision] = useState<number>();
  const [revertTarget, setRevertTarget] = useState<{ turnIndex: number; laterTurns: number; turn: InterviewTurn; revision: number }>();
  const [editTarget, setEditTarget] = useState<{ targetTurnId: string; revision: number; draft: string }>();
  const { snapshot, placedQuestions, working, activeTurn, error, loadError, submit, refresh, clearError } = interview;
  const [placementOnOpen] = useState(placedQuestions);
  const input = snapshot && storedDraft?.revision === snapshot.revision ? storedDraft : undefined;
  const draft = input?.text ?? "";
  const turns = snapshot?.turns ?? [];
  const history = useMemo(() => snapshot?.turns.map((turn, index) => restoreInterviewTurn(turn, index + 1)) ?? [], [snapshot?.turns]);
  const visibleTurns = activeTurn ? [...history.slice(0, activeTurn.id - 1), activeTurn] : history;
  const recommendations = activeTurn && activeTurn.id <= turns.length
    ? interviewProgress(turns.slice(0, activeTurn.id - 1)).recommendations : snapshot?.recommendations ?? [];
  const nextStops = recommendations.filter(({ question }) => !exploredQuestions.has(question));
  const latest = turns.at(-1);
  const phase = snapshot?.phase;
  const pending = working ? undefined : interviewQuestions(latest);
  const savedModel = turns.findLast(({ work }) => work?.modelSelection)?.work?.modelSelection;
  const selection = resolveModelSelection(modelCatalog, modelChoice, savedModel, defaultSelection);
  const canRespond = Boolean(snapshot && connected && !working);
  const canAnswer = canRespond && Boolean(selection);
  const disabledReason = !connected ? "联网后可以继续采访。" : !selection
    ? modelCatalog.error ?? "模型尚未配置。" : "";
  function saveInput(next?: InterviewInputDraft) {
    writeInterviewInput(accountId, next);
    setStoredDraft(next);
  }

  async function answer(response: AgentQuestionResponse) {
    if (editTarget) return;
    follow.current = true;
    if (canAnswer && selection && await submit({ action: "answer", ...response,
      modelId: selection.modelId, reasoningLevel: selection.reasoningLevel ?? undefined })) {
      saveInput();
    }
  }

  async function sendEdit() {
    if (!editTarget || !canAnswer || !selection) return;
    const { draft, ...edit } = editTarget;
    follow.current = true;
    if (await submit({ action: "answer", text: draft.trim(), edit,
      modelId: selection.modelId, reasoningLevel: selection.reasoningLevel ?? undefined })) {
      setEditTarget(undefined);
      saveInput();
    }
  }

  async function switchBranch(branchId: string) {
    if (!snapshot || !canRespond) return;
    follow.current = false;
    if (await submit({ action: "switch_branch", revision: snapshot.revision, branchId })) {
      setEditTarget(undefined);
      saveInput();
    }
  }

  async function reset() {
    if (resetRevision === undefined) return;
    if (await submit({ action: "reset", revision: resetRevision })) {
      saveInput();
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
    const next = await submit({ action: "revert", revision, targetTurnId: turn.id });
    if (!next) return;
    follow.current = true;
    setRevertTarget(undefined);
    setEditTarget(undefined);
    setAgentStatusOpen(false);
    saveInput(turn.action === "answer" ? { revision: next.revision, text: turn.response?.text ?? turn.answer,
      answers: turn.response?.answers } : undefined);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  const resetExpired = resetRevision !== undefined && snapshot?.revision !== resetRevision;
  const revertExpired = revertTarget !== undefined && snapshot?.revision !== revertTarget.revision;
  return <AtlasInterviewDialog closeButton={closeButton} onClose={onClose} showDestinationArt={nextStops.length > 0}
    recommendationsCount={nextStops.length} actions={<>
        {!agentStatusOpen && <TurnBranchMenu branches={snapshot?.otherBranches} disabled={!canRespond}
          onSelect={(id) => { void switchBranch(id); }} />}
        {snapshot && <button type="button" className="toolbar-button"
          aria-controls={statusId} aria-expanded={agentStatusOpen}
          onClick={() => setAgentStatusOpen((open) => !open)}>{agentStatusOpen ? "返回对话" : "Agent 状态"}</button>}
        {turns.length > 0 && <button className="toolbar-button" type="button" aria-haspopup="dialog" disabled={!canRespond}
          onClick={() => { clearError(); setResetRevision(snapshot?.revision); }}>重新寻找</button>}
    </>} conversation={<AtlasInterviewConversation turns={visibleTurns} completedTurns={turns} pendingQuestionId={pending?.id}
          view={agentStatusOpen ? "agent" : "conversation"} follow={follow}
          conversationId={conversationId} statusId={statusId} statusKey={snapshot?.branchId}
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
                busy: working, maxLength: interviewAnswerLimit + agentQuestionReplyExtra,
                onChange: (draft) => { clearError(); setEditTarget({ ...editTarget, draft }); },
                onCancel: () => { clearError(); setEditTarget(undefined); },
                onSubmit: () => { void sendEdit(); },
              } : undefined,
              versions: versions && { value: versions, enabled: canRespond, onSelect: (id) => { void switchBranch(id); } },
            };
          }}
          opening={snapshot && (latest || activeTurn) && <AssistantMessage text={interviewOpeningText(turns[0])} />}
          notice={!snapshot ? (loadError || !connected ? <div className="atlas-interview-load">
            <p role="alert">{loadError || "联网后可以打开采访。"}</p>
            {connected && <button className="paper-action" type="button" onClick={() => { void refresh({ force: true }); }}>重试</button>}
          </div> : <p className="working" role="status"><span />正在读取采访…</p>)
            : !editTarget && error && !revertTarget && resetRevision === undefined ? <p className="atlas-interview-load" role="alert">{error}</p>
            : activeTurn?.status === "error" && <div className="atlas-interview-retry">
              <button className="paper-action" type="button" disabled={!canAnswer}
                onClick={() => { void answer(activeTurn.response); }}>重新发送</button>
            </div>}
          composer={snapshot && <div className="atlas-interview-compose">
            {disabledReason && <p className="muted" role="status">{disabledReason}</p>}
            <AgentComposer draft={activeTurn?.status === "running" ? "" : draft} inputRef={inputRef}
              onDraftChange={(text) => saveInput({ revision: snapshot.revision, text, answers: input?.answers })}
              models={modelCatalog.models} selection={selection} onChangeSelection={setModelChoice}
              busy={working} disabled={!canAnswer} inputDisabled={!canAnswer || Boolean(editTarget)}
              sendDisabled={editTarget ? true : undefined}
              questions={pending && { ...pending, answers: input?.answers ?? [],
                onChange: (answers) => saveInput({ revision: snapshot.revision, text: draft, answers }) }}
              label="自定义回答" maxLength={draft.length > interviewAnswerLimit ? interviewAnswerLimit + agentQuestionReplyExtra : interviewAnswerLimit}
              disabledReason={disabledReason}
              placeholder={phase === "recommended" ? "想继续聊的话就写在这里…"
                : latest ? "也可以自己说一句…" : "也可以直接说想从哪件事聊起…"}
              onSubmitAnswers={(text, answers: AgentQuestionAnswer[]) => { void answer({ text, answers: answers.length ? answers : undefined }); }} />
          </div>} />} destinations={nextStops.length ?
            <AtlasRecommendationList recommendations={nextStops} placingQuestions={placedQuestions === placementOnOpen ? undefined : placedQuestions}
              disabled={working} onSelect={onSelect} />
            : <p className="muted">{recommendations.length ? "这组题目已探索过。聊聊新的情况，再看看下一站。"
              : "聊清想探索的方向后，小山会把推荐放在这里。"}</p>}
  >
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
  </AtlasInterviewDialog>;
}

function AtlasLaunchCallout({ copy, leaving, collapsible }: {
  copy: string; leaving: boolean; collapsible?: boolean;
}) {
  return <div className={`atlas-launch-callout${collapsible ? " is-collapsible" : ""}`}
    data-state={leaving ? "leaving" : "active"} aria-hidden="true">
    <span className="atlas-launch-chalk-text">
      <span>{copy}</span>
      <svg className="atlas-launch-chalk-underline" viewBox="0 0 120 6" preserveAspectRatio="none" fill="none">
        <path className="atlas-launch-underline-path" pathLength={100} d="M2 4.2 Q 38 1.5, 76 3.6 T 118 2.4"
          stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    </span>
    <svg className="atlas-launch-chalk-arrow" viewBox="0 0 46 36" fill="none">
      <path className="atlas-launch-arrow-shaft" pathLength={100} d="M3 29 C 17 28, 30 22, 33 6"
        stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" />
      <path className="atlas-launch-arrow-head" pathLength={100} d="M25.5 11.5 L 33.4 4.4 L 38.6 13.4"
        stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </div>;
}

export function AtlasInterviewTopics({ accountId, connected, modelCatalog, defaultSelection, interview, exploredQuestions, opening, pendingTopic,
  confirmId, triggerRef, revealing, onSelect, launchFlash, onDismissLaunchFlash }: {
  accountId: string;
  connected: boolean;
  modelCatalog: ModelCatalog;
  defaultSelection?: ModelSelection;
  interview: Interview;
  exploredQuestions: ReadonlySet<string>;
  opening: boolean;
  pendingTopic?: string;
  confirmId?: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  revealing: boolean;
  onSelect: (question: string | undefined) => void;
  launchFlash?: boolean;
  onDismissLaunchFlash?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [localDismissed, setLocalDismissed] = useState(false);
  const [calloutLeaving, setCalloutLeaving] = useState(false);
  const wasActive = useRef(false);
  const dismissCallback = useRef(onDismissLaunchFlash);
  dismissCallback.current = onDismissLaunchFlash;
  const launch = useRef<HTMLButtonElement>(null);
  const { topics } = interview;
  const recommendations = topics?.recommendations ?? [];
  const nextStops = recommendations.filter(({ question }) => !exploredQuestions.has(question));
  const canLaunch = !opening && (connected || Boolean(interview.snapshot));
  const activeGuide = Boolean(launchFlash && !localDismissed && canLaunch && (topics || !interview.loadError));
  const showCallout = activeGuide || calloutLeaving;
  const calloutCopy = topics?.started ? "点这儿，接着和小山聊" : "点这儿，先和小山聊聊";
  const emptyNote = topics
    ? recommendations.length ? "这组题目已探索过。聊聊新的情况，再看看下一站。" : "先和小山聊聊，再看看适合你的下一站。"
    : !connected ? "联网后可查看小山的推荐。" : interview.loadError ? "暂时读不到推荐。可以打开采访重试。" : "正在读取下一站…";

  useEffect(() => {
    if (!launchFlash) setLocalDismissed(false);
  }, [launchFlash]);

  useEffect(() => {
    if (activeGuide) {
      wasActive.current = true;
      setCalloutLeaving(false);
      const timer = window.setTimeout(() => {
        setLocalDismissed(true);
        dismissCallback.current?.();
      }, 4000);
      return () => window.clearTimeout(timer);
    }
    if (!wasActive.current) return;
    wasActive.current = false;
    setCalloutLeaving(true);
    const timer = window.setTimeout(() => setCalloutLeaving(false), 420);
    return () => window.clearTimeout(timer);
  }, [activeGuide]);

  function dismissGuide() {
    setLocalDismissed(true);
    dismissCallback.current?.();
  }

  return <>
    <section className="atlas-topics atlas-interview-topics" aria-labelledby="atlas-topics-title">
      <div className="atlas-topics-head">
        <h2 id="atlas-topics-title">下一站</h2>
        <AtlasInterviewLaunch buttonRef={launch} label={topics?.started ? "继续和小山聊" : "让小山认识你"}
          spotlight={activeGuide} disabled={!canLaunch} onOpen={() => {
            dismissGuide();
            onSelect(undefined);
            setOpen(true);
            if (!interview.working) void interview.refresh();
          }} />
      </div>
      <div aria-live="polite">
        {nextStops.length ? <>
          {showCallout && <AtlasLaunchCallout copy={calloutCopy} leaving={calloutLeaving} collapsible />}
          <AtlasRecommendationList recommendations={nextStops} pendingTopic={pendingTopic} confirmId={confirmId}
            disabled={opening} onSelect={(question, button) => {
              dismissGuide();
              triggerRef.current = button;
              onSelect(question === pendingTopic ? undefined : question);
            }} />
        </> : <div className="atlas-topics-empty-slot">
          {showCallout && <AtlasLaunchCallout copy={calloutCopy} leaving={calloutLeaving} />}
          <p className="atlas-topics-empty-note" data-callout-hidden={activeGuide || undefined}>
            {emptyNote}
          </p>
        </div>}
      </div>
      <KanshanGreeting pose="atlas" active={revealing} />
    </section>
    {open && <InterviewDialog accountId={accountId} interview={interview} exploredQuestions={exploredQuestions} connected={connected} modelCatalog={modelCatalog} defaultSelection={defaultSelection}
      onClose={() => setOpen(false)} onSelect={(question) => {
        triggerRef.current = launch.current;
        setOpen(false);
        onSelect(question);
      }} />}
  </>;
}
