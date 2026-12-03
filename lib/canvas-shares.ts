import type { CanvasContinuationDisplay } from "./canvas-interactions";
import type { ExperienceCollection } from "./experiences";
import type { Turn } from "./client/chat-state";
import type { AssistantText, ModelCall, ToolCallView } from "./client/call-utils";

export type SharedCanvasContent = Omit<ExperienceCollection, "continuations"> & {
  continuations?: CanvasContinuationDisplay[];
};

export type SharedTurn = Pick<Turn, "message" | "canvasSubmission" | "quotes" | "status" | "elapsedMs" | "error"> & {
  entries: (AssistantText | Pick<ModelCall, "kind" | "id" | "durationMs" | "error" | "streamedThought"> | ToolCallView)[];
  questions: string[];
};

export type CanvasSnapshot = { title: string; experiences: SharedCanvasContent; turns?: SharedTurn[] };
export type CanvasSharePreview = { revision: number; snapshot: CanvasSnapshot };
export type CanvasShare = { token: string; title: string; createdAt: number };
export type PublishedCanvas = { snapshot: CanvasSnapshot; createdAt: number };

export function canvasSharePath(token: string) {
  return "/share?token=" + encodeURIComponent(token);
}
