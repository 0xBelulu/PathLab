"use client";

import { memo, useLayoutEffect, useState, type ReactNode } from "react";
import { elapsedLabel } from "@/lib/client/call-utils";
import { Disclosure } from "@/components/ui/disclosure";
import { SafeMarkdown } from "@/components/ui/markdown";

// memo 避免工具/思考等事件触发时重解析整段 Markdown；流式正文变化时仍会重渲染。
export const AssistantMessage = memo(function AssistantMessage({ text, streaming, notebookId }: {
  text: string; streaming?: boolean; notebookId?: string;
}) {
  return (
    <div className={streaming ? "assistant-message is-streaming" : "assistant-message"}
      data-notebook-quote={notebookId ? `reply:${notebookId}` : undefined} tabIndex={notebookId ? -1 : undefined}>
      <SafeMarkdown text={text} tableClass="message-table" />
    </div>
  );
});

export function ConversationProcess({ showSummary, hasReply, elapsedMs, children, notebookJump }: {
  showSummary: boolean; hasReply: boolean; elapsedMs?: number; children: ReactNode; notebookJump?: object;
}) {
  const [openOverride, setOpenOverride] = useState<boolean>();
  useLayoutEffect(() => { if (notebookJump) setOpenOverride(true); }, [notebookJump]);
  const label = showSummary ? (elapsedMs === undefined ? "研究过程" : `已工作 ${elapsedLabel(elapsedMs)}`) : undefined;
  return <div className="conversation-process">
    <Disclosure label={label} toggleClassName="conversation-process-toggle" open={openOverride ?? !hasReply} onOpenChange={setOpenOverride}>
      <div className="response-flow conversation-process-entries">{children}</div>
    </Disclosure>
  </div>;
}
