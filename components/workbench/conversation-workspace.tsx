"use client";

import { useEffect, useMemo, useRef, type ComponentProps, type ReactNode, type RefObject } from "react";
import { AgentStatus } from "@/components/agent/trace-inspector";
import { modelDraftActivity } from "@/components/agent/model-call";
import { Icon } from "@/components/ui/icons";
import { ConversationTurns } from "@/components/workbench/conversation-turns";
import { SidebarViewTabs } from "@/components/workbench/sidebar-view-tabs";
import { WorkspaceSidebar } from "@/components/workbench/workspace-sidebar";
import type { SidebarView } from "@/hooks/use-replay";
import type { ConversationDetail } from "@/lib/probe-events";
import type { ModelCall } from "@/lib/client/call-utils";
import { experienceActivity, visibleDraftPaths, type Chat } from "@/lib/client/chat-state";
import { completedModelCalls, contextTokens, summarizeModelUsage } from "@/lib/client/usage-stats";

export function useTurnPresentation(chat: Chat, visibleStreaming: boolean, pending: boolean) {
  const latest = chat.turns.at(-1);
  const activeModel = visibleStreaming && latest?.status === "running"
    ? latest.entries.findLast((entry): entry is ModelCall => entry.kind === "model" && !entry.interrupted && entry.durationMs === undefined)
    : undefined;
  const preparingTool = activeModel?.streamPhase === "tool_arguments";
  const liveDrafts = preparingTool || activeModel?.streamPhase === "finishing" ? activeModel?.drafts : undefined;
  const answeredInConversation = useMemo(() => new Set(chat.turns.flatMap(({ canvasSubmission }) =>
    canvasSubmission?.type === "question" ? [canvasSubmission.id]
      : canvasSubmission?.type === "questions" ? canvasSubmission.answers.map(({ id }) => id)
      : canvasSubmission?.type === "batch" ? canvasSubmission.items.filter(({ type }) => type === "question").map(({ id }) => id)
      : [])), [chat.turns]);
  const draftPaths = useMemo(() => pending ? visibleDraftPaths(chat) : undefined, [pending, chat]);
  const { modelUsage, lastContext } = useMemo(() => {
    const calls = chat.turns.flatMap(completedModelCalls);
    const latestRequest = calls.findLast((call) => contextTokens(call) !== undefined);
    return { modelUsage: summarizeModelUsage(calls), lastContext: latestRequest && contextTokens(latestRequest) };
  }, [chat.turns]);
  const canvasActivity = pending && latest?.status === "running"
    ? (liveDrafts && modelDraftActivity(liveDrafts)) ?? experienceActivity(latest.entries, activeModel) : undefined;
  return {
    modelUsage, lastContext, draftPaths, canvasActivity,
    progress: {
      latest, activeModel, liveDrafts, answeredInConversation, preparingTool, visibleStreaming, pending,
      isThinking: Boolean(activeModel?.streamedThought && !activeModel.streamPhase),
    },
  };
}

