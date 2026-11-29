import { randomUUID } from "node:crypto";
import type { ExperienceBlockRef, ExperienceCanvasEntry, ExperienceCollection, ExperienceGroup } from "@/lib/experiences";
import { ApiError, asRecord } from "../http";

const blockIdPattern = "[a-zA-Z0-9_-]{1,80}";
const blockId = new RegExp(`^${blockIdPattern}$`);
const blockRefPattern = `^(question|path|experiment|thought|continuation):${blockIdPattern}$`;
const blockRef = new RegExp(blockRefPattern);
const maxSectionTitleLength = 40;

export const layoutRefSchema = {
  type: "string", pattern: blockId.source,
  description: "可选。本次调用内给卡片起的简称。layout.place 用卡片类型和该简称引用，如 thought:care。正式 ID 由服务端分配。",
};

export const experienceLayoutSchema = {
  type: "object", required: ["place"], additionalProperties: false,
  description: '卡片的先后会影响理解时，用 place 列出它们的阅读顺序，其他卡片保留相对顺序。比如先问排班，再放一周时间实验，同次给两张卡 ref "shift" 和 "week"，再传 place: ["question:shift", "experiment:week"]。省略 layout 时新卡按写入顺序追加。',
  properties: {
    place: { type: "array", minItems: 1, items: { anyOf: [
      { type: "string", pattern: blockRefPattern,
        description: "用 question:<id>、path:<id>、experiment:<id>、thought:<id> 或 continuation:<id> 引用卡片。id 可以是本次写入的 ref。" },
      { type: "object", required: ["section"], additionalProperties: false, properties: {
        section: { type: "string", maxLength: maxSectionTitleLength,
          description: "为后续卡片另起一段。相似处境和破局走法并存时先排处境段，再排走法段；两类的有标题分段也可放在画布开头。留空字符串只在两张卡之间画分隔。" },
      } },
    ] } },
    after: { anyOf: [{ type: "string", pattern: blockRefPattern }, { type: "null" }],
      description: "插在这张卡之后。省略时放到末尾，null 放到开头。after 指向 place 之外的卡片。" },
  },
};

function isBlockRef(value: unknown): value is ExperienceBlockRef {
  return typeof value === "string" && blockRef.test(value);
}

export function validLayoutRef(value: unknown): value is string {
  return typeof value === "string" && blockId.test(value);
}

function startsRoleSection(groups: ExperienceGroup[], entry: ExperienceCanvasEntry | undefined) {
  return typeof entry === "string" && groups.some(({ id, role }) =>
    (role === "mirror" || role === "solution") && entry === `path:${id}`);
}

// Once a section loses all of its cards, keep the heading of the next nonempty section.
function pruneEmptySections(entries: ExperienceCanvasEntry[], groups: ExperienceGroup[]) {
  const order: ExperienceCanvasEntry[] = [];
  for (const entry of entries) {
    if (typeof entry !== "string") {
      if (typeof order.at(-1) === "object") order.pop();
      if (!order.length && !entry.section) continue;
    }
    order.push(entry);
  }
  if (typeof order[0] === "object" && !startsRoleSection(groups, order[1])) order.shift();
  if (typeof order.at(-1) === "object") order.pop();
  return order;
}

export function syncExperienceOrder(collection: ExperienceCollection, entries: ExperienceCanvasEntry[]) {
  const available = new Set<ExperienceBlockRef>([
    ...collection.groups.map(({ id }) => `path:${id}` as const),
    ...(collection.questions ?? []).map(({ id }) => `question:${id}` as const),
    ...(collection.experiments ?? []).map(({ id }) => `experiment:${id}` as const),
    ...(collection.thoughts ?? []).map(({ id }) => `thought:${id}` as const),
    ...(collection.continuations ?? []).map(({ id }) => `continuation:${id}` as const),
  ]);
  const order = entries.filter((entry) => typeof entry !== "string" || available.delete(entry));
  return [...pruneEmptySections(order, collection.groups), ...available];
}

