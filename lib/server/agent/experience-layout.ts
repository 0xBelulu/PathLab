import { randomUUID } from "node:crypto";
import type { ExperienceBlockRef, ExperienceCanvasEntry, ExperienceCollection } from "@/lib/experiences";
import { ApiError, asRecord } from "../http";

const blockIdPattern = "[a-zA-Z0-9_-]{1,80}";
const blockId = new RegExp(`^${blockIdPattern}$`);
const blockRefPattern = `^(question|path|experiment):${blockIdPattern}$`;
const blockRef = new RegExp(blockRefPattern);
const maxSectionTitleLength = 40;

export const layoutRefSchema = {
  type: "string", pattern: blockId.source,
  description: "可选。本次调用内给卡片起的简称，供 layout 引用。保存后会换成正式 ID。",
};

export const experienceLayoutSchema = {
  type: "object", required: ["place"], additionalProperties: false,
  description: "可选。按阅读顺序放置指定卡片和分段，其他卡片保留相对顺序。省略时新卡按写入顺序追加。",
  properties: {
    place: { type: "array", minItems: 1, items: { anyOf: [
      { type: "string", pattern: blockRefPattern,
        description: "用 question:<id>、path:<id> 或 experiment:<id> 引用卡片。id 可以是本次写入的 ref。" },
      { type: "object", required: ["section"], additionalProperties: false, properties: {
        section: { type: "string", maxLength: maxSectionTitleLength,
          description: "在两张卡之间另起一段。留空字符串只留分隔；有必要时写短标题。" },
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

// Once a section loses all of its cards, keep the heading of the next nonempty section.
function pruneEmptySections(entries: ExperienceCanvasEntry[]) {
  const order: ExperienceCanvasEntry[] = [];
  for (const entry of entries) {
    if (typeof entry !== "string") {
      if (!order.length) continue;
      if (typeof order.at(-1) !== "string") order.pop();
    }
    order.push(entry);
  }
  if (typeof order.at(-1) === "object") order.pop();
  return order;
}

export function syncExperienceOrder(collection: ExperienceCollection, entries: ExperienceCanvasEntry[]) {
  const available = new Set<ExperienceBlockRef>([
    ...collection.groups.map(({ id }) => `path:${id}` as const),
    ...(collection.questions ?? []).map(({ id }) => `question:${id}` as const),
    ...(collection.experiments ?? []).map(({ id }) => `experiment:${id}` as const),
  ]);
  const order = pruneEmptySections(entries.filter((entry) => typeof entry !== "string" || available.delete(entry)));
  return [...order, ...available];
}

export function placeExperienceBlocks(order: ExperienceCanvasEntry[], value: unknown,
  aliases: ReadonlyMap<ExperienceBlockRef, ExperienceBlockRef>): ExperienceCanvasEntry[] {
  const input = asRecord(value);
  if (!Array.isArray(input?.place) || !input.place.length || Object.keys(input).some((key) => key !== "place" && key !== "after")) {
    throw new ApiError(400, "invalid_layout", "请提供包含卡片引用或分段的 place 数组。");
  }
  const available = new Set(order.filter((entry) => typeof entry === "string"));
  const moved = new Set<ExperienceBlockRef>();
  function resolve(value: unknown) {
    if (!isBlockRef(value)) throw new ApiError(400, "invalid_layout", "请使用有效的卡片引用。");
    const ref = available.has(value) ? value : aliases.get(value);
    if (!ref || !available.has(ref) || moved.has(ref)) {
      throw new ApiError(400, "invalid_layout", `卡片引用 ${value} 不存在或已用于本次放置。`);
    }
    return ref;
  }

  const sections = new Set<string>();
  const placed = input.place.map((entry): ExperienceCanvasEntry => {
    if (typeof entry === "string") {
      const ref = resolve(entry);
      moved.add(ref);
      return ref;
    }
    const fields = asRecord(entry);
    const title = fields?.section;
    if (!fields || typeof title !== "string" || title.length > maxSectionTitleLength || /[\r\n]/.test(title) || Object.keys(fields).length !== 1) {
      throw new ApiError(400, "invalid_layout", "分段需要提供不超过 40 字的单行 section 标题，可以留空。");
    }
    const id = randomUUID();
    sections.add(id);
    return { id, section: title.trim() };
  });

  const remaining = order.filter((entry) => typeof entry !== "string" || !moved.has(entry));
  const index = input.after === undefined ? remaining.length : input.after === null ? 0 : remaining.indexOf(resolve(input.after)) + 1;
  const next = [...remaining.slice(0, index), ...placed, ...remaining.slice(index)];
  if (next.some((entry, position) => typeof entry !== "string" && sections.has(entry.id) &&
      (typeof next[position - 1] !== "string" || typeof next[position + 1] !== "string"))) {
    throw new ApiError(400, "invalid_layout", "每个分段需要放在两张卡之间，每段至少有一张卡。");
  }
  return pruneEmptySections(next);
}