export function ConversationWorkspace({
  inResearch, sidebarOpen, sidebarView, follow, conversationToggle, conversationCollapse,
  stagedCount, onCollapse, onExpand, onSelect, turnProps, modelUsage, agentKey, ephemeral, highlightedControl, orientSlot,
  otherBranches, branchMenuDisabled, onSwitchBranch, children,
}: {
  inResearch: boolean; sidebarOpen: boolean; sidebarView: SidebarView; follow: RefObject<boolean>;
  conversationToggle: RefObject<HTMLButtonElement | null>; conversationCollapse: RefObject<HTMLButtonElement | null>;
  stagedCount: number; onCollapse: () => void; onExpand: () => void; onSelect: (view: SidebarView) => void;
  turnProps: ComponentProps<typeof ConversationTurns>;
  modelUsage: ComponentProps<typeof AgentStatus>["modelUsage"];
  highlightedControl?: "collapse-sidebar" | "expand-sidebar" | "conversation";
  agentKey?: string; ephemeral?: boolean; orientSlot?: ReactNode; children: ReactNode;
  otherBranches?: ConversationDetail["otherBranches"];
  branchMenuDisabled?: boolean;
  onSwitchBranch?: (id: string) => void;
}) {
  const conversationTab = useRef<HTMLButtonElement>(null);
  const agentTab = useRef<HTMLButtonElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const branchMenu = useRef<HTMLDetailsElement>(null);
  const agentOpen = sidebarView === "agent";
  const { turns } = turnProps;

  useEffect(() => {
    const container = scroll.current;
    if ((!sidebarOpen && inResearch) || agentOpen || !container) return;
    if (follow.current) container.scrollTop = container.scrollHeight;
  }, [turns, sidebarOpen, inResearch, agentOpen, follow]);

  return <>
    {inResearch && <aside className="conversation-rail" aria-label="已收起的侧栏"
      data-collapsed={sidebarOpen ? "true" : undefined} inert={sidebarOpen} aria-hidden={sidebarOpen || undefined}>
      <button type="button" ref={conversationToggle} aria-controls="research-conversation" aria-expanded={false}
        data-tutorial-highlight={highlightedControl === "expand-sidebar" ? "target" : undefined}
        aria-label={stagedCount ? `展开侧栏，${stagedCount} 项暂存内容` : "展开侧栏"} onClick={onExpand}>
        <span className="conversation-rail-chevron"><Icon name="chevron" size={15} /></span>
        <span>{agentOpen ? "Agent 状态" : "探索对话"}</span>
        {stagedCount > 0 && <small className="rail-answer-count" aria-hidden="true">{stagedCount}</small>}
      </button>
    </aside>}
    <WorkspaceSidebar isSidebar={inResearch || agentOpen} hidden={inResearch && !sidebarOpen} ephemeral={ephemeral}
      tutorialOrient={Boolean(inResearch && orientSlot)}>
      {(inResearch || agentOpen) && <header className="panel-heading workspace-sidebar-heading">
        <SidebarViewTabs view={sidebarView} conversationRef={conversationTab} agentRef={agentTab} onSelect={onSelect}
          highlightConversation={highlightedControl === "conversation"} />
        {!agentOpen && Boolean(otherBranches?.length) && <details className="branch-menu" ref={branchMenu}>
          <summary className="icon-button" aria-label="切换其他分支" title="切换其他分支"><Icon name="branch" size={17} /></summary>
          <div className="branch-menu-options paper-surface" aria-label="其他分支">
            {otherBranches?.map(({ id, title }, index) => <button key={id} type="button" className="paper-action"
              disabled={branchMenuDisabled} onClick={() => {
                if (branchMenu.current) branchMenu.current.open = false;
                onSwitchBranch?.(id);
              }}>{title}{otherBranches.some((branch, i) => i !== index && branch.title === title) ? ` · ${index + 1}` : ""}</button>)}
          </div>
        </details>}
        <button type="button" className="icon-button sidebar-collapse" ref={conversationCollapse}
          aria-label={inResearch ? "收起侧栏" : "关闭 Agent 状态"} aria-expanded
          data-tutorial-highlight={highlightedControl === "collapse-sidebar" ? "target" : undefined}
          aria-controls={agentOpen ? "agent-status-panel" : "research-conversation"}
          onClick={onCollapse}><Icon name="chevron" size={17} /></button>
      </header>}
      <section className={inResearch ? "conversation canvas-conversation" : "conversation is-empty"}
        id="research-conversation" aria-label="探索对话" hidden={agentOpen}
        data-tutorial-orient={inResearch && orientSlot ? "true" : undefined}>
        <div className="conversation-scroll" ref={scroll} onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          follow.current = scrollHeight - scrollTop - clientHeight < 72;
        }}>
          {orientSlot ?? <div className="conversation-content"><ConversationTurns {...turnProps} turns={inResearch ? turns : []} /></div>}
        </div>
        {children}
      </section>
      <section className="agent-status-panel" id="agent-status-panel" aria-labelledby="sidebar-tab-agent" hidden={!agentOpen}>
        <AgentStatus key={agentKey} turns={turns} modelUsage={modelUsage} sampledUsage={ephemeral} />
      </section>
    </WorkspaceSidebar>
  </>;
}
