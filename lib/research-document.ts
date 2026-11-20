import type { SearchScope } from "./search-types";

export const blockKinds = ["insight", "evidence", "hypothesis", "open_question", "next_step"] as const;
export type BlockKind = (typeof blockKinds)[number];

export type ResearchSource = {
  title: string;
  author: string;
  url: string;
  scope: SearchScope;
  excerpt?: string;
};

export type ResearchBlock = {
  id: string;
  kind: BlockKind;
  title: string;
  body: string;
  sources: ResearchSource[];
};

export type ResearchDocument = { idea: string; blocks: ResearchBlock[] };

export const canvasRootId = "root";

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
  kind: string;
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

export type PendingQuestions = {
  id: string;
  nodeId?: string;
  /** Legacy archived canvas-waiting runs only. Current canvas questions finish as ordinary tool calls and never pause the run. */
  canvasQuestionId?: string;
  questions: UserQuestion[];
};
export type QuestionAnswer = string | string[] | { choices: string[]; custom: string } | null;
export type QuestionAnswers = Record<string, QuestionAnswer>;
