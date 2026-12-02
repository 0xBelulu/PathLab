"use client";

import { useRef, type RefObject } from "react";
import { useSlidingIndicator } from "@/hooks/use-sliding-indicator";
import type { AgentView } from "@/components/agent/agent-conversation";

export function AgentViewTabs({ view, onSelect, conversationId, statusId, conversationTabId, statusTabId,
  conversationLabel = "对话", conversationRef, agentRef, highlightConversation,
}: {
  view: AgentView;
  onSelect: (view: AgentView) => void;
  conversationId: string;
  statusId: string;
  conversationTabId?: string;
  statusTabId?: string;
  conversationLabel?: string;
  conversationRef?: RefObject<HTMLButtonElement | null>;
  agentRef?: RefObject<HTMLButtonElement | null>;
  highlightConversation?: boolean;
}) {
  const tabsRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const conversationButton = useRef<HTMLButtonElement>(null);
  const agentButton = useRef<HTMLButtonElement>(null);
  const conversationTab = conversationRef ?? conversationButton;
  const agentTab = agentRef ?? agentButton;
  const agentActive = view === "agent";

  useSlidingIndicator(tabsRef, indicatorRef, '[aria-selected="true"]', view);

  return <div className="sidebar-view-tabs paper-switch" role="tablist" aria-label="侧栏视图" ref={tabsRef} onKeyDown={(event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const next = event.key === "Home" ? "conversation" : event.key === "End" ? "agent" : agentActive ? "conversation" : "agent";
    onSelect(next);
    (next === "conversation" ? conversationTab : agentTab).current?.focus();
  }}>
    <span className="sliding-tab-indicator paper-switch-indicator" aria-hidden="true" ref={indicatorRef} />
    <button type="button" role="tab" ref={conversationTab} id={conversationTabId}
      className="sidebar-view-tab" aria-selected={!agentActive} aria-controls={conversationId}
      data-tutorial-highlight={highlightConversation ? "target" : undefined}
      tabIndex={!agentActive ? 0 : -1} onClick={() => onSelect("conversation")}>
      {conversationLabel}
    </button>
    <button type="button" role="tab" ref={agentTab} id={statusTabId}
      className="sidebar-view-tab" aria-selected={agentActive} aria-controls={statusId}
      tabIndex={agentActive ? 0 : -1} onClick={() => onSelect("agent")}>
      Agent 状态
    </button>
  </div>;
}
