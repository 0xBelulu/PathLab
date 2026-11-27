import type { ExperienceBlockRef } from "./experiences";

export type NotebookTarget = ExperienceBlockRef | `person:${string}` | `reply:${string}`;
export type NotebookCapture = {
  conversationId: string;
  exploration: string;
  target: NotebookTarget;
  title: string;
  kind: "card" | "quote";
  text: string;
};
export type NotebookEntry = NotebookCapture & { id: string; createdAt: number };
export type NotebookSnapshot = { version: number; entries: NotebookEntry[] };
export type NotebookChange = { id: string; entry?: NotebookEntry };

export const notebookQuoteLimit = 2400;
export const notebookTargetPattern = /^(?:path|person|thought|question|experiment|continuation|reply):[\w.:-]{1,100}$/;

export function notebookSourceKey({ conversationId, target, kind, text }: NotebookCapture) {
  return JSON.stringify([conversationId, target, kind, kind === "quote" ? text : ""]);
}
