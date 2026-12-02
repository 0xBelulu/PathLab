"use client";

import type { AgentStatusContext } from "@/components/agent/trace-inspector";
import { canvasItemTitle, continuationResponseText, type CanvasSubmission } from "@/lib/canvas-interactions";
import type { Turn } from "@/lib/client/chat-state";
import { buildSnapshot } from "@/lib/client/context-assembly";

const submissionKinds: Record<CanvasSubmission["type"], string> = {
  thought: "Thought", question: "问答", questions: "问答", batch: "画布内容", experiment: "实验", continuation: "继续",
};

function submissionLabel(submission: CanvasSubmission) {
  if (submission.type === "question") return canvasItemTitle(submission);
  if (submission.type === "questions") return submission.message || submission.answers.map(canvasItemTitle).join("、");
  if (submission.type === "batch") return submission.message || submission.items.map(canvasItemTitle).join("、");
  if (submission.type === "continuation") return continuationResponseText(submission.response) || submission.invitation;
  return submission.title;
}

export const canvasStatusContext: AgentStatusContext<Turn> = {
  buildSnapshot,
  messageLabel: ({ canvasSubmission, message }) => canvasSubmission
    ? { text: submissionLabel(canvasSubmission), badge: submissionKinds[canvasSubmission.type], badgeTitle: "画布提交" }
    : { text: message },
  summaryItems: ({ segments }) => {
    const revision = segments.findLast(({ kind, label }) => kind === "injection" && label === "画布索引")?.detail;
    return revision && <span>画布 {revision}</span>;
  },
};
