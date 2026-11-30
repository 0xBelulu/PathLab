import type { CanvasAction, ThoughtBranch } from "@/lib/canvas-interactions";
import { experiencePage, experiencePairs, type ExperiencePage, type ExperienceView } from "@/lib/client/experience-view";
import type { TutorialTrackId, TutorialTrackScript } from "@/lib/client/tutorial";
import { applyTutorialAtlasChange, type TutorialAtlasStep } from "@/lib/client/tutorial-atlas";
import type { AtlasChange } from "@/lib/atlas";
import { experienceName } from "@/lib/experiences";
import type { ModelOptions } from "@/lib/model-options";

export const tutorialReasoningTarget = "high";

export const tutorialModel: ModelOptions = {
  id: "deepseek",
  name: "DeepSeek",
  defaultReasoningLevel: "off",
  reasoningLevels: [
    { id: "off", label: "无" }, { id: "low", label: "低" }, { id: "high", label: "高" }, { id: "max", label: "最高" },
  ],
};

export type TutorialLesson =
  | { step: "intro" }
  | { step: "tutorial-entry" }
  | { step: "examples" }
  | { step: "model"; id: TutorialTrackId }
  | { step: "reasoning" | "first-send"; id: TutorialTrackId; level: string }
  | { step: "explore"; id: TutorialTrackId; splitRead: boolean; canvasRead: boolean; choices: string[]; resultsRead: boolean; cardIndex: number }
  | { step: "atlas"; id: TutorialTrackId; progress: TutorialAtlasStep };

export const emptyTutorialLesson: TutorialLesson = { step: "intro" };

type LessonAction =
  | { type: "example" | "launch" | "revisit"; id: TutorialTrackId }
  | { type: "begin" | "ack-entry" | "ack-model" | "ack-split" | "ack-canvas" | "ack-results" | "reset" }
  | { type: "reasoning"; level: string }
  | { type: "branch"; id: string; branches: readonly ThoughtBranch[] }
  | { type: "ack-story"; cards: readonly TutorialCardStep[] }
  | { type: "navigate"; from: ExperienceView; to: ExperienceView; cards: readonly TutorialCardStep[] }
  | { type: "begin-atlas"; cardCount: number }
  | { type: "atlas-ready" }
  | { type: "atlas-change"; change: AtlasChange };

export function reduceTutorialLesson(state: TutorialLesson, action: LessonAction): TutorialLesson {
  switch (action.type) {
    case "begin":
      return state.step === "intro" ? { step: "tutorial-entry" } : state;
    case "ack-entry":
      return state.step === "tutorial-entry" ? { step: "examples" } : state;
    case "example":
      if (state.step === "intro" || state.step === "tutorial-entry" || state.step === "explore" || state.step === "atlas") return state;
      return { step: "model", id: action.id };
    case "ack-model":
      return state.step === "model" ? { step: "reasoning", id: state.id, level: "off" } : state;
    case "reasoning":
      if ((state.step !== "reasoning" && state.step !== "first-send") ||
        !tutorialModel.reasoningLevels.some(({ id }) => id === action.level)) return state;
      return { ...state, step: action.level === tutorialReasoningTarget ? "first-send" : "reasoning", level: action.level };
    case "launch":
      if (state.step !== "first-send" || action.id !== state.id) return state;
      return { step: "explore", id: action.id, splitRead: false, canvasRead: false, choices: [], resultsRead: false, cardIndex: 0 };
    case "revisit":
      return { step: "explore", id: action.id, splitRead: true, canvasRead: true, choices: [], resultsRead: true, cardIndex: 0 };
    case "ack-split":
      return state.step === "explore" && !state.splitRead ? { ...state, splitRead: true } : state;
    case "ack-canvas":
      return state.step === "explore" && state.splitRead && !state.canvasRead ? { ...state, canvasRead: true } : state;
    case "ack-results":
      return state.step === "explore" && !state.resultsRead ? { ...state, resultsRead: true } : state;
    case "branch":
      if (state.step !== "explore" || !state.canvasRead || action.branches[state.choices.length]?.id !== action.id) return state;
      return { ...state, choices: [...state.choices, action.id] };
    case "ack-story":
      return state.step === "explore" && state.resultsRead && action.cards[state.cardIndex]?.action === "read-story"
        ? { ...state, cardIndex: state.cardIndex + 1 } : state;
    case "navigate": {
      if (state.step !== "explore" || !state.resultsRead) return state;
      const card = action.cards[state.cardIndex];
      if (!card || card.action === "read-story" ||
        experiencePage(action.from) !== experiencePage(card.from) || experiencePage(action.to) !== card.to) return state;
      return { ...state, cardIndex: state.cardIndex + 1 };
    }
    case "begin-atlas":
      return state.step === "explore" && state.cardIndex === action.cardCount
        ? { step: "atlas", id: state.id, progress: { kind: "setup" } } : state;
    case "atlas-ready":
      return state.step === "atlas" && state.progress.kind === "setup" ? { ...state, progress: { kind: "move" } } : state;
    case "atlas-change": {
      if (state.step !== "atlas" || state.progress.kind === "setup" || state.progress.kind === "complete") return state;
      const progress = applyTutorialAtlasChange(state.progress, state.id, action.change);
      return progress && progress !== state.progress ? { ...state, progress } : state;
    }
    case "reset":
      return { step: "examples" };
  }
}

