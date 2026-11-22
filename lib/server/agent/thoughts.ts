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
      label: { ...string, minLength: 1, maxLength: limits.label, description: "可与其他方向并选的短语。" },
      question: { ...string, minLength: 1, maxLength: limits.question,
        description: "可选。选中本方向后显示的追问。任何一层都能单独填写，叶子只写追问时省略 children。" },
      ...(child && { children: { type: "array", maxItems: maxSiblings, items: child,
        description: "可选。最多三个子选项，可单独提供。没有子选项时省略或传 []。" } }),
    },
  };
}

export const thoughtEditSchema = {
  type: "object", additionalProperties: false,
  description: "新建 Thought 时填写 title 和 intro。修改未提交的 Thought 时传 id 和要改的字段，branches 传 [] 可清空分支。",
  properties: {
    id: { ...string, description: "仅在修改未提交的卡片时使用正式 ID。新建时省略。" },
    ref: layoutRefSchema,
    title: { ...string, maxLength: limits.title, description: "用一句短话点出这张卡想聊的事。" },
    intro: { ...string, maxLength: limits.intro,
      description: "引子默认写一句短话，只放一个值得想的点。从用户明确说过的处境出发，可以给一个具体的假设、观察或问题。标题负责点题，分支负责列出可以继续聊的方向。引子写到那个值得想的点就停。比如用户说想和朋友合租，但下班后想自己待一会儿。标题是「合租后的晚上」，引子可以写「住在一起以后，回了家能不能各忙各的？」" },
    branches: { type: "array", maxItems: maxSiblings, items: branchSchema(branchSchema(branchSchema())),
      description: '可省略。最多三层，每层同级分支最多三个。叶子示例 {"id":"time","label":"留一点时间","question":"你愿意先从哪一天开始？"}。有几个不同的方向值得聊时再加。用户可以多选、在任一层停下或只写自己的想法。' },
  },
};

function invalidBranches(path: string, message: string): never {
  throw new ApiError(400, "invalid_thought_branches", `${path} ${message}`);
}

function parseBranches(value: unknown, path: string, depth: number, used: Map<string, string>): ThoughtBranch[] {
  if (!Array.isArray(value)) invalidBranches(path, "需要是数组。没有选项时可省略或传 []。");
  if (value.length && depth > maxDepth) {
    invalidBranches(path, "已到第三层，请省略 children。该分支仍可保留 question。");
  }
  if (value.length > maxSiblings) invalidBranches(path, `最多可填 ${maxSiblings} 个同级分支，本次填了 ${value.length} 个。`);
  return value.map((entry, index) => {
    const branchPath = `${path}[${index}]`;
    const branch = asRecord(entry);
    if (!branch) invalidBranches(branchPath, "需要是对象，包含 id 和 label。");
    const extra = Object.keys(branch).find((key) => !["id", "label", "question", "children"].includes(key));
    if (extra !== undefined) {
      invalidBranches(`${branchPath}[${JSON.stringify(extra)}]`, "是未知字段。分支支持 id、label、question 和 children。");
    }
    const { id } = branch;
    if (typeof id !== "string" || !branchId.test(id)) {
      invalidBranches(branchPath + ".id", "需以小写英文字母开头，最多 32 个字符，可使用小写字母、数字、下划线或短横线。");
    }
    const previous = used.get(id);
    if (previous) invalidBranches(branchPath + ".id", `与 ${previous} 的「${id}」重复，请在这张卡内使用唯一 ID。`);
    used.set(id, branchPath + ".id");
    const label = requiredText(branch.label, limits.label, branchPath + ".label");
    const question = branch.question === undefined ? undefined : requiredText(branch.question, limits.question, branchPath + ".question");
    const children = branch.children === undefined ? [] : parseBranches(branch.children, branchPath + ".children", depth + 1, used);
    return { id, label, ...(question && { question }), ...(children.length && { children }) };
  });
}

export function saveCanvasThought(collection: ExperienceCollection, fields: Record<string, unknown>, path: string) {
  const existing = collection.thoughts?.find(({ id }) => id === fields.id);
  if (fields.id !== undefined && !existing) {
    throw new ApiError(404, "thought_missing", "找不到该 Thought。新建时省略 id，可用 ref 参与本次编排。");
  }
  if (existing?.response) throw new ApiError(409, "thought_submitted", "已提交的 Thought 不能更改。");
  const content = {
    title: fields.title === undefined && existing ? existing.title : requiredText(fields.title, limits.title, path + ".title"),
    intro: fields.intro === undefined && existing ? existing.intro : requiredText(fields.intro, limits.intro, path + ".intro"),
    branches: fields.branches === undefined ? existing?.branches ?? [] : parseBranches(fields.branches, path + ".branches", 1, new Map()),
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
