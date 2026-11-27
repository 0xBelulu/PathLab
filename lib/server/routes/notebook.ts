import { notebookQuoteLimit, notebookSourceKey, notebookTargetPattern, type NotebookEntry, type NotebookTarget } from "@/lib/notebook";
import { serverEnvironment } from "../environment";
import { ApiError, guard, json, readJson, requiredText } from "../http";
import { requireSession } from "../session";

const entryId = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;

function requireId(value: unknown) {
  if (typeof value !== "string" || !entryId.test(value)) throw new ApiError(400, "invalid_input", "手记编号无效。");
  return value;
}

export function GET(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { DB } = serverEnvironment();
    const [versions, notes] = await DB.batch([
      DB.prepare("SELECT notebook_version FROM accounts WHERE id = ?").bind(owner),
      DB.prepare(`SELECT entry FROM notebook_entries WHERE owner = ? AND entry IS NOT NULL
        ORDER BY created_at DESC, id DESC`).bind(owner),
    ]);
    const version = (versions.results[0] as { notebook_version: number } | undefined)?.notebook_version ?? 0;
    return json({ version, entries: (notes.results as { entry: string }[]).map(({ entry }) => JSON.parse(entry)) });
  });
}

export function POST(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const input = await readJson(request, 24_576);
    const { target, kind, createdAt } = input;
    if (typeof target !== "string" || !notebookTargetPattern.test(target) || (kind !== "card" && kind !== "quote") ||
        (kind === "card" && target.startsWith("reply:")) || (kind === "quote" && !/^(person|reply):/.test(target)) ||
        typeof createdAt !== "number" || !Number.isSafeInteger(createdAt) || createdAt <= 0 || createdAt > 8_640_000_000_000_000) {
      throw new ApiError(400, "invalid_input", "手记来源无效。");
    }
    const entry: NotebookEntry = {
      id: requireId(input.id), conversationId: requiredText(input.conversationId, 64, "探索编号"),
      exploration: requiredText(input.exploration, 100, "探索标题"), target: target as NotebookTarget, kind, createdAt,
      title: requiredText(input.title, 240, "手记标题"),
      text: typeof input.text === "string" && !input.text.trim() && kind === "card" ? "" : requiredText(input.text, notebookQuoteLimit, "手记内容"),
    };
    const { DB } = serverEnvironment();
    const saved = await DB.prepare(`INSERT INTO notebook_entries (owner, id, source_key, entry, created_at)
      SELECT owner, ?, ?, ?, ? FROM conversations WHERE owner = ? AND id = ?
      ON CONFLICT DO NOTHING`).bind(entry.id, notebookSourceKey(entry), JSON.stringify(entry), createdAt, owner, entry.conversationId).run();
    if (!saved.meta.changes && !await DB.prepare(
      "SELECT 1 FROM conversations WHERE owner = ? AND id = ?",
    ).bind(owner, entry.conversationId).first()) {
      throw new ApiError(404, "notebook_source_missing", "原探索已不可用，这条手记未同步。");
    }
    return json({ ok: true });
  });
}

export function DELETE(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { id } = await readJson(request);
    // 保留撤销记录，防止来自另一标签页的重复保存重新加入同一条手记。
    await serverEnvironment().DB.prepare(`INSERT INTO notebook_entries (owner, id, created_at) VALUES (?, ?, ?)
      ON CONFLICT (owner, id) DO UPDATE SET source_key = NULL, entry = NULL WHERE notebook_entries.entry IS NOT NULL`)
      .bind(owner, requireId(id), Date.now()).run();
    return json({ ok: true });
  });
}
