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
export type NotebookBook = { id: string; title: string; createdAt: number };
// 旧版离线缓存里的条目没有 notebookId，统一归到随手记。
export type NotebookEntry = NotebookCapture & { id: string; createdAt: number; notebookId?: string };
export type NotebookSnapshot = { version: number; books: NotebookBook[]; entries: NotebookEntry[] };
export type NotebookChange =
  | { id: string; action?: never; entry?: NotebookEntry; book?: never }
  | { id: string; action?: never; book: NotebookBook; entry?: never }
  | { id: string; action: "renameBook"; notebookId: string; title: string }
  | { id: string; action: "deleteBook"; notebookId: string };

export const defaultNotebook: NotebookBook = { id: "default", title: "随手记", createdAt: 0 };
export const notebookTitleLimit = 40;
export const notebookQuoteLimit = 2400;
export const notebookTargetPattern = /^(?:path|person|thought|question|experiment|continuation|reply):[\w.:-]{1,100}$/;

export function notebookSourceKey({ conversationId, target, kind, text }: NotebookCapture) {
  return JSON.stringify([conversationId, target, kind, kind === "quote" ? text : ""]);
}
