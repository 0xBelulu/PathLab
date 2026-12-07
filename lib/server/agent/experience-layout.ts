import { randomUUID } from "node:crypto";
import type { ExperienceBlockKind, ExperienceBlockRef, ExperienceCanvasEntry, ExperienceCanvasSection, ExperienceCollection, ExperienceGroup } from "@/lib/experiences";
import { ApiError, asRecord } from "../http";

const blockIdPattern = "[a-zA-Z0-9_-]{1,80}";
const blockId = new RegExp(`^${blockIdPattern}$`);
const blockRefPattern = `^(question|path|experiment|thought|note|continuation):${blockIdPattern}$`;
const blockRef = new RegExp(blockRefPattern);
const maxSectionTitleLength = 40;

export const layoutRefSchema = {
  type: "string", pattern: blockId.source,
  description: "可选。本次调用内给卡片起的简称。layout.place 用卡片类型和该简称引用，如 thought:care。正式 ID 由服务端分配。",
};

export const experienceLayoutSchema = {
  type: "object", required: ["place"], additionalProperties: false,
  description: '同批新增 mirror 和 solution 时，随 groups 提交 layout.place。用两个有标题的 section 先排本批 mirror，再排本批 solution。默认追加在画布末尾，已有卡片保持阅读顺序；未回应的继续卡默认留在最下面，通常无需写进 place。如先放整理卡再放实验，可传 place: ["note:plan", "experiment:week"]。',
  properties: {
    place: { type: "array", minItems: 1, items: { anyOf: [
      { type: "string", pattern: blockRefPattern,
        description: "用 question:<id>、path:<id>、thought:<id>、note:<id>、experiment:<id> 或 continuation:<id> 引用卡片。id 可以是本次写入的 ref。" },
      { type: "object", required: ["section"], additionalProperties: false, properties: {
        section: { type: "string", maxLength: maxSectionTitleLength,
          description: "为后续卡片另起一段。两层并存时，用两个贴题的非空标题分别起头，例如「先看看和你处境相似的人」「再看看从这里走出来的人是怎么做的」。有标题的处境或走法段可放在画布开头。留空字符串只在两张卡之间画分隔。" },
      } },
    ] } },
    after: { anyOf: [{ type: "string", pattern: blockRefPattern }, { type: "null" }],
      description: "插在这张卡之后。省略时放到末尾，null 放到开头。after 需要引用 place 之外的卡片。" },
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
    ...(collection.notes ?? []).map(({ id }) => `note:${id}` as const),
    ...(collection.continuations ?? []).map(({ id }) => `continuation:${id}` as const),
  ]);
  const order = entries.filter((entry) => typeof entry !== "string" || available.delete(entry));
  return [...pruneEmptySections(order, collection.groups), ...available];
}

export function ensureExperienceRoleSections(order: ExperienceCanvasEntry[], groups: ExperienceGroup[]) {
  const roles = new Map<ExperienceBlockRef, "mirror" | "solution">();
  for (const { id, role } of groups) {
    if (role === "mirror" || role === "solution") roles.set(`path:${id}`, role);
  }
  const paths = {
    mirror: [] as { ref: ExperienceBlockRef; index: number }[],
    solution: [] as { ref: ExperienceBlockRef; index: number }[],
  };
  for (const [index, ref] of order.entries()) {
    if (typeof ref !== "string") continue;
    const role = roles.get(ref);
    if (role) paths[role].push({ ref, index });
  }
  const { mirror, solution } = paths;
  if (!mirror.length || !solution.length) return order;

  const firstMirror = mirror[0].index, lastMirror = mirror[mirror.length - 1].index;
  const firstSolution = solution[0].index, lastSolution = solution[solution.length - 1].index;
  function hasTitledSection(first: number, last: number) {
    const heading = order[first - 1];
    return typeof heading === "object" && heading.section &&
      order.slice(first, last).every((entry) => typeof entry === "string");
  }
  if (lastMirror < firstSolution && hasTitledSection(firstMirror, lastMirror) && hasTitledSection(firstSolution, lastSolution)) return order;

  // Reuse headings that already introduce a layer, and keep the other entries in their relative order.
  const headings: Partial<Record<"mirror" | "solution", ExperienceCanvasSection>> = {};
  const before: ExperienceCanvasEntry[] = [], after: ExperienceCanvasEntry[] = [];
  const start = Math.min(firstMirror, firstSolution);
  for (const [index, entry] of order.entries()) {
    if (typeof entry === "string") {
      if (roles.has(entry)) continue;
    } else {
      const next = order[index + 1];
      const role = typeof next === "string" ? roles.get(next) : undefined;
      if (role) {
        if (entry.section) headings[role] ??= entry;
        continue;
      }
    }
    (index < start ? before : after).push(entry);
  }
  return [
    ...before,
    headings.mirror ?? { id: randomUUID(), section: "先看看处境相似的人" },
    ...mirror.map(({ ref }) => ref),
    headings.solution ?? { id: randomUUID(), section: "再看看走出来的人是怎么做的" },
    ...solution.map(({ ref }) => ref),
    ...after,
  ];
}

