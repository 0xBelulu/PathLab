import {
  defaultNotebook, notebookQuoteLimit, notebookSourceKey, notebookTargetPattern, notebookTitleLimit, type NotebookEntry, type NotebookTarget,
} from "@/lib/notebook";
import { serverEnvironment } from "../environment";
import { ApiError, guard, json, readJson, requiredText } from "../http";
import { requireSession } from "../session";

const notebookUuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;

function requireId(value: unknown) {
  if (typeof value !== "string" || !notebookUuid.test(value)) throw new ApiError(400, "invalid_input", "手记编号无效。");
  return value;
}

function requireBookId(value: unknown) {
  return value === defaultNotebook.id ? value : requireId(value);
}

function requireCreatedAt(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0 || value > 8_640_000_000_000_000) {
    throw new ApiError(400, "invalid_input", "手记时间无效。");
  }
  return value;
}

export function GET(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { DB } = serverEnvironment();
    const [versions, books, notes] = await DB.batch([
      DB.prepare("SELECT notebook_version FROM accounts WHERE id = ?").bind(owner),
      DB.prepare("SELECT id, title, created_at AS createdAt FROM notebooks WHERE owner = ? AND deleted = 0 ORDER BY created_at, id").bind(owner),
      DB.prepare(`SELECT entry, notebook_id FROM notebook_entries WHERE owner = ? AND entry IS NOT NULL
        ORDER BY created_at DESC, id DESC`).bind(owner),
    ]);
    const version = (versions.results[0] as { notebook_version: number } | undefined)?.notebook_version ?? 0;
    return json({ version, books: books.results, entries: (notes.results as { entry: string; notebook_id: string }[])
      .map(({ entry, notebook_id }) => ({ ...JSON.parse(entry), notebookId: notebook_id })) });
  });
}

export function createBook(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const input = await readJson(request);
    const id = requireId(input.id);
    const title = requiredText(input.title, notebookTitleLimit, "手记名称");
    const createdAt = requireCreatedAt(input.createdAt);
    await serverEnvironment().DB.prepare(`INSERT INTO notebooks (owner, id, title, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (owner, id) DO NOTHING`).bind(owner, id, title, createdAt).run();
    return json({ ok: true });
  });
}

export function renameBook(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const input = await readJson(request);
    const id = requireBookId(input.id);
    const title = requiredText(input.title, notebookTitleLimit, "手记名称");
    const result = await serverEnvironment().DB.prepare("UPDATE notebooks SET title = ? WHERE owner = ? AND id = ? AND deleted = 0")
      .bind(title, owner, id).run();
    if (!result.meta.changes) throw new ApiError(404, "notebook_missing", "这本手记已不可用。");
    return json({ ok: true });
  });
}

export function deleteBook(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { id } = await readJson(request);
    // 留下删除标记，离线设备迟到的建本请求也无法恢复这本手记。
    await serverEnvironment().DB.prepare(`INSERT INTO notebooks (owner, id, title, created_at, deleted) VALUES (?, ?, '', 0, 1)
      ON CONFLICT (owner, id) DO UPDATE SET title = '', deleted = 1 WHERE notebooks.deleted = 0`)
      .bind(owner, requireBookId(id)).run();
    return json({ ok: true });
  });
}

export function POST(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const input = await readJson(request, 24_576);
    const { target, kind } = input;
    if (typeof target !== "string" || !notebookTargetPattern.test(target) || (kind !== "card" && kind !== "quote") ||
        (kind === "card" && target.startsWith("reply:")) || (kind === "quote" && !/^(person|reply):/.test(target))) {
      throw new ApiError(400, "invalid_input", "手记来源无效。");
    }
    const createdAt = requireCreatedAt(input.createdAt);
    const notebookId = requireBookId(input.notebookId ?? defaultNotebook.id);
    const entry: NotebookEntry = {
      id: requireId(input.id), conversationId: requiredText(input.conversationId, 64, "探索编号"),
      exploration: requiredText(input.exploration, 100, "探索标题"), target: target as NotebookTarget, kind, createdAt,
      title: requiredText(input.title, 240, "手记标题"),
      text: typeof input.text === "string" && !input.text.trim() && kind === "card" ? "" : requiredText(input.text, notebookQuoteLimit, "手记内容"),
    };
    const { DB } = serverEnvironment();
    const ownedSource = `FROM conversations AS c JOIN notebooks AS n ON n.owner = c.owner AND n.id = ? AND n.deleted = 0
      WHERE c.owner = ? AND c.id = ?`;
    const source = [notebookId, owner, entry.conversationId];
    const saved = await DB.prepare(`INSERT INTO notebook_entries (owner, notebook_id, id, source_key, entry, created_at)
      SELECT c.owner, n.id, ?, ?, ?, ? ${ownedSource}
      ON CONFLICT DO NOTHING`).bind(entry.id, notebookSourceKey(entry), JSON.stringify(entry), createdAt, ...source).run();
    if (!saved.meta.changes && !await DB.prepare(
      `SELECT 1 ${ownedSource}`,
    ).bind(...source).first()) {
      throw new ApiError(404, "notebook_source_missing", "原探索或目标手记已不可用，这条内容未同步。");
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
