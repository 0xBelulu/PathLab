"use client";

import { useRef, type RefObject } from "react";
import type { SidebarView } from "@/hooks/use-replay";
import { useSlidingIndicator } from "@/hooks/use-sliding-indicator";

/** 侧栏顶部的视图切换：白色滑块跟随选中项滑动。 */
export function SidebarViewTabs({ view, conversationRef, agentRef, onSelect, highlightConversation }: {
  view: SidebarView;
  conversationRef: RefObject<HTMLButtonElement | null>;
  agentRef: RefObject<HTMLButtonElement | null>;
  onSelect: (view: SidebarView) => void;
  highlightConversation?: boolean;
}) {
  const tabsRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const agentActive = view === "agent";

  useSlidingIndicator(tabsRef, indicatorRef, '[aria-selected="true"]', view);

  return <div className="sidebar-view-tabs" role="tablist" aria-label="侧栏视图" ref={tabsRef} onKeyDown={(event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const next: SidebarView = event.key === "Home" ? "conversation"
      : event.key === "End" ? "agent"
        : agentActive ? "conversation" : "agent";
    onSelect(next);
    (next === "conversation" ? conversationRef : agentRef).current?.focus();
  }}>
    <span className="sliding-tab-indicator sidebar-tab-indicator" aria-hidden="true" ref={indicatorRef} />
    <button type="button" role="tab" ref={conversationRef} id="sidebar-tab-conversation"
      className="sidebar-view-tab" aria-selected={!agentActive} aria-controls="research-conversation"
      data-tutorial-highlight={highlightConversation ? "target" : undefined}
      tabIndex={!agentActive ? 0 : -1}
      onClick={() => onSelect("conversation")}>
      探索对话
    </button>
    <button type="button" role="tab" ref={agentRef} id="sidebar-tab-agent"
      className="sidebar-view-tab" aria-selected={agentActive} aria-controls="agent-status-panel"
      tabIndex={agentActive ? 0 : -1}
      onClick={() => onSelect("agent")}>
      Agent 状态
    </button>
  </div>;
}
