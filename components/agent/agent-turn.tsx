"use client";

import { Fragment, type ReactNode } from "react";
import { AssistantMessage, ConversationProcess } from "@/components/agent/conversation-body";
import { ModelInlineCall } from "@/components/agent/model-call";
import { AgentToolCall } from "@/components/agent/tool-call";
import type { AgentTurn } from "@/lib/client/agent-turn";
import { modelThought, type ModelCall, type ToolCall } from "@/lib/client/call-utils";

export type AgentToolRenderer = (call: ToolCall, state: { ended: boolean; live: boolean }) => ReactNode;

export function AgentTurnView({ turn, number, className = "turn", showNumber, live = false, activeModel,
  favoriteReplies, user, afterReply, afterStatus, renderReply, renderTool, pendingLabel = "正在处理",
}: {
  turn: AgentTurn;
  number: number;
  className?: string;
  showNumber?: boolean;
  live?: boolean;
  activeModel?: ModelCall;
  favoriteReplies?: boolean;
  user?: ReactNode;
  afterReply?: ReactNode;
  afterStatus?: ReactNode;
  renderReply?: () => ReactNode;
  renderTool?: AgentToolRenderer;
  pendingLabel?: string | false;
}) {
  const visibleEntries = turn.entries.filter((entry) => entry.kind === "assistant" || !entry.interrupted);
  const last = visibleEntries.at(-1);
  const reply = turn.status === "done" && last?.kind === "assistant" ? last : undefined;
  const process = (reply ? visibleEntries.slice(0, -1) : visibleEntries)
    .filter((entry) => entry.kind !== "model" || entry.error || modelThought(entry));
  const ended = turn.status !== "running";
  const showPending = !ended && pendingLabel &&
    (!process.length || (activeModel && (activeModel.streamPhase || !modelThought(activeModel))));

  return <section className={className} aria-label={`第 ${number} 轮对话`} aria-busy={!ended}>
    {showNumber && <span className="turn-index" aria-hidden="true">{String(number).padStart(2, "0")}</span>}
    {user ?? <div className="turn-user"><p className="user-message">{turn.message}</p></div>}
    <div className="response-flow">
      {process.length > 0 && <ConversationProcess showSummary={ended} hasReply={Boolean(reply)} elapsedMs={turn.elapsedMs}>
        {process.map((entry, index) => {
          if (entry.kind === "assistant") return <AssistantMessage key={`${entry.id}-${index}`} text={entry.text}
            favoriteReplyId={favoriteReplies && ended ? entry.id : undefined}
            streaming={live && entry.id === activeModel?.id && (!activeModel.streamPhase || activeModel.streamPhase === "answer")} />;
          if (entry.kind === "model") return <ModelInlineCall key={entry.id} call={entry} ended={ended} live={live} />;
          return <Fragment key={entry.id}>{renderTool?.(entry, { ended, live }) ?? <AgentToolCall call={entry} ended={ended} />}</Fragment>;
        })}
      </ConversationProcess>}
      {reply && (renderReply?.() ?? <AssistantMessage text={reply.text} favoriteReplyId={favoriteReplies ? reply.id : undefined} />)}
      {afterReply}
      {showPending && <p className="working" role="status"><span />
        {activeModel?.streamPhase === "tool_arguments" ? "正在准备工具调用" : pendingLabel}
      </p>}
      {turn.status === "stopped" && <p className="muted" role="status">本轮已停止，已保存的进度仍可查看。</p>}
      {turn.error && <p className="call-error" role="alert">{turn.error.message}</p>}
      {afterStatus}
    </div>
  </section>;
}
