"use client";

import type { ComponentProps } from "react";
import { AgentViewTabs } from "@/components/agent/agent-view-tabs";

export function SidebarViewTabs(props: Pick<ComponentProps<typeof AgentViewTabs>,
  "view" | "conversationRef" | "agentRef" | "onSelect" | "highlightConversation" | "conversationLabel">) {
  return <AgentViewTabs {...props} conversationLabel={props.conversationLabel ?? "探索对话"} conversationId="research-conversation" statusId="agent-status-panel"
    conversationTabId="sidebar-tab-conversation" statusTabId="sidebar-tab-agent" />;
}
