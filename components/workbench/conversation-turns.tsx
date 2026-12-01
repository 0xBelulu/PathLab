"use client";

import { useState } from "react";
import { modelThought, type ModelCall } from "@/lib/client/call-utils";
import { turnCanvasQuestions, type Turn } from "@/lib/client/chat-state";
import type { CanvasAction, CanvasQuestion, QuestionAnswer, QuestionDraft } from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";
import { AssistantMessage, ConversationProcess } from "@/components/workbench/conversation-body";
import { InlineCall } from "@/components/workbench/inline-call";
import { ModelDraftRows } from "@/components/agent/model-call";
import { CanvasSubmissionCard } from "@/components/canvas/canvas-submission";
import { ConversationQuestion } from "@/components/canvas/conversation-question";
import { Icon } from "@/components/ui/icons";

/** 对话轮次流：用户消息 / 画布提交、研究过程折叠、问题卡与恢复按钮。 */
export function ConversationTurns({
  turns, latest, playbackView = false, visibleStreaming, activeModel, liveDrafts, isThinking, pending, preparingTool,
  experiences, answeredInConversation, canStage, debugMode = false, readOnly = false, connected = true, quotaNotice, busy, stopping,
  resumableRunId, questionDraftFor, updateQuestionDraft, stagedQuestionAnswerFor, stagedQuestionAnswersFor, stageCanvasAction,
  removeStagedItem, onResume, favoritesEnabled,
  canRevert, onRevert, onEdit, onSwitchBranch, edit,
}: {
  turns: Turn[];
  latest?: Turn;
  playbackView?: boolean;
  visibleStreaming: boolean;
  activeModel?: ModelCall;
  liveDrafts?: ModelCall["drafts"];
  isThinking: boolean;
  pending: boolean;
  preparingTool: boolean;
  experiences?: ExperienceCollection;
  answeredInConversation: ReadonlySet<string>;
  canStage: boolean;
  debugMode?: boolean;
  readOnly?: boolean;
  connected?: boolean;
  quotaNotice?: string;
  busy: boolean;
  stopping?: boolean;
  resumableRunId?: string;
  questionDraftFor: (question: Pick<CanvasQuestion, "id" | "version">, itemId?: string) => QuestionDraft;
  updateQuestionDraft: (question: Pick<CanvasQuestion, "id" | "version">, draft: QuestionDraft, itemId?: string) => void;
  stagedQuestionAnswerFor?: (question: CanvasQuestion) => NonNullable<QuestionAnswer> | undefined;
  stagedQuestionAnswersFor?: (question: CanvasQuestion) => Record<string, NonNullable<QuestionAnswer>> | undefined;
  stageCanvasAction: (action: CanvasAction) => void;
  removeStagedItem: (id: string) => void;
  onResume?: () => void;
  favoritesEnabled?: boolean;
  canRevert: boolean;
  onRevert: (turnIndex: number) => void;
  onEdit?: (turnIndex: number) => void;
  onSwitchBranch?: (id: string) => void;
  edit?: { turnIndex: number; draft: string; error: string; canSubmit: boolean; onChange: (value: string) => void; onCancel: () => void; onSubmit: () => void };
}) {
  const [touchActions, setTouchActions] = useState<number>();
  return <>
    {turns.map((turn, turnIndex) => {
      const turnNumber = playbackView ? turn.id : turnIndex + 1;
      const revertEnabled = Boolean(turn.revertible && canRevert);
      const revertHint = turn.revertible === false ? "该轮次缺少画布快照，暂不支持撤回"
        : !connected ? "联网后可撤回"
        : !canRevert ? "探索空闲后可撤回"
        : !turn.revertible ? "同步该轮后可撤回" : "撤回至此";
      const versions = turn.versions;
      const editable = !turn.canvasSubmission ? onEdit : undefined;
      const editing = edit?.turnIndex === turnIndex ? edit : undefined;
      const visibleEntries = turn.entries.filter((entry) => entry.kind === "assistant" || !entry.interrupted);
      const last = visibleEntries.at(-1);
      const reply = turn.status === "done" && last?.kind === "assistant" ? last : undefined;
      const process = reply ? visibleEntries.slice(0, -1) : visibleEntries;
      const canvasQuestions = turnCanvasQuestions(process);
      const ended = turn.status !== "running";
      const showSummary = ended && process.some((entry) => entry.kind !== "model" || entry.error || modelThought(entry));
      const entries = process.map((entry, index) => {
        if (entry.kind === "assistant") return <AssistantMessage key={`${entry.id}-${index}`} text={entry.text}
          favoriteReplyId={favoritesEnabled && ended ? entry.id : undefined}
          streaming={turn === latest && entry.id === activeModel?.id && (!activeModel.streamPhase || activeModel.streamPhase === "answer")} />;
        return (
          <InlineCall key={entry.id} call={entry} ended={ended}
            live={visibleStreaming && turn === latest && turn.status === "running"} />
        );
      });
      return (
        <section className="turn" key={turn.id} aria-label={`第 ${turnNumber} 轮对话`} aria-busy={turn.status === "running"}>
          <span className="turn-index" aria-hidden="true">{String(turnNumber).padStart(2, "0")}</span>
          <div className="turn-user" data-actions-open={touchActions === turnIndex ? "true" : undefined}
            onPointerUp={(event) => {
              if (event.pointerType === "touch" && event.target instanceof Element && !event.target.closest(".turn-actions, .turn-edit")) {
                setTouchActions(touchActions === turnIndex ? undefined : turnIndex);
              }
            }}>
            {editing && !readOnly ? <form className="turn-edit" onSubmit={(event) => { event.preventDefault(); editing.onSubmit(); }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && !busy) { event.stopPropagation(); editing.onCancel(); }
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                  event.preventDefault(); editing.onSubmit();
                }
              }}>
              <textarea autoFocus aria-label="编辑消息" rows={3} maxLength={2000} value={editing.draft} disabled={busy}
                onChange={(event) => editing.onChange(event.target.value)} />
              <div className="turn-edit-actions">
                <button type="button" aria-label="取消编辑" title="取消编辑" disabled={busy} onClick={editing.onCancel}>
                  <Icon name="close" size={17} />
                </button>
                <button type="submit" aria-label="发送为新版本" title="发送为新版本"
                  disabled={!editing.canSubmit || !editing.draft.trim() || editing.draft.trim() === turn.message.trim()}>
                  <Icon name="send" size={17} />
                </button>
              </div>
              {editing.error && <p className="call-error" role="alert">{editing.error}</p>}
            </form> : <>
              {turn.canvasSubmission ? <CanvasSubmissionCard submission={turn.canvasSubmission} />
                : <p className="user-message">{turn.message}</p>}
              {!readOnly && !playbackView && !debugMode && <div className="turn-actions" role="group" aria-label="消息操作">
                {versions && onSwitchBranch && <div className="turn-versions" role="group" aria-label={`消息版本 ${versions.index + 1}/${versions.ids.length}`}>
                  {([-1, 1] as const).map((step) => {
                    const id = versions.ids[versions.index + step];
                    const label = step < 0 ? "上一个版本" : "下一个版本";
                    return <button type="button" key={step} aria-label={label} aria-disabled={!canRevert || !id}
                      title={`${label}（${versions.index + 1}/${versions.ids.length}）`}
                      onClick={canRevert && id ? () => onSwitchBranch(id) : undefined}>
                      <Icon name="chevron" size={15} className={step < 0 ? "turn-prev" : undefined} />
                    </button>;
                  })}
                </div>}
                {editable && <button type="button" aria-label="编辑消息" title="编辑消息" aria-disabled={!revertEnabled}
                  aria-description={revertEnabled ? undefined : "联网后可编辑有轮前快照的消息"}
                  onClick={revertEnabled ? () => editable(turnIndex) : undefined}><Icon name="edit" size={16} /></button>}
                <button className="turn-revert" type="button" aria-haspopup="dialog" aria-label="撤回至此"
                  aria-disabled={!revertEnabled} aria-description={revertEnabled ? undefined : revertHint} title={revertHint}
                  onClick={revertEnabled ? () => onRevert(turnIndex) : undefined}><Icon name="undo" size={18} /></button>
              </div>}
            </>}
          </div>
          <div className="response-flow">
            {entries.length > 0 && <ConversationProcess showSummary={showSummary} hasReply={reply !== undefined} elapsedMs={turn.elapsedMs}>
              {entries}
            </ConversationProcess>}
            {reply && <AssistantMessage text={reply.text} favoriteReplyId={favoritesEnabled ? reply.id : undefined} />}
            {<ModelDraftRows drafts={turn === latest ? liveDrafts : undefined} />}
            {canvasQuestions.map(({ key, canvasId, question }) => {
              const prompt = canvasId ? experiences?.questions?.find((item) => item.id === canvasId) : undefined;
              if (!prompt) return <p key={key} className="assistant-message canvas-question-message">{question}</p>;
              return <ConversationQuestion key={key} question={prompt}
                answeredInConversation={answeredInConversation.has(prompt.id)}
                draftFor={(itemId) => questionDraftFor(prompt, itemId)}
                onDraftForChange={(itemId, next) => updateQuestionDraft(prompt, next, itemId)}
                stagedAnswer={stagedQuestionAnswerFor?.(prompt)}
                stagedAnswers={stagedQuestionAnswersFor?.(prompt)}
                disabled={!canStage} onStage={stageCanvasAction} onUnstage={removeStagedItem} />;
            })}
            {turn.status === "running" && !(turn === latest && (liveDrafts || isThinking)) && (
              pending ? <p className="working" role="status"><span />
                {turn === latest && preparingTool ? "正在准备工具调用" : "正在处理"}</p>
                : <p className="muted" role="status">进度暂未确认，已保存的内容仍可查看。</p>
            )}
            {turn.status === "stopped" && <p className="muted" role="status">本轮已停止，已保存的进度仍可查看。</p>}
            {turn.error && <p className="call-error" role="alert">{turn.error.message}</p>}
            {turn === latest && resumableRunId && onResume && !debugMode && !readOnly && ended && <div>
              <button className="secondary" type="button" onClick={onResume} disabled={!connected || Boolean(quotaNotice) || busy || stopping}>继续</button>
            </div>}
          </div>
        </section>
      );
    })}
  </>;
}
