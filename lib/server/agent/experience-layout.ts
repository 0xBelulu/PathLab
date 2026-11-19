import type { ExperienceBlockRef, ExperienceCollection, ExperienceLayout } from "@/lib/experiences";
import { ApiError, asRecord } from "../http";

const blockIdPattern = "[a-zA-Z0-9_-]{1,80}";
const blockId = new RegExp(`^${blockIdPattern}$`);
const block = new RegExp(`^(question|path|experiment):${blockIdPattern}$`);
const experimentBlock = new RegExp(`^experiment:${blockIdPattern}$`);
const maxColumns = 3;

export const layoutRefSchema = {
  type: "string", pattern: blockId.source,
  description: "可选。本次调用内给该块起的简称，供 layout 引用。保存后会换成正式 ID。",
};

export const experienceLayoutSchema = {
  type: "object", required: ["rows"], additionalProperties: false,
  description: "可选。按阅读顺序编排画布，未编排的内容接在后面按默认布局显示。省略沿用已存布局，rows:[] 恢复默认。",
  properties: {
    rows: { type: "array", items: { anyOf: [
      { type: "object", required: ["columns"], additionalProperties: false, properties: {
        columns: { type: "array", minItems: 1, maxItems: maxColumns,
          description: "列从左到右，每列中的内容从上到下。每项用 question:<id>、path:<id>、experiment:<id> 或 paths。paths 代表未单独编排的路径，id 可用本次写入的 ref。短实验可占一个卡位。",
          items: { type: "array", minItems: 1, items: { type: "string", pattern: `^(paths|(question|path|experiment):${blockIdPattern})$` } } },
      } },
      { type: "object", required: ["full"], additionalProperties: false, properties: {
        full: { type: "string", pattern: experimentBlock.source, description: "这个实验单独占整行，例如 experiment:rent。" },
      } },
    ] } },
  },
};

export function parseExperienceLayout(value: unknown): ExperienceLayout {
  const layout = asRecord(value);
  if (!Array.isArray(layout?.rows) || Object.keys(layout).length !== 1) {
    throw new ApiError(400, "invalid_layout", "布局需要提供 rows 数组。");
  }
  const rows = layout.rows.map((raw): ExperienceLayout["rows"][number] => {
    const row = asRecord(raw);
    if (row && Object.keys(row).length === 1) {
      if (typeof row.full === "string" && experimentBlock.test(row.full)) return { full: row.full as `experiment:${string}` };
      if (Array.isArray(row.columns) && row.columns.length >= 1 && row.columns.length <= maxColumns &&
        row.columns.every((column) => Array.isArray(column) && column.length && column.every(
          (ref) => typeof ref === "string" && (ref === "paths" || block.test(ref))))) {
        return { columns: row.columns };
      }
    }
    throw new ApiError(400, "invalid_layout", "每行需要 1–3 列有效的块引用，或用 full 指定一个通栏实验。");
  });
  return { rows };
}

export function normalizeExperienceLayout(layout: ExperienceLayout, collection: ExperienceCollection,
  aliases?: ReadonlyMap<ExperienceBlockRef, ExperienceBlockRef>, warnings?: string[]): ExperienceLayout {
  const available = new Set<ExperienceBlockRef | "paths">([
    "paths",
    ...collection.groups.map(({ id }) => `path:${id}` as const),
    ...(collection.questions ?? []).map(({ id }) => `question:${id}` as const),
    ...(collection.experiments ?? []).map(({ id }) => `experiment:${id}` as const),
  ]);
  const used = new Set<ExperienceBlockRef | "paths">();
  function resolve(ref: ExperienceBlockRef | "paths") {
    const id = ref === "paths" || available.has(ref) ? ref : aliases?.get(ref);
    if (!id || !available.has(id) || used.has(id)) {
      warnings?.push(`布局引用 ${ref} 未保留。请使用画布上存在且尚未编排的块。`);
      return;
    }
    used.add(id);
    return id;
  }
  const rows = layout.rows.flatMap((row): ExperienceLayout["rows"] => {
    if ("full" in row) {
      const ref = resolve(row.full);
      return ref?.startsWith("experiment:") ? [{ full: ref as `experiment:${string}` }] : [];
    }
    const columns = row.columns.map((column) => column.map(resolve).filter((ref) => ref !== undefined))
      .filter((column) => column.length > 0);
    return columns.length ? [{ columns }] : [];
  });
  return { rows };
}

export function validLayoutRef(value: unknown): value is string {
  return typeof value === "string" && blockId.test(value);
}
