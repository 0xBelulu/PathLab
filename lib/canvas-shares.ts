import type { CanvasContinuation } from "./canvas-interactions";
import type { ExperienceCollection } from "./experiences";

export type SharedCanvasContent = Omit<ExperienceCollection, "continuations"> & {
  continuations?: Omit<CanvasContinuation, "request">[];
};

export type CanvasSnapshot = { title: string; experiences: SharedCanvasContent };
export type CanvasSharePreview = { revision: number; snapshot: CanvasSnapshot };
export type CanvasShare = { token: string; title: string; createdAt: number };
export type PublishedCanvas = { snapshot: CanvasSnapshot; createdAt: number };

export function canvasSharePath(token: string) {
  return "/share?token=" + encodeURIComponent(token);
}
