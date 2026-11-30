import type { CanvasShare, CanvasSharePreview, CanvasSnapshot, PublishedCanvas, SharedCanvasContent } from "@/lib/canvas-shares";
import { newExplorationTitle } from "@/lib/experiences";
import { bodyChunks, readConversationHistory, readConversationState, type Part } from "./agent/conversation-codec";
import type { Database } from "./environment";
import { ApiError } from "./http";
import { shareProcess } from "./share-process";

type ShareRow = { token: string; title: string; created_at: number };
const shareFields = "token, title, created_at";

function shareSummary({ token, title, created_at }: ShareRow): CanvasShare {
  return { token, title, createdAt: created_at };
}

function joinParts(results: unknown[]) {
  return (results as Pick<Part, "body">[]).map(({ body }) => body).join("");
}

export async function previewCanvasShare(db: Database, owner: string, id: string): Promise<CanvasSharePreview> {
  const [metadata, state] = await db.batch([
    db.prepare("SELECT title, revision, lease_until FROM conversations WHERE owner = ? AND id = ?").bind(owner, id),
    db.prepare(`SELECT section, ordinal, body FROM conversation_parts
      WHERE conversation_id = (SELECT id FROM conversations WHERE owner = ? AND id = ?)
        AND (section IN ('state', 'message') OR section GLOB 'event-*')
      ORDER BY section, ordinal, chunk`).bind(owner, id),
  ]);
  const row = metadata.results[0] as { title: string; revision: number; lease_until: number | null } | undefined;
  if (!row) throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
  const parts = new Map<string, string>();
  for (const { section, ordinal, body } of state.results as Part[]) {
    const key = `${section}:${ordinal}`;
    parts.set(key, (parts.get(key) ?? "") + body);
  }
  if (!parts.has("message:0")) throw new ApiError(409, "canvas_unsaved", "画布正在保存，请稍后重试。");
  const saved = readConversationState(parts.get("state:0"));
  const { query, revision, groups, items, questions, experiments, thoughts, notes, continuations, order } = saved.experiences;
  const experiences: SharedCanvasContent = {
    query, revision, groups, items, questions, experiments, thoughts, notes, order,
    continuations: continuations?.map(({ id, version, invitation, directions, request, response }) => ({
      id, version, invitation,
      directions: directions?.map(({ id, label, hint }) => ({ id, label, hint })),
      response: request !== undefined && response === request ? invitation : response,
    })),
  };
  const turns = shareProcess(readConversationHistory(parts), row.lease_until === 0);
  return { revision: row.revision, snapshot: { title: row.title || newExplorationTitle, experiences, turns } };
}

export async function createCanvasShare(db: Database, owner: string, id: string, revision: number) {
  const changed = new ApiError(409, "canvas_changed", "画布已有更新，请重新预览后生成链接。");
  const preview = await previewCanvasShare(db, owner, id);
  if (preview.revision !== revision) throw changed;
  const token = crypto.randomUUID();
  const { title, ...content } = preview.snapshot;
  const parts = bodyChunks(JSON.stringify(content));
  const results = await db.batch([
    db.prepare(`INSERT INTO exploration_shares (token, conversation_id, revision, title, created_at)
      SELECT ?, id, revision, ?, ? FROM conversations WHERE id = ? AND owner = ? AND revision = ?
      ON CONFLICT (conversation_id, revision) DO NOTHING`)
      .bind(token, title, Date.now(), id, owner, revision),
    ...Array.from(parts, ({ offset, text }) => db.prepare(`INSERT INTO exploration_share_parts (token, chunk, body)
      SELECT token, ?, ? FROM exploration_shares WHERE token = ?`).bind(offset, text, token)),
    db.prepare(`SELECT ${shareFields} FROM exploration_shares
      WHERE conversation_id = (SELECT id FROM conversations WHERE id = ? AND owner = ?) AND revision = ?`)
      .bind(id, owner, revision),
  ]);
  const row = results.at(-1)?.results[0] as ShareRow | undefined;
  if (!row) throw changed;
  return shareSummary(row);
}

export async function listCanvasShares(db: Database, owner: string) {
  const { results } = await db.prepare(`WITH owned AS (SELECT id FROM conversations WHERE owner = ?)
    SELECT ${shareFields} FROM exploration_shares WHERE conversation_id IN owned
    UNION ALL
    SELECT ${shareFields} FROM canvas_shares WHERE conversation_id IN owned
    ORDER BY created_at DESC, token`).bind(owner).all<ShareRow>();
  return results.map(shareSummary);
}

export async function revokeCanvasShare(db: Database, owner: string, token: string) {
  await db.batch(["exploration_shares", "canvas_shares"].map((table) => db.prepare(
    `DELETE FROM ${table} WHERE token = ? AND conversation_id IN (SELECT id FROM conversations WHERE owner = ?)`
  ).bind(token, owner)));
}

export async function readCanvasShare(db: Database, token: string): Promise<PublishedCanvas> {
  const [metadata, parts] = await db.batch([
    db.prepare(`SELECT ${shareFields}, 1 AS full_snapshot FROM exploration_shares WHERE token = ?
      UNION ALL SELECT ${shareFields}, 0 AS full_snapshot FROM canvas_shares WHERE token = ?`).bind(token, token),
    db.prepare(`SELECT body, chunk FROM exploration_share_parts WHERE token = ?
      UNION ALL SELECT body, chunk FROM canvas_share_parts WHERE token = ?
        AND NOT EXISTS (SELECT 1 FROM exploration_shares WHERE token = ?) ORDER BY chunk`).bind(token, token, token),
  ]);
  const row = metadata.results[0] as (ShareRow & { full_snapshot: number }) | undefined;
  if (!row) throw missingCanvasShare();
  const body = JSON.parse(joinParts(parts.results)) as unknown;
  const content = row.full_snapshot ? body as Omit<CanvasSnapshot, "title"> : { experiences: body as SharedCanvasContent };
  return { snapshot: { title: row.title, ...content }, createdAt: row.created_at };
}

export function missingCanvasShare() {
  return new ApiError(404, "share_missing", "这个分享链接无效或已撤销。");
}
