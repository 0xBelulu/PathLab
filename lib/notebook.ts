import type { ExperienceBlockRef } from "./experiences";

export type NotebookTarget = ExperienceBlockRef | `person:${string}` | `reply:${string}`;
export type NotebookCardFace = {
  paper?: 0 | 1 | 2;
  portraits?: string[];
  count?: number;
  name?: string;
  label?: string;
  details?: string[];
};
export type NotebookPoint = { x: number; y: number };
export type NotebookMove = NotebookPoint & { editedAt: number; editId: string };
export type NotebookPlacement = NotebookPoint & Partial<Pick<NotebookMove, "editedAt" | "editId">>;
export type NotebookCapture = {
  conversationId: string;
  exploration: string;
  target: NotebookTarget;
  title: string;
  kind: "card" | "quote";
  text: string;
  face?: NotebookCardFace;
};
export type NotebookBook = { id: string; title: string; createdAt: number };
// 旧版离线缓存里的条目没有 notebookId，统一归到随手记。
export type NotebookEntry = NotebookCapture & { id: string; createdAt: number; notebookId?: string; placement?: NotebookPlacement };
export type PlacedNotebookEntry = NotebookEntry & { placement: NotebookPlacement };
export type NotebookSnapshot = { version: number; books: NotebookBook[]; entries: NotebookEntry[] };
export type NotebookChange =
  | { id: string; action?: never; entry?: NotebookEntry; book?: never }
  | { id: string; action?: never; book: NotebookBook; entry?: never }
  | { id: string; action: "renameBook"; notebookId: string; title: string }
  | { id: string; action: "deleteBook"; notebookId: string }
  | { id: string; action: "move"; notebookId: string; entryId: string; placement: NotebookMove };

export const defaultNotebook: NotebookBook = { id: "default", title: "随手记", createdAt: 0 };
export const notebookTitleLimit = 40;
export const notebookQuoteLimit = 2400;
export const notebookTargetPattern = /^(?:path|person|thought|question|experiment|note|continuation|reply):[\w.:-]{1,100}$/;
export const notebookPortraitPattern = /^\/avatars\/line-(?:bob\.png|glasses\.png|waves\.png|neutral\.svg)$/;
// 保留 0013_notebook_collage.sql 的两列起点和纸边间距。
export const notebookPieceSize = { width: 232, height: 192 };
export const notebookGrid = { inset: 24, column: 260, gap: 14, step: 20 };
export const notebookQuoteSize = { shortLimit: 12, short: 32, mediumLimit: 36, medium: 84, long: 182 };
export const notebookPositionLimit = 1_000_000;

export function snapNotebookPoint({ x, y }: NotebookPoint): NotebookPoint {
  const { inset, step } = notebookGrid;
  const first = Math.ceil((-notebookPositionLimit - inset) / step);
  const last = Math.floor((notebookPositionLimit - inset) / step);
  const snap = (value: number) => inset + Math.max(first, Math.min(last, Math.round((value - inset) / step))) * step;
  return { x: snap(x), y: snap(y) };
}

export function notebookPieceHeight({ kind, text }: Pick<NotebookCapture, "kind" | "text">) {
  if (kind === "card") return notebookPieceSize.height;
  if (/[\r\n]/.test(text)) return notebookQuoteSize.long;
  const length = Array.from(text).length;
  if (length <= notebookQuoteSize.shortLimit) return notebookQuoteSize.short;
  if (length <= notebookQuoteSize.mediumLimit) return notebookQuoteSize.medium;
  return notebookQuoteSize.long;
}

export function compareNotebookEdits(left?: NotebookPlacement, right?: NotebookPlacement) {
  const time = (left?.editedAt ?? 0) - (right?.editedAt ?? 0);
  const a = left?.editId ?? "";
  const b = right?.editId ?? "";
  return time || (a > b ? 1 : a < b ? -1 : 0);
}

export function nextNotebookPoint(occupied: readonly PlacedNotebookEntry[], capture: NotebookCapture, preferred?: NotebookPoint): NotebookPoint {
  const { inset, column, gap, step } = notebookGrid;
  const { width } = notebookPieceSize;
  const pieceHeight = notebookPieceHeight(capture);
  const obstacles = occupied.map((entry) => ({ ...entry.placement, bottom: entry.placement.y + notebookPieceHeight(entry) + gap }));
  const fits = ({ x, y }: NotebookPoint) => !obstacles.some((point) =>
    Math.abs(point.x - x) < width + gap && y + pieceHeight + gap > point.y && y < point.bottom);
  const suggested = preferred && snapNotebookPoint(preferred);
  if (suggested && fits(suggested)) return suggested;
  const rowStarts = new Set([inset]);
  for (const { bottom } of obstacles) {
    if (bottom > inset) rowStarts.add(inset + Math.ceil((bottom - inset) / step) * step);
  }
  const rows = [...rowStarts].sort((a, b) => a - b);
  for (const y of rows) {
    for (const x of [inset, inset + column]) {
      const point = { x, y };
      if (fits(point)) return point;
    }
  }
  // 最后一行至少与所有已放入的条目拉开了间距。
  return { x: inset, y: rows[rows.length - 1] };
}

export function positionLegacyNotebookEntries(entries: NotebookEntry[]): PlacedNotebookEntry[] {
  if (entries.every(({ placement }) => placement)) return entries as PlacedNotebookEntry[];
  const { inset, column, gap } = notebookGrid;
  const layout = new Map<string, { next: number; rows: number[] }>();
  return [...entries].sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
    .map((entry) => {
      const book = entry.notebookId ?? defaultNotebook.id;
      const state = layout.get(book) ?? { next: 0, rows: [inset, inset] };
      const index = state.next++ % 2;
      const placement = entry.placement ?? { x: inset + index * column, y: state.rows[index] };
      state.rows[index] += notebookPieceHeight(entry) + gap;
      layout.set(book, state);
      return { ...entry, placement };
    });
}

export function notebookSourceKey({ conversationId, target, kind, text }: NotebookCapture) {
  return JSON.stringify([conversationId, target, kind, kind === "quote" ? text : ""]);
}
