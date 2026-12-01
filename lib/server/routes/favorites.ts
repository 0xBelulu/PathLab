import {
  favoriteBodyLimit, favoritePortraitPattern, favoriteQuoteLimit, favoriteSourceKey, favoriteTargetPattern, type FavoriteEntry,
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
    const { DB } = serverEnvironment();
    const [versions, items] = await DB.batch([
      DB.prepare("SELECT favorites_version AS version FROM accounts WHERE id = ?").bind(owner),
      DB.prepare(`SELECT entry FROM favorites WHERE owner = ? AND entry IS NOT NULL ORDER BY created_at DESC, id DESC`).bind(owner),
    ]);
    const version = (versions.results[0] as { version: number } | undefined)?.version ?? 0;
    return json({ version, entries: (items.results as { entry: string }[]).map(({ entry }) => JSON.parse(entry)) });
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
    const saved = await DB.prepare(`INSERT INTO favorites (owner, id, source_key, entry, created_at)
      SELECT owner, ?, ?, ?, ? FROM conversations WHERE owner = ? AND id = ? ON CONFLICT DO NOTHING`)
      .bind(entry.id, favoriteSourceKey(entry), JSON.stringify(entry), createdAt, owner, conversationId).run();
    if (!saved.meta.changes && !await DB.prepare("SELECT 1 FROM conversations WHERE owner = ? AND id = ?").bind(owner, conversationId).first()) {
      throw new ApiError(404, "favorite_source_missing", "原探索已不存在，这条收藏未同步。");
    }
    return json({ ok: true });
  });
}

export function DELETE(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { id } = await readJson(request);
    // 保留删除标记，避免离线设备迟到的保存把同一条收藏重新写回来。
    await serverEnvironment().DB.prepare(`INSERT INTO favorites (owner, id, created_at) VALUES (?, ?, ?)
      ON CONFLICT (owner, id) DO UPDATE SET source_key = NULL, entry = NULL WHERE favorites.entry IS NOT NULL`)
      .bind(owner, requireId(id), Date.now()).run();
    return json({ ok: true });
  });
}
