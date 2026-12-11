"use client";

import { useState } from "react";
import type { CanvasSnapshot, SharedTurn } from "@/lib/canvas-shares";
import { recordedToolName } from "@/lib/tool-names";
import { CanvasSubmissionCard } from "@/components/canvas/canvas-submission";
import { MessageQuoteDisclosure } from "@/components/agent/message-quotes";
import { TurnMessage } from "@/components/agent/turn-user";
import { ExperienceGallery } from "@/components/experiences/experience-gallery";
import { AssistantMessage, ConversationProcess } from "@/components/workbench/conversation-body";
import { InlineCall } from "@/components/workbench/inline-call";
import { PaperSwitch } from "@/components/ui/paper-switch";
import { useCompactWorkbench } from "@/hooks/use-compact-workbench";

const sharedViews = [{ value: "canvas", label: "探索画布" }, { value: "conversation", label: "探索对话" }] as const;

function SharedConversationTurn({ turn, number }: { turn: SharedTurn; number: number }) {
  const last = turn.entries.at(-1);
  const reply = turn.status === "done" && last?.kind === "assistant" ? last : undefined;
  const process = (reply ? turn.entries.slice(0, -1) : turn.entries)
    .filter((entry) => entry.kind !== "model" || entry.streamedThought || entry.error);

  return <section className="turn" aria-label={`第 ${number} 轮对话`}>
    <span className="turn-index" aria-hidden="true">{String(number).padStart(2, "0")}</span>
    <TurnMessage message={turn.message} context={turn.quotes && <MessageQuoteDisclosure quotes={turn.quotes} />}>
      {turn.canvasSubmission && <CanvasSubmissionCard submission={turn.canvasSubmission} />}
    </TurnMessage>
    <div className="response-flow">
      {process.length > 0 && <ConversationProcess showSummary hasReply={Boolean(reply)} elapsedMs={turn.elapsedMs}>
        {process.map((entry) => entry.kind === "assistant" ? <AssistantMessage key={entry.id} text={entry.text} />
          : <InlineCall key={entry.id} ended={turn.status !== "running"}
            call={entry.kind === "model" ? { ...entry, name: "model", input: undefined }
              : { ...entry, name: recordedToolName(entry.name) }} />)}
      </ConversationProcess>}
      {reply && <AssistantMessage text={reply.text} />}
      {turn.questions.map((question, index) => <p key={index} className="assistant-message canvas-question-message">{question}</p>)}
      {turn.status === "running" && <p className="muted">快照保留到本轮已保存的进度。</p>}
      {turn.status === "stopped" && <p className="muted">本轮已停止。</p>}
      {turn.error && <p className="call-error">{turn.error.message}</p>}
    </div>
  </section>;
}

export function SharedCanvas({ snapshot, spread = false }: { snapshot: CanvasSnapshot; spread?: boolean }) {
  const compact = useCompactWorkbench();
  const showSpread = spread && !compact;
  const [view, setView] = useState<"canvas" | "conversation">("canvas");
  const canvas = <ExperienceGallery title={snapshot.title} collection={snapshot.experiences}
    compact={compact} shared finished failed={false} paused submitting={false} interactionError="" />;
  if (!snapshot.turns) return canvas;

  return <div className="shared-exploration" data-layout={showSpread ? "spread" : undefined}>
    {!showSpread && <div className="shared-view-switch">
      <PaperSwitch label="快照视图" value={view} options={sharedViews} onChange={setView} />
    </div>}
    <div className={showSpread ? "shared-exploration-panes paper-surface" : "shared-exploration-panes"} data-view={showSpread ? undefined : view}>
      <div className="shared-exploration-canvas">{canvas}</div>
      <aside className="shared-exploration-conversation conversation canvas-conversation" aria-label="探索对话">
        <header className="shared-conversation-heading"><h2>探索对话</h2></header>
        <div className="conversation-scroll" tabIndex={0} aria-label="对话内容">
          <div className="conversation-content">
            {snapshot.turns.map((turn, index) => <SharedConversationTurn key={index} turn={turn} number={index + 1} />)}
          </div>
        </div>
      </aside>
    </div>
  </div>;
}
