"use client";

import { useId, useState, type ReactNode } from "react";
import { AgentComposer, type AgentComposerProps } from "@/components/agent/agent-composer";
import { AgentConversation, type AgentConversationProps, type AgentView } from "@/components/agent/agent-conversation";
import { AgentViewTabs } from "@/components/agent/agent-view-tabs";
import { TurnBranchMenu } from "@/components/agent/turn-user";
import type { AgentTurn } from "@/lib/client/agent-turn";
import type { TurnBranch } from "@/lib/turn-branches";

export function AgentWorkspace<T extends AgentTurn>({ heading, composerProps, branches, controlsDisabled, onSwitchBranch, ...conversation }: Pick<AgentConversationProps<T>,
  "turns" | "opening" | "notice" | "renderTool" | "questionsFor" | "controlsFor" | "follow" | "statusKey"> & {
  heading?: ReactNode;
  composerProps: AgentComposerProps;
  branches?: TurnBranch[];
  controlsDisabled?: boolean;
  onSwitchBranch?: (id: string) => void;
}) {
  const id = useId();
  const [view, setView] = useState<AgentView>("conversation");
  const conversationId = `${id}-conversation`;
  const conversationTabId = `${id}-conversation-tab`;
  const statusId = `${id}-status`;
  const statusTabId = `${id}-status-tab`;
  return <div className="agent-workspace">
    <header className="panel-heading agent-workspace-heading">
      {heading}
      {view === "conversation" && onSwitchBranch && <TurnBranchMenu branches={branches} disabled={controlsDisabled} onSelect={onSwitchBranch} />}
      <AgentViewTabs view={view} onSelect={setView} conversationId={conversationId} conversationTabId={conversationTabId}
        statusId={statusId} statusTabId={statusTabId} />
    </header>
    <AgentConversation {...conversation} view={view} conversationId={conversationId} conversationLabelId={conversationTabId}
      statusId={statusId} statusLabelId={statusTabId}
      composer={<div className="compose-area"><AgentComposer {...composerProps} /></div>} />
  </div>;
}
