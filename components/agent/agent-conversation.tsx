"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AgentTurnView, type AgentToolRenderer } from "@/components/agent/agent-turn";
import { SubmittedAgentAnswers } from "@/components/agent/submitted-answers";
import { TurnMessage, type TurnMessageControls } from "@/components/agent/turn-user";
import { AgentStatus, type AgentStatusContext } from "@/components/agent/trace-inspector";
import type { AgentQuestion } from "@/lib/agent-questions";
import type { AgentTurn } from "@/lib/client/agent-turn";
import type { ModelCall } from "@/lib/client/call-utils";
import type { UsageSummary } from "@/lib/client/usage-stats";

export type AgentView = "conversation" | "agent";

export type AgentConversationProps<T extends AgentTurn = AgentTurn> = {
  turns: T[];
  view?: AgentView;
  opening?: ReactNode;
  notice?: ReactNode;
  composer?: ReactNode;
  renderReply?: (turn: T) => ReactNode;
  renderUserContext?: (turn: T) => ReactNode;
  questionsFor?: (index: number) => readonly AgentQuestion[] | undefined;
  controlsFor?: (turn: T, index: number) => TurnMessageControls | undefined;
  renderTool?: AgentToolRenderer;
  conversationId?: string;
  conversationLabelId?: string;
  statusId?: string;
  statusLabelId?: string;
  label?: string;
  className?: string;
  scrollClassName?: string;
  contentClassName?: string;
  follow?: RefObject<boolean>;
  active?: boolean;
  context?: AgentStatusContext<T>;
  modelUsage?: UsageSummary;
  sampledUsage?: boolean;
  statusKey?: string;
  paneData?: Partial<Record<`data-${string}`, string>>;
  children?: ReactNode;
};

export function AgentConversation<T extends AgentTurn>({ turns, view = "conversation", opening, notice, composer, renderReply, renderUserContext, renderTool, questionsFor, controlsFor,
  conversationId, conversationLabelId, statusId, statusLabelId, label = "对话", className = "conversation", scrollClassName = "conversation-scroll",
  contentClassName = "conversation-content", follow, active = true, context, modelUsage, sampledUsage, statusKey, paneData, children,
}: AgentConversationProps<T>) {
  const scroll = useRef<HTMLDivElement>(null);
  const localFollow = useRef(true);
  const [touchActions, setTouchActions] = useState<number>();
  const following = follow ?? localFollow;
  const statusOpen = view === "agent";
  const latest = turns.at(-1);
  const activeModel = latest?.status === "running"
    ? latest.entries.findLast((entry): entry is ModelCall => entry.kind === "model" && !entry.interrupted && entry.durationMs === undefined)
    : undefined;

  useEffect(() => {
    const container = scroll.current;
    if (active && !statusOpen && container && following.current) container.scrollTop = container.scrollHeight;
  }, [turns, active, statusOpen, following]);

  return <>
    <section className={`agent-conversation-pane ${className}`} id={conversationId}
      role={conversationLabelId ? "tabpanel" : undefined} aria-label={conversationLabelId ? undefined : label}
      aria-labelledby={conversationLabelId} hidden={statusOpen} {...paneData}>
      <div className={scrollClassName} ref={scroll} onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        following.current = scrollHeight - scrollTop - clientHeight < 72;
      }}>
        {children ?? <>
          <div className={contentClassName} role="log" aria-label={`${label}记录`}>
            {opening}
            {turns.map((turn, index) => {
              const controls = controlsFor?.(turn, index);
              return <AgentTurnView key={turn.id} turn={turn} number={index + 1}
                live={turn === latest && turn.status === "running"} activeModel={turn === latest ? activeModel : undefined}
                renderReply={renderReply && (() => renderReply(turn))} renderTool={renderTool}
                user={<TurnMessage message={turn.message} context={renderUserContext?.(turn)} controls={controls} actionsOpen={touchActions === turn.id}
                  onToggleActions={() => setTouchActions((current) => current === turn.id ? undefined : turn.id)}>
                  {turn.response?.answers?.length ? <SubmittedAgentAnswers response={turn.response} questions={questionsFor?.(index)} /> : undefined}
                </TurnMessage>} />;
            })}
          </div>
          {notice}
        </>}
      </div>
      {composer}
    </section>
    <section className="agent-status-panel" id={statusId} role={statusLabelId ? "tabpanel" : undefined} aria-label={statusLabelId ? undefined : "Agent 状态"}
      aria-labelledby={statusLabelId} hidden={!statusOpen}>
      <AgentStatus key={statusKey} turns={turns} context={context} modelUsage={modelUsage} sampledUsage={sampledUsage} />
    </section>
  </>;
}
