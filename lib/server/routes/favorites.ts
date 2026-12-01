import {
  favoriteBodyLimit, favoritePortraitPattern, favoriteQuoteLimit, favoriteSourceKey, favoriteTargetPattern,
  type FavoriteEntry, type FavoriteSaveResult, type FavoritesReadResult,
} from "@/lib/favorites";
import { serverEnvironment } from "../environment";
import { ApiError, guard, json, readJson, requiredText } from "../http";
import { requireSession } from "../session";

const favoriteIdPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;

function requireId(value: unknown) {
  if (typeof value !== "string" || !favoriteIdPattern.test(value)) throw new ApiError(400, "invalid_input", "收藏编号无效。");
  return value;
}

export function GET(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const parameter = new URL(request.url).searchParams.get("version");
    const known = parameter === null ? null : Number(parameter);
    if (parameter !== null && (!/^\d+$/.test(parameter) || !Number.isSafeInteger(known))) {
      throw new ApiError(400, "invalid_input", "收藏版本无效。");
    }
    const { DB } = serverEnvironment();
    const [versions, items] = await DB.batch([
      DB.prepare("SELECT favorites_version AS version FROM accounts WHERE id = ?").bind(owner),
      DB.prepare(`SELECT f.entry FROM accounts AS a CROSS JOIN favorites AS f ON f.owner = a.id
        WHERE a.id = ? AND (? IS NULL OR ? <> a.favorites_version) AND f.entry IS NOT NULL
        ORDER BY f.created_at DESC, f.id DESC`).bind(owner, known, known),
    ]);
    const version = (versions.results[0] as { version: number } | undefined)?.version ?? 0;
    const result: FavoritesReadResult = version === known ? { version, unchanged: true }
      : { version, entries: (items.results as { entry: string }[]).map(({ entry }) => JSON.parse(entry)) };
    return json(result);
  });
}

export function POST(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const input = await readJson(request, 512 * 1024);
    const { kind, target, createdAt, portrait } = input;
    const conversationId = requiredText(input.conversationId, 64, "探索编号");
    if (typeof target !== "string" || !favoriteTargetPattern.test(target) || !(
      (kind === "exploration" && target === `exploration:${conversationId}`) ||
      (kind === "person" && target.startsWith("person:")) ||
      (kind === "note" && target.startsWith("note:")) ||
      (kind === "quote" && /^(person|note|reply):/.test(target))
    )) throw new ApiError(400, "invalid_input", "此内容无法收藏。");
    if (typeof createdAt !== "number" || !Number.isSafeInteger(createdAt) || createdAt <= 0 || createdAt > 8_640_000_000_000_000) {
      throw new ApiError(400, "invalid_input", "收藏时间无效。");
    }
    if (portrait !== undefined && (kind !== "person" || typeof portrait !== "string" || !favoritePortraitPattern.test(portrait))) {
      throw new ApiError(400, "invalid_input", "收藏头像无效。");
    }
    const entry: FavoriteEntry = {
      id: requireId(input.id), conversationId, target: target as FavoriteEntry["target"], kind, createdAt,
      exploration: requiredText(input.exploration, 100, "探索标题"),
      title: requiredText(input.title, 240, "收藏标题"),
      text: kind !== "quote" && input.text === "" ? "" : requiredText(input.text, favoriteQuoteLimit, "收藏内容"),
      ...((kind === "person" || kind === "note") && { body: requiredText(input.body, favoriteBodyLimit, "收藏正文") }),
      ...(kind === "person" && input.attribution !== undefined && { attribution: requiredText(input.attribution, 500, "经历出处") }),
      ...(typeof portrait === "string" && { portrait }),
    };
    const { DB } = serverEnvironment();
    const key = favoriteSourceKey(entry);
    // 归并后的编号指向当次保存的收藏。取消后保留映射，迟到的请求不会作用于后来重新收藏的记录。
    const [, resolved] = await DB.batch([
      DB.prepare(`INSERT INTO favorites (owner, id, source_key, entry, created_at, canonical_id)
        SELECT c.owner, ?, CASE WHEN saved.id IS NULL THEN ? END, CASE WHEN saved.id IS NULL THEN ? END, ?, saved.id
        FROM conversations AS c LEFT JOIN favorites AS saved ON saved.owner = c.owner AND saved.source_key = ?
        WHERE c.owner = ? AND c.id = ? ON CONFLICT DO NOTHING`)
        .bind(entry.id, key, JSON.stringify(entry), createdAt, key, owner, conversationId),
      DB.prepare(`SELECT saved.id FROM conversations AS c
        LEFT JOIN favorites AS submitted ON submitted.owner = c.owner AND submitted.id = ?
        LEFT JOIN favorites AS saved ON saved.owner = c.owner AND saved.id = COALESCE(submitted.canonical_id, submitted.id)
          AND saved.source_key = ?
        WHERE c.owner = ? AND c.id = ?`).bind(entry.id, key, owner, conversationId),
    ]);
    const row = resolved.results[0] as { id: string | null } | undefined;
    if (!row) throw new ApiError(404, "favorite_source_missing", "原探索已不存在，这条收藏未同步。");
    const result: FavoriteSaveResult = { ok: true, id: row.id };
    return json(result);
  });
}

export function DELETE(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { id } = await readJson(request);
    // 保留删除标记，避免离线设备迟到的保存把同一条收藏重新写回来。
    const submittedId = requireId(id);
    await serverEnvironment().DB.prepare(`INSERT INTO favorites (owner, id, created_at)
      VALUES (?, COALESCE((SELECT canonical_id FROM favorites WHERE owner = ? AND id = ?), ?), ?)
      ON CONFLICT (owner, id) DO UPDATE SET source_key = NULL, entry = NULL WHERE favorites.entry IS NOT NULL`)
      .bind(owner, owner, submittedId, submittedId, Date.now()).run();
    return json({ ok: true });
  });
}
