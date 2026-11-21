import { randomUUID } from "node:crypto";
import {
  thoughtNoteLimit, thoughtSelection, type CanvasSubmission, type CanvasThought, type ThoughtBranch, type ThoughtResponse,
} from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";
import { ApiError, asRecord, requiredText } from "../http";
import { layoutRefSchema } from "./experience-layout";

const maxDepth = 3;
const maxSiblings = 3;
const maxChoices = maxSiblings + maxSiblings ** 2 + maxSiblings ** 3;
const branchId = /^[a-z][a-z0-9_-]{0,31}$/;
const string = { type: "string" };
const limits = { title: 80, intro: 360, label: 64, question: 160 };

function branchSchema(child?: object) {
  return {
    type: "object", required: ["id", "label"], additionalProperties: false,
    properties: {
      id: { ...string, pattern: branchId.source, description: "卡内唯一的简短小写英文 ID。" },
      label: { ...string, maxLength: limits.label, description: "可与其他方向并选的短语。" },
      ...(child && {
        question: { ...string, maxLength: limits.question, description: "选中本方向后展开的追问，与 children 一起填写。" },
        children: { type: "array", minItems: 1, maxItems: maxSiblings, items: child },
      }),
    },
  };
}

export const thoughtEditSchema = {
  type: "object", required: ["title", "intro"], additionalProperties: false,
  description: "写一张能打开话题的 Thought。一个角度用标题和引子就够。修改未提交的 Thought 时给出 id 和完整内容。",
  properties: {
    id: { ...string, description: "仅在修改未提交的卡片时使用正式 ID。新建时省略。" },
    ref: layoutRefSchema,
    title: { ...string, maxLength: limits.title, description: "用一句短话点出这张卡想聊的事。" },
    intro: { ...string, maxLength: limits.intro,
      description: "引子默认写一句短话，只放一个值得想的点。从用户明确说过的处境出发，可以给一个具体的假设、观察或问题。标题负责点题，分支负责列出可以继续聊的方向。引子写到那个值得想的点就停。比如用户说想和朋友合租，但下班后想自己待一会儿。标题是「合租后的晚上」，引子可以写「住在一起以后，回了家能不能各忙各的？」" },
    branches: { type: "array", maxItems: maxSiblings, items: branchSchema(branchSchema(branchSchema())),
      description: "有几个不同的方向值得聊时再加。每个方向用一个可并选的短语表达，措辞给用户留判断空间。追问和子选项应带来新的角度。用户可以多选、在任一层停下或只写自己的想法。" },
  },
};

function invalidBranches(message: string): never {
  throw new ApiError(400, "invalid_thought_branches", message);
}

function parseBranches(value: unknown, depth: number, used: Set<string>): ThoughtBranch[] {
  if (!Array.isArray(value) || value.length > maxSiblings || (depth > 1 && !value.length)) {
    invalidBranches("每层需要一至三个分支。一级分支可以省略。");
  }
  return value.map((entry) => {
    const branch = asRecord(entry);
    if (!branch || Object.keys(branch).some((key) => !["id", "label", "question", "children"].includes(key))) {
      invalidBranches("分支需要是有效的配置对象。");
    }
    const { id } = branch;
    if (typeof id !== "string" || !branchId.test(id) || used.has(id)) {
      invalidBranches("每个分支都需要一个卡内唯一的小写英文 ID。");
    }
    used.add(id);
    const label = requiredText(branch.label, limits.label, "分支名称");
    if (branch.children === undefined && branch.question === undefined) return { id, label };
    if (depth >= maxDepth) invalidBranches("Thought 分支最多展开三层。");
    const question = requiredText(branch.question, limits.question, "分支追问");
    return { id, label, question, children: parseBranches(branch.children, depth + 1, used) };
  });
}

export function saveCanvasThought(collection: ExperienceCollection, fields: Record<string, unknown>) {
  const existing = collection.thoughts?.find(({ id }) => id === fields.id);
  if (fields.id !== undefined && !existing) {
    throw new ApiError(404, "thought_missing", "找不到该 Thought。新建时省略 id，可用 ref 参与本次编排。");
  }
  if (existing?.response) throw new ApiError(409, "thought_submitted", "已提交的 Thought 不能更改。");
  const content = {
    title: requiredText(fields.title, limits.title, "Thought 标题"),
    intro: requiredText(fields.intro, limits.intro, "Thought 引子"),
    branches: fields.branches === undefined ? [] : parseBranches(fields.branches, 1, new Set()),
  };
  const changed = existing && (["title", "intro", "branches"] as const)
    .filter((key) => JSON.stringify(existing[key]) !== JSON.stringify(content[key]));
  if (existing && !changed?.length) return { thought: existing, changed };
  const thought: CanvasThought = { id: existing?.id ?? randomUUID(), version: (existing?.version ?? 0) + 1, ...content };
  if (!existing) (collection.thoughts ??= []).push(thought);
  else collection.thoughts = collection.thoughts?.map((item) => item.id === existing.id ? thought : item);
  return { thought, changed };
}

export function resolveThoughtResponse(collection: ExperienceCollection, action: Record<string, unknown>) {
  const thought = collection.thoughts?.find(({ id }) => id === action.id);
  if (!thought || thought.version !== action.version || thought.response) {
    throw new ApiError(409, "thought_stale", "Thought 已变化或已提交，请重新打开探索记录。");
  }
  const { choices, note } = action;
  if (!Array.isArray(choices) || choices.length > maxChoices || choices.some((id) => typeof id !== "string" || !branchId.test(id)) ||
    (note !== undefined && (typeof note !== "string" || note.trim().length > thoughtNoteLimit))) {
    throw new ApiError(400, "invalid_thought_response", "请提交有效的分支选项和不超过 500 字的想法。");
  }
  const selected = new Set<string>(choices);
  const selection = thoughtSelection(thought.branches, selected);
  if (selection.choices.length !== selected.size) {
    throw new ApiError(400, "invalid_thought_response", "请提交完整的路径，每个子选项都需要包含它的上级分支。");
  }
  const text = typeof note === "string" ? note.trim() : "";
  if (!selection.choices.length && !text) {
    throw new ApiError(400, "invalid_thought_response", "请先选一个方向或写下想法。");
  }
  const thoughtResponse: ThoughtResponse = { choices: selection.choices, ...(text && { note: text }) };
  const message = ["画布 Thought｜" + thought.title,
    ...(selection.paths.length ? ["我想继续聊：", ...selection.paths.map((path) => "· " + path.join(" → "))] : []),
    ...(text ? ["我的想法：" + text] : []),
  ].join("\n");
  const canvasSubmission = {
    type: "thought", id: thought.id, version: thought.version, title: thought.title,
    branches: selection.branches, ...(text && { note: text }),
  } satisfies CanvasSubmission;
  return { thought, thoughtResponse, message, canvasSubmission };
}
