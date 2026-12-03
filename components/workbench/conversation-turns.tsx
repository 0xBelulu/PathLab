"use client";

import { useState } from "react";
import type { ModelCall } from "@/lib/client/call-utils";
import { turnCanvasQuestions, type Turn } from "@/lib/client/chat-state";
import type { CanvasAction, CanvasQuestion, QuestionAnswer, QuestionDraft } from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";
import { AgentTurnView } from "@/components/agent/agent-turn";
import { MessageQuoteDisclosure } from "@/components/agent/message-quotes";
import { TurnMessage, type TurnEdit } from "@/components/agent/turn-user";
import { InlineCall } from "@/components/workbench/inline-call";
import { ModelDraftRows } from "@/components/workbench/canvas-model-drafts";
import { CanvasSubmissionCard } from "@/components/canvas/canvas-submission";
import { ConversationQuestion } from "@/components/canvas/conversation-question";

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
  edit?: Omit<TurnEdit, "maxLength" | "busy"> & { turnIndex: number };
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
      const editable = !turn.canvasSubmission && turn.message ? onEdit : undefined;
      const editing = edit?.turnIndex === turnIndex ? edit : undefined;
      const controls = !readOnly && !playbackView && !debugMode ? {
        versions: versions && onSwitchBranch ? { value: versions, enabled: canRevert, onSelect: onSwitchBranch } : undefined,
        edit: editable ? { enabled: revertEnabled, hint: "联网后可编辑有轮前快照的消息", onEdit: () => editable(turnIndex) } : undefined,
        revert: { enabled: revertEnabled, hint: revertHint, onRevert: () => onRevert(turnIndex) },
        editing: editing ? { ...editing, busy, maxLength: 2000 } : undefined,
      } : undefined;
      const canvasQuestions = turnCanvasQuestions(turn.entries.filter((entry) => entry.kind === "assistant" || !entry.interrupted));
      const ended = turn.status !== "running";
      return (
        <AgentTurnView key={turn.id} turn={turn} number={turnNumber} showNumber modelReceipts={false}
          favoriteReplies={favoritesEnabled} activeModel={turn === latest ? activeModel : undefined}
          live={visibleStreaming && turn === latest && !ended} pendingLabel={false}
          renderTool={(call, state) => <InlineCall call={call} {...state} />}
          user={<TurnMessage message={turn.message} controls={controls} actionsOpen={touchActions === turnIndex}
            context={turn.quotes && <MessageQuoteDisclosure quotes={turn.quotes} />}
            onToggleActions={() => setTouchActions(touchActions === turnIndex ? undefined : turnIndex)}>
            {turn.canvasSubmission ? <CanvasSubmissionCard submission={turn.canvasSubmission} /> : undefined}
          </TurnMessage>}
          afterReply={<>
            <ModelDraftRows drafts={turn === latest ? liveDrafts : undefined} />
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
          </>}
          afterStatus={turn === latest && resumableRunId && onResume && !debugMode && !readOnly && ended ? <div>
              <button className="secondary" type="button" onClick={onResume} disabled={!connected || Boolean(quotaNotice) || busy || stopping}>继续</button>
            </div> : undefined} />
      );
    })}
  </>;
}