const layoutHelp = "请用 layout.place 按顺序列出卡片，例如 [\"question:care\", \"path:nearby\"]。";

function legacyLayoutRefs(rows: unknown[]) {
  return rows.flatMap((raw): unknown[] => {
    const row = asRecord(raw);
    if (typeof row?.full === "string") return [row.full];
    if (Array.isArray(row?.columns) && row.columns.every(Array.isArray)) return row.columns.flat();
    throw new ApiError(400, "invalid_layout", layoutHelp);
  });
}

export function placeExperienceBlocks(order: ExperienceCanvasEntry[], value: unknown,
  groups: ExperienceGroup[], aliases: ReadonlyMap<ExperienceBlockRef, ExperienceBlockRef>, warnings: string[]): ExperienceCanvasEntry[] {
  const input = asRecord(value);
  if (!input) throw new ApiError(400, "invalid_layout", layoutHelp);
  const rows = Array.isArray(input.rows) && Object.keys(input).length === 1 ? input.rows : undefined;
  const entries = rows ? legacyLayoutRefs(rows) : input.place;
  if (!Array.isArray(entries) || (!rows && (!entries.length || Object.keys(input).some((key) => key !== "place" && key !== "after")))) {
    throw new ApiError(400, "invalid_layout", layoutHelp);
  }
  const available = new Set(order.filter((entry) => typeof entry === "string"));
  const moved = new Set<ExperienceBlockRef>();
  function resolve(value: unknown) {
    if (!isBlockRef(value)) return;
    const ref = available.has(value) ? value : aliases.get(value);
    return ref && available.has(ref) ? ref : undefined;
  }

  function expandPaths(entries: unknown[]) {
    const explicit = new Set(entries.map(resolve));
    return [...available].filter((ref) => ref.startsWith("path:") && !explicit.has(ref));
  }

  const allPaths = rows && entries.includes("paths") ? expandPaths(entries) : [];
  const sections = new Set<string>();
  const placed: ExperienceCanvasEntry[] = [];
  for (const entry of entries) {
    if (rows && entry === "paths") {
      for (const ref of allPaths) {
        if (moved.has(ref)) continue;
        moved.add(ref);
        placed.push(ref);
      }
      continue;
    }
    if (typeof entry === "string") {
      const ref = resolve(entry);
      if (!ref || moved.has(ref)) warnings.push(`编排跳过 ${entry}，该卡片不存在或已在本次编排中。`);
      else {
        moved.add(ref);
        placed.push(ref);
      }
      continue;
    }
    const fields = asRecord(entry);
    const title = fields?.section;
    if (!fields || typeof title !== "string" || title.length > maxSectionTitleLength || /[\r\n]/.test(title) || Object.keys(fields).length !== 1) {
      throw new ApiError(400, "invalid_layout", "分段需要提供不超过 40 字的单行 section 标题，可以留空。");
    }
    const id = randomUUID();
    sections.add(id);
    placed.push({ id, section: title.trim() });
  }

  if (!placed.length) return order;
  const remaining = order.filter((entry) => typeof entry !== "string" || !moved.has(entry));
  const after = input.after;
  const anchor = resolve(after);
  if (after != null && (!anchor || moved.has(anchor))) {
    throw new ApiError(400, "invalid_layout", "layout.after 需要引用一张存在且未列入 place 的卡片。");
  }
  const index = anchor ? remaining.indexOf(anchor) + 1 : after === null ? 0 : remaining.length;
  const next = [...remaining.slice(0, index), ...placed, ...remaining.slice(index)];
  return pruneEmptySections(next.filter((entry, position) => {
    if (typeof entry === "string" || !sections.has(entry.id) ||
        (typeof next[position + 1] === "string" &&
          (typeof next[position - 1] === "string" || (position === 0 && entry.section && startsRoleSection(groups, next[1]))))) return true;
    warnings.push("编排跳过分段。分段需要在两张卡之间，或带标题放在画布开头的相似处境或破局走法卡前。");
    return false;
  }), groups);
}