type ThoughtAction = Extract<CanvasAction, { type: "respond_thought" }>;

export type TutorialCardNavigation = {
  action: "group" | "person" | "read-pair" | "back-to-people" | "back-to-groups";
  from: ExperienceView;
  to: ExperiencePage;
  name?: string;
};

type TutorialCardStep = TutorialCardNavigation | { action: "read-story"; from: ExperienceView; name: string };

export function tutorialLessonTargets(script: TutorialTrackScript) {
  const [action] = script.recommendedSubmission.actions;
  if (script.recommendedSubmission.actions.length !== 1 || action?.type !== "respond_thought") {
    throw new Error("示例缺少引导选项。");
  }
  const thought = script.turn0Experiences.thoughts?.find(({ id, version }) => id === action.id && version === action.version);
  const visible = [...(thought?.branches ?? [])];
  const branches = action.choices.map((id) => {
    const branch = visible.find((entry) => entry.id === id);
    if (!branch) throw new Error("示例的引导选项不可用。");
    if (branch.children) visible.push(...branch.children);
    return branch;
  });
  if (!branches.length || action.note) throw new Error("示例缺少可选的方向。");

  const { groups, items, order } = script.turn1Experiences;
  const twoLayers = groups.some(({ role }) => role === "mirror") && groups.some(({ role }) => role === "solution");
  const orderedIds = (order ?? []).flatMap((ref) => typeof ref === "string" && ref.startsWith("path:") ? [ref.slice(5)] : []);
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const peopleByGroup = new Map<string, (typeof items)[number]>();
  for (const item of items) {
    if (!peopleByGroup.has(item.groupId)) peopleByGroup.set(item.groupId, item);
  }
  const groupIds = [...new Set([...orderedIds, ...groupById.keys()])].filter((id) => groupById.has(id) && peopleByGroup.has(id));
  const pairs = experiencePairs(groups, items);
  const pairedMirror = groupIds.flatMap((id) => groupById.get(id)?.role === "mirror"
    ? items.filter((item) => item.groupId === id && pairs.has(item.id)) : [])[0];
  const groupId = pairedMirror?.groupId ?? groupIds[0];
  const group = groupById.get(groupId);
  const person = pairedMirror ?? peopleByGroup.get(groupId);
  if (!group || !person) throw new Error("示例缺少可阅读的人物卡片。");
  const groupView = { groupId: group.id };
  const personView = { ...groupView, personId: person.id };
  const categoryPage = experiencePage(groupView);
  const cards: TutorialCardStep[] = [
    { action: "group", from: {}, to: categoryPage, name: group.title },
    { action: "person", from: groupView, to: experiencePage(personView), name: experienceName(person) },
  ];
  const pairedPerson = pairedMirror && pairs.get(pairedMirror.id);
  const returnGroup = pairedPerson ? { groupId: pairedPerson.groupId } : groupView;
  const lastPerson = pairedPerson ? { ...returnGroup, personId: pairedPerson.id } : personView;
  if (pairedPerson) {
    cards.push(
      { action: "read-story", from: personView, name: experienceName(person) },
      { action: "read-pair", from: personView, to: experiencePage(lastPerson), name: experienceName(pairedPerson) },
    );
  }
  cards.push(
    { action: "back-to-people", from: lastPerson, to: experiencePage(returnGroup) },
    { action: "back-to-groups", from: returnGroup, to: "overview" },
  );
  return { thought: action, branches, cards, twoLayers };
}

export type TutorialLessonTargets = ReturnType<typeof tutorialLessonTargets>;
export type TutorialThoughtStep =
  | { kind: "branch"; branch: ThoughtBranch }
  | { kind: "stage" | "send-second" };

export function matchesTutorialThought(expected: ThoughtAction, action: CanvasAction | undefined) {
  return action?.type === "respond_thought" && action.id === expected.id && action.version === expected.version &&
    !action.note?.trim() && action.choices.length === expected.choices.length &&
    expected.choices.every((choice) => action.choices.includes(choice));
}

export function tutorialThoughtStep(targets: TutorialLessonTargets, choices: readonly string[], staged: readonly CanvasAction[]): TutorialThoughtStep {
  const branch = targets.branches[choices.length];
  if (branch) return { kind: "branch", branch };
  return { kind: staged.length === 1 && matchesTutorialThought(targets.thought, staged[0]) ? "send-second" : "stage" };
}
