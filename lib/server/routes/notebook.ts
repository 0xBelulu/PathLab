import {
  defaultNotebook, notebookGrid, notebookPieceHeight, notebookPieceSize, notebookPortraitPattern, notebookPositionLimit, notebookQuoteLimit, notebookQuoteSize,
  notebookSourceKey, notebookTargetPattern, notebookTitleLimit, snapNotebookPoint, type NotebookCardFace, type NotebookEntry, type NotebookPoint, type NotebookTarget,
} from "@/lib/notebook";
import { serverEnvironment } from "../environment";
import { ApiError, asRecord, guard, json, readJson, requiredText } from "../http";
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

function requirePoint(value: unknown): NotebookPoint {
  const point = asRecord(value);
  const x = point?.x;
  const y = point?.y;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isInteger(x) || !Number.isInteger(y) ||
      Math.abs(x) > notebookPositionLimit || Math.abs(y) > notebookPositionLimit) {
    throw new ApiError(400, "invalid_input", "手记位置无效。");
  }
  return { x, y };
}

function readCardFace(value: unknown): NotebookCardFace | undefined {
  if (value === undefined) return;
  const face = asRecord(value);
  const invalid = () => new ApiError(400, "invalid_input", "手记卡面无效。");
  if (!face) throw invalid();
  const { paper, count, portraits, name, label, details } = face;
  const result: NotebookCardFace = {};
  if (paper !== undefined) {
    if (paper !== 0 && paper !== 1 && paper !== 2) throw invalid();
    result.paper = paper;
  }
  if (count !== undefined) {
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) throw invalid();
    result.count = count;
  }
  if (portraits !== undefined) {
    if (!Array.isArray(portraits) || portraits.length > 3 ||
        portraits.some((url) => typeof url !== "string" || !notebookPortraitPattern.test(url))) throw invalid();
    result.portraits = portraits;
  }
  if (name !== undefined) result.name = requiredText(name, 120, "卡面昵称");
  if (label !== undefined) result.label = requiredText(label, 180, "卡面人物介绍");
  if (details !== undefined) {
    if (!Array.isArray(details) || details.length > 4) throw invalid();
    result.details = details.map((text) => requiredText(text, 180, "卡面内容"));
  }
  return result;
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
        (kind === "card" && target.startsWith("reply:")) || (kind === "quote" && !/^(person|note|reply):/.test(target))) {
      throw new ApiError(400, "invalid_input", "手记来源无效。");
    }
    const createdAt = requireCreatedAt(input.createdAt);
    const notebookId = requireBookId(input.notebookId ?? defaultNotebook.id);
    const point = input.placement === undefined ? undefined : snapNotebookPoint(requirePoint(input.placement));
    const face = kind === "card" ? readCardFace(input.face) : undefined;
    const entry: NotebookEntry = {
      id: requireId(input.id), conversationId: requiredText(input.conversationId, 64, "探索编号"),
      exploration: requiredText(input.exploration, 100, "探索标题"), target: target as NotebookTarget, kind, createdAt,
      title: requiredText(input.title, 240, "手记标题"),
      text: typeof input.text === "string" && !input.text.trim() && kind === "card" ? "" : requiredText(input.text, notebookQuoteLimit, "手记内容"),
      ...(face && { face }),
    };
    const { DB } = serverEnvironment();
    const source = [notebookId, owner, entry.conversationId];
    const { inset, column, gap, step } = notebookGrid;
    const { width, height } = notebookPieceSize;
    const quote = notebookQuoteSize;
    // 在同一条写入里检查占位，两个设备同时收录也能各自得到空位。
    const saved = await DB.prepare(`WITH
      pieces(x, y, kind, text) AS (
        SELECT json_extract(entry, '$.placement.x'), json_extract(entry, '$.placement.y'),
          json_extract(entry, '$.kind'), json_extract(entry, '$.text')
        FROM notebook_entries WHERE notebook_id = ?1 AND owner = ?2 AND entry IS NOT NULL
      ),
      occupied(x, y, bottom) AS MATERIALIZED (
        SELECT x, y, y + CASE
          WHEN kind = 'card' THEN ${height}
          WHEN instr(text, char(10)) OR instr(text, char(13)) THEN ${quote.long}
          WHEN length(text) <= ${quote.shortLimit} THEN ${quote.short}
          WHEN length(text) <= ${quote.mediumLimit} THEN ${quote.medium}
          ELSE ${quote.long}
        END + ${gap} FROM pieces
      ),
      rows(y) AS (
        VALUES (${inset})
        UNION SELECT ${inset} + ((bottom - ${inset} + ${step} - 1) / ${step}) * ${step}
        FROM occupied WHERE bottom > ${inset}
      ),
      columns(x) AS (VALUES (${inset}), (${inset + column})),
      candidates(priority, x, y) AS (
        SELECT 0, ?8, ?9 WHERE ?8 IS NOT NULL
        UNION ALL SELECT 1, x, y FROM rows CROSS JOIN columns
      ),
      landing AS (
        SELECT x, y FROM candidates AS cell
        WHERE NOT EXISTS (
          SELECT 1 FROM occupied AS piece
          WHERE abs(piece.x - cell.x) < ${width + gap} AND cell.y + ?10 + ${gap} > piece.y AND cell.y < piece.bottom
        )
        ORDER BY priority, y, x LIMIT 1
      )
      INSERT INTO notebook_entries (owner, notebook_id, id, source_key, entry, created_at)
      SELECT c.owner, n.id, ?4, ?5, json_set(?6, '$.placement', json_object('x', landing.x, 'y', landing.y)), ?7
      FROM conversations AS c JOIN notebooks AS n ON n.owner = c.owner AND n.id = ?1 AND n.deleted = 0
      CROSS JOIN landing WHERE c.owner = ?2 AND c.id = ?3
      ON CONFLICT DO NOTHING`).bind(...source, entry.id, notebookSourceKey(entry), JSON.stringify(entry), createdAt,
      point?.x ?? null, point?.y ?? null, notebookPieceHeight(entry)).run();
    if (!saved.meta.changes && !await DB.prepare(`SELECT 1
      FROM conversations AS c JOIN notebooks AS n ON n.owner = c.owner AND n.id = ? AND n.deleted = 0
      WHERE c.owner = ? AND c.id = ?`).bind(...source).first()) {
      throw new ApiError(404, "notebook_source_missing", "原探索或目标手记已不可用，这条内容未同步。");
    }
    return json({ ok: true });
  });
}

export function PATCH(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const input = await readJson(request);
    const id = requireId(input.id);
    const notebookId = requireBookId(input.notebookId);
    const point = requirePoint(input.placement);
    const raw = asRecord(input.placement);
    const editedAt = requireCreatedAt(raw?.editedAt);
    const editId = requireId(raw?.editId);
    const { DB } = serverEnvironment();
    const scope = "owner = ? AND notebook_id = ? AND id = ? AND entry IS NOT NULL";
    const result = await DB.prepare(`UPDATE notebook_entries SET entry = json_set(entry, '$.placement', json(?))
      WHERE ${scope}
        AND (COALESCE(json_extract(entry, '$.placement.editedAt'), 0),
          COALESCE(json_extract(entry, '$.placement.editId'), '')) < (?, ?)`)
      .bind(JSON.stringify({ ...point, editedAt, editId }), owner, notebookId, id, editedAt, editId).run();
    if (!result.meta.changes && !await DB.prepare(`SELECT 1 FROM notebook_entries WHERE ${scope}`).bind(owner, notebookId, id).first()) {
      throw new ApiError(404, "notebook_entry_missing", "这条手记已不可用。");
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