const layoutHelp = "请用 layout.place 按顺序列出卡片，例如 [\"thought:care\", \"path:nearby\"]。";

function resolveLayoutRef(value: unknown, available: ReadonlySet<ExperienceBlockRef>, aliases: ReadonlyMap<ExperienceBlockRef, ExperienceBlockRef>) {
  if (!isBlockRef(value)) return;
  const ref = available.has(value) ? value : aliases.get(value);
  return ref && available.has(ref) ? ref : undefined;
}

export function restoreArchivedLayout(value: unknown, order: ExperienceCanvasEntry[], aliases: ReadonlyMap<ExperienceBlockRef, ExperienceBlockRef>) {
  const input = asRecord(value);
  if (!Array.isArray(input?.rows) || Object.keys(input).length !== 1) return value;
  const entries = input.rows.flatMap((raw): unknown[] => {
    const row = asRecord(raw);
    if (typeof row?.full === "string") return [row.full];
    if (Array.isArray(row?.columns) && row.columns.every(Array.isArray)) return row.columns.flat();
    throw new ApiError(400, "invalid_layout", layoutHelp);
  });
  const firstPaths = entries.indexOf("paths");
  if (firstPaths === -1) return entries.length ? { place: entries } : undefined;
  const available = new Set(order.filter((entry) => typeof entry === "string"));
  const explicit = new Set(entries.map((entry) => resolveLayoutRef(entry, available, aliases)));
  const omittedPaths = [...available].filter((ref) => ref.startsWith("path:") && !explicit.has(ref));
  const place = entries.flatMap((entry, index) => entry === "paths" ? (index === firstPaths ? omittedPaths : []) : [entry]);
  return place.length ? { place } : undefined;
}

