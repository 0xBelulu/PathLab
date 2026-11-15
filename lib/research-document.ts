import type { SearchScope } from "./search-types";

export const blockKinds = ["insight", "evidence", "hypothesis", "open_question", "next_step"] as const;
export type BlockKind = (typeof blockKinds)[number];

export type ResearchSource = {
  title: string;
  author: string;
  url: string;
  scope: SearchScope;
};

export type ResearchBlock = {
  id: string;
  kind: BlockKind;
  title: string;
  body: string;
  sources: ResearchSource[];
};

export type ResearchDocument = { idea: string; blocks: ResearchBlock[] };

export const canvasBranches = [
  { id: "goal", label: "目标" },
  { id: "precedents", label: "先例" },
  { id: "directions", label: "方向" },
  { id: "validation", label: "验证" },
] as const;
export type CanvasBranchId = (typeof canvasBranches)[number]["id"];
export const canvasRootId = "root";
export function isCanvasBranch(id: string): id is CanvasBranchId {
  return canvasBranches.some((branch) => branch.id === id);
}

export type CanvasNode = {
  id: string;
  parentId: string;
  title: string;
  body: string;
  sources: ResearchSource[];
  perspective?: "experience" | "opinion" | "research" | "inference";
};
export type CanvasRelation = {
  id: string;
  from: string;
  to: string;
  kind: "inspires" | "challenges" | "validates";
  reason: string;
};
export type ResearchCanvas = { idea: string; revision: number; nodes: CanvasNode[]; relations: CanvasRelation[] };
export function emptyCanvas(idea: string): ResearchCanvas {
  return { idea, revision: 0, nodes: [], relations: [] };
}
export function defaultResearchTitle(idea: string) {
  const characters = Array.from(idea.replace(/\s+/g, " "));
  return characters.length > 42 ? characters.slice(0, 42).join("") + "…" : characters.join("");
}

export type UserQuestion = { id: string; question: string } & (
  | { type: "text" }
  | { type: "single_choice" | "multiple_choice"; options: string[] }
);

export type PendingQuestions = { id: string; nodeId?: string; questions: UserQuestion[] };
export type QuestionAnswer = string | string[] | { choices: string[]; custom: string };
export type QuestionAnswers = Record<string, QuestionAnswer>;
