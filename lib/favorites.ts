export const favoriteKinds = ["exploration", "person", "note", "quote"] as const;
export type FavoriteKind = typeof favoriteKinds[number];
export type FavoriteTarget = `${"exploration" | "person" | "note" | "reply"}:${string}`;

export type FavoriteCapture = {
  kind: FavoriteKind;
  conversationId: string;
  exploration: string;
  target: FavoriteTarget;
  title: string;
  text: string;
  body?: string;
  attribution?: string;
  portrait?: string;
};

export type FavoriteEntry = FavoriteCapture & { id: string; createdAt: number };
export type FavoritesSnapshot = { version: number; entries: FavoriteEntry[] };
export type FavoritesReadResult = FavoritesSnapshot | { version: number; unchanged: true };
export type FavoriteSaveResult = { ok: true; id: string | null };
export type FavoriteChange = { id: string; entry?: FavoriteEntry };

export const favoriteQuoteLimit = 2400;
export const favoriteBodyLimit = 80_000;
export const favoriteTargetPattern = /^(?:exploration|person|note|reply):[\w.:-]{1,100}$/;
export const favoritePortraitPattern = /^\/avatars\/line-(?:bob\.png|glasses\.png|waves\.png|neutral\.svg)$/;

export function favoriteSourceKey({ conversationId, target, kind, text }: FavoriteCapture) {
  return JSON.stringify([conversationId, target, kind, kind === "quote" ? text : ""]);
}