export function placeExperienceBlocks(order: ExperienceCanvasEntry[], value: unknown,
  groups: ExperienceGroup[], aliases: ReadonlyMap<ExperienceBlockRef, ExperienceBlockRef>, warnings: string[],
  unaliasedNewBlocks?: ReadonlyMap<ExperienceBlockKind, readonly string[]>) {
  const input = asRecord(value);
  if (!Array.isArray(input?.place) || !input.place.length || Object.keys(input).some((key) => key !== "place" && key !== "after")) {
    throw new ApiError(400, "invalid_layout", layoutHelp);
  }
  const available = new Set(order.filter((entry) => typeof entry === "string"));
  const moved = new Set<ExperienceBlockRef>();
  const sections = new Set<string>();
  const placed: ExperienceCanvasEntry[] = [];
  for (const entry of input.place) {
    if (typeof entry === "string") {
      const ref = resolveLayoutRef(entry, available, aliases);
      if (ref && !moved.has(ref)) {
        moved.add(ref);
        placed.push(ref);
      } else if (ref) {
        warnings.push(`编排跳过 ${entry}，该卡片已在本次编排中放置。`);
      } else {
        const colon = entry.indexOf(":");
        const kind = colon > 0 && isBlockRef(entry) ? entry.slice(0, colon) as ExperienceBlockKind : undefined;
        const unaliased = kind ? unaliasedNewBlocks?.get(kind) : undefined;
        warnings.push(unaliased?.length
          ? `编排跳过 ${entry}，未找到该卡片；本次新建的同类卡片未填写 ref（正式 ID：${unaliased.join("、")}），可补写 ref 或改用正式 ID 编排。`
          : `编排跳过 ${entry}，当前画布和本次新增卡片中均不存在该卡片。`);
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

  if (!placed.length) return { order, moved, placed: false, anchor: undefined, hasExplicitAfter: false };
  const hasBothRoles = groups.some(({ role }) => role === "mirror") && groups.some(({ role }) => role === "solution");
  const retitledPaths = new Set(hasBothRoles ? placed.flatMap((entry, index) => {
    const next = placed[index + 1];
    return typeof entry === "object" && entry.section && typeof next === "string" && startsRoleSection(groups, next) ? [next] : [];
  }) : []);
  const remaining = order.filter((entry, index) => {
    if (typeof entry === "string") return !moved.has(entry);
    const next = order[index + 1];
    return typeof next !== "string" || !retitledPaths.has(next);
  });
  const after = input.after;
  const anchor = resolveLayoutRef(after, available, aliases);
  if (after != null && (!anchor || moved.has(anchor))) {
    throw new ApiError(400, "invalid_layout", "layout.after 需要引用一张存在且未列入 place 的卡片。");
  }
  const index = anchor ? remaining.indexOf(anchor) + 1 : after === null ? 0 : remaining.length;
  const next = [...remaining.slice(0, index), ...placed, ...remaining.slice(index)];
  const arranged = pruneEmptySections(next.filter((entry, position) => {
    if (typeof entry === "string" || !sections.has(entry.id)) return true;
    const leadingRoleSection = position === 0 && (entry.section || hasBothRoles) && startsRoleSection(groups, next[1]);
    if (typeof next[position + 1] === "string" && (typeof next[position - 1] === "string" || leadingRoleSection)) return true;
    warnings.push("编排跳过分段。分段需要在两张卡之间，或带标题放在画布开头的相似处境或破局走法卡前。");
    return false;
  }), groups);
  return { order: arranged, moved, placed: true, anchor, hasExplicitAfter: after !== undefined };
}

/** Keeps unanswered continuations at the bottom unless explicitly positioned in this edit. */
export function sinkPendingContinuations(
  order: ExperienceCanvasEntry[],
  collection: ExperienceCollection,
  groups: ExperienceGroup[],
  options: {
    previousRefs: ReadonlySet<ExperienceBlockRef>;
    moved: ReadonlySet<ExperienceBlockRef>;
    anchor?: ExperienceBlockRef;
    layoutApplied: boolean;
    hasExplicitAfter: boolean;
    hasNewCards: boolean;
  },
) {
  const pending = (collection.continuations ?? [])
    .filter(({ response }) => response === undefined)
    .map(({ id }) => `continuation:${id}` as const)
    .filter((ref) => !options.moved.has(ref) && ref !== options.anchor &&
      (!options.previousRefs.has(ref) || options.hasNewCards || (options.layoutApplied && !options.hasExplicitAfter)));
  if (!pending.length) return order;
  const toSink = new Set<ExperienceBlockRef>(pending);
  const sunk: ExperienceBlockRef[] = [];
  const kept: ExperienceCanvasEntry[] = [];
  for (const entry of order) {
    if (typeof entry === "string" && toSink.has(entry)) sunk.push(entry);
    else kept.push(entry);
  }
  if (!sunk.length) return order;
  const next = [...pruneEmptySections(kept, groups), ...sunk];
  return next.length === order.length && next.every((entry, index) => entry === order[index]) ? order : next;
}
