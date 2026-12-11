"use client";

import { useMemo, useRef, type ComponentProps, type ReactNode, type RefObject } from "react";
import { AgentConversation } from "@/components/agent/agent-conversation";
import { TurnBranchMenu } from "@/components/agent/turn-user";
import { modelDraftActivity } from "@/components/workbench/canvas-model-drafts";
import { Icon } from "@/components/ui/icons";
import { canvasStatusContext } from "@/components/workbench/canvas-agent-status";
import { ConversationTurns } from "@/components/workbench/conversation-turns";
import { SidebarViewTabs } from "@/components/workbench/sidebar-view-tabs";
import { WorkspaceSidebar } from "@/components/workbench/workspace-sidebar";
import type { SidebarView } from "@/hooks/use-replay";
import type { ConversationDetail } from "@/lib/probe-events";
import type { ModelCall } from "@/lib/client/call-utils";
import { experienceActivity, visibleDraftPaths, type Chat } from "@/lib/client/chat-state";
import { completedModelCalls, contextTokens, formatCost, formatK, summarizeModelUsage, type UsageSummary } from "@/lib/client/usage-stats";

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
  otherBranches, branchMenuDisabled, onSwitchBranch, children, compact, lastContext,
}: {
  inResearch: boolean; sidebarOpen: boolean; sidebarView: SidebarView; follow: RefObject<boolean>;
  conversationToggle: RefObject<HTMLButtonElement | null>; conversationCollapse: RefObject<HTMLButtonElement | null>;
  stagedCount: number; onCollapse: () => void; onExpand: () => void; onSelect: (view: SidebarView) => void;
  turnProps: ComponentProps<typeof ConversationTurns>;
  modelUsage: UsageSummary;
  highlightedControl?: "collapse-sidebar" | "expand-sidebar" | "conversation";
  agentKey?: string; ephemeral?: boolean; orientSlot?: ReactNode; children: ReactNode;
  otherBranches?: ConversationDetail["otherBranches"];
  branchMenuDisabled?: boolean;
  onSwitchBranch?: (id: string) => void;
  compact?: boolean;
  lastContext?: number;
}) {
  const conversationTab = useRef<HTMLButtonElement>(null);
  const agentTab = useRef<HTMLButtonElement>(null);
  const agentOpen = sidebarView === "agent";
  const bottomControls = Boolean(compact && inResearch);
  const { turns } = turnProps;
  const views = <SidebarViewTabs view={sidebarView} conversationRef={conversationTab} agentRef={agentTab} onSelect={onSelect}
    conversationLabel={bottomControls ? "对话" : undefined} highlightConversation={highlightedControl === "conversation"} />;
  const branches = !agentOpen && onSwitchBranch && <TurnBranchMenu branches={otherBranches} disabled={branchMenuDisabled} onSelect={onSwitchBranch} />;

  return <>
    {inResearch && !compact && <aside className="conversation-rail" aria-label="已收起的侧栏"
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
      {!bottomControls && (inResearch || agentOpen) && <header className="panel-heading workspace-sidebar-heading">
        {views}
        {branches}
        {(!compact || !inResearch) && <button type="button" className="icon-button sidebar-collapse" ref={conversationCollapse}
          aria-label={inResearch ? "收起侧栏" : "关闭 Agent 状态"} aria-expanded
          data-tutorial-highlight={highlightedControl === "collapse-sidebar" ? "target" : undefined}
          aria-controls={agentOpen ? "agent-status-panel" : "research-conversation"}
          onClick={onCollapse}><Icon name="chevron" size={17} /></button>}
      </header>}
      <AgentConversation turns={turns} view={sidebarView} context={canvasStatusContext} conversationId="research-conversation"
        conversationLabelId={inResearch || agentOpen ? "sidebar-tab-conversation" : undefined}
        statusId="agent-status-panel" statusLabelId={inResearch || agentOpen ? "sidebar-tab-agent" : undefined} label="探索对话" follow={follow}
        className={inResearch ? "conversation canvas-conversation" : "conversation is-empty"}
        paneData={inResearch && orientSlot ? { "data-tutorial-orient": "true" } : undefined} active={!inResearch || sidebarOpen}
        modelUsage={modelUsage} sampledUsage={ephemeral} statusKey={agentKey} composer={children}>
        {orientSlot ?? <div className="conversation-content"><ConversationTurns {...turnProps} turns={inResearch ? turns : []} /></div>}
      </AgentConversation>
      {bottomControls && <footer className="workspace-sidebar-footer">
        {views}
        <span className="workspace-sidebar-usage">
          {modelUsage.cost !== undefined && <span>{modelUsage.missingCost ? "已计 " : ""}{formatCost(modelUsage.cost)}</span>}
          {lastContext !== undefined && <span>上下文 {formatK(lastContext)}</span>}
        </span>
        {branches}
      </footer>}
    </WorkspaceSidebar>
  </>;
}
