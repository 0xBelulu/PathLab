import { emptyQuestionDraft, questionItems, type CanvasAction, type ContinuationDirection, type QuestionDraft, type ThoughtBranch } from "@/lib/canvas-interactions";
import { experiencePage, experiencePairs, type ExperiencePage, type ExperienceView } from "@/lib/client/experience-view";
import { tutorialCompanion, tutorialRiemannId, tutorialTimeId, tutorialTurnCanvas, type TutorialState, type TutorialTrackId, type TutorialTrackScript } from "@/lib/client/tutorial";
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

export type TutorialCheckpoint = "thought" | "context" | "compare" | "questions";

export type TutorialLesson =
  | { step: "intro" }
  | { step: "tutorial-entry" }
  | { step: "examples" }
  | { step: "model"; id: TutorialTrackId }
  | { step: "reasoning" | "first-send"; id: TutorialTrackId; level: string }
  | { step: "explore"; id: TutorialTrackId; splitRead: boolean; canvasRead: boolean; choices: string[];
    resultsRead: boolean; cardIndex: number; notesRead: boolean; experimentRead?: true;
    checkpointsRead?: Partial<Record<TutorialCheckpoint, true>> }
  | { step: "atlas"; id: TutorialTrackId; progress: TutorialAtlasStep };

export const emptyTutorialLesson: TutorialLesson = { step: "intro" };

type LessonAcknowledgement =
  | { type: "begin" | "ack-entry" | "ack-model" | "ack-canvas" | "ack-results" | "ack-notes" | "ack-experiment" }
  | { type: "ack-checkpoint"; checkpoint: TutorialCheckpoint };

type LessonAction =
  | { type: "example" | "launch"; id: TutorialTrackId }
  | { type: "revisit"; id: TutorialTrackId; completed: number; cardCount: number }
  | LessonAcknowledgement
  | { type: "ack-split" | "reset" }
  | { type: "reasoning"; level: string }
  | { type: "branch"; id: string; branches: readonly ThoughtBranch[] }
  | { type: "navigate"; from: ExperienceView; to: ExperienceView; cards: readonly TutorialCardNavigation[] }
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
      return { step: "explore", id: action.id, splitRead: false, canvasRead: false, choices: [],
        resultsRead: false, cardIndex: 0, notesRead: false };
    case "revisit":
      return { step: "explore", id: action.id, splitRead: true, canvasRead: true, choices: [],
        resultsRead: true, cardIndex: action.completed > 1 ? action.cardCount : 0, notesRead: false };
    case "ack-split":
      return state.step === "explore" && !state.splitRead ? { ...state, splitRead: true } : state;
    case "ack-canvas":
      return state.step === "explore" && state.splitRead && !state.canvasRead ? { ...state, canvasRead: true } : state;
    case "ack-results":
      return state.step === "explore" && !state.resultsRead ? { ...state, resultsRead: true } : state;
    case "ack-notes":
      return state.step === "explore" && !state.notesRead ? { ...state, notesRead: true } : state;
    case "ack-experiment":
      return state.step === "explore" && state.notesRead && !state.experimentRead ? { ...state, experimentRead: true } : state;
    case "ack-checkpoint":
      return state.step === "explore" && !state.checkpointsRead?.[action.checkpoint]
        ? { ...state, checkpointsRead: { ...state.checkpointsRead, [action.checkpoint]: true } } : state;
    case "branch":
      if (state.step !== "explore" || !state.canvasRead || action.branches[state.choices.length]?.id !== action.id) return state;
      return { ...state, choices: [...state.choices, action.id] };
    case "navigate": {
      if (state.step !== "explore" || !state.resultsRead) return state;
      const card = action.cards[state.cardIndex];
      if (!card || experiencePage(action.from) !== experiencePage(card.from) || experiencePage(action.to) !== card.to) return state;
      return { ...state, cardIndex: state.cardIndex + 1 };
    }
    case "begin-atlas":
      return state.step === "explore" && state.notesRead && state.cardIndex === action.cardCount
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
type ContinuationAction = Extract<CanvasAction, { type: "continue_exploration" }>;
type AnswerAction = Extract<CanvasAction, { type: "answer" }>;
type QuestionChoice = { itemId: string; option: string; multiple: boolean };
type SubmissionTarget =
  | { kind: "thought"; action: ThoughtAction; branches: ThoughtBranch[] }
  | { kind: "continuation"; action: ContinuationAction; direction: ContinuationDirection }
  | { kind: "question"; action: AnswerAction; choices: QuestionChoice[] };

export type TutorialCardNavigation = {
  action: "group" | "person" | "read-pair" | "back-to-people" | "back-to-groups";
  from: ExperienceView;
  to: ExperiencePage;
  name?: string;
};

function thoughtTarget(canvas: ReturnType<typeof tutorialTurnCanvas>, action: ThoughtAction): SubmissionTarget {
  const thought = canvas.thoughts?.find(({ id, version }) => id === action.id && version === action.version);
  const visible = [...(thought?.branches ?? [])];
  const branches = action.choices.map((id) => {
    const branch = visible.find((entry) => entry.id === id);
    if (!branch) throw new Error("示例的引导选项不可用。");
    if (branch.children) visible.push(...branch.children);
    return branch;
  });
  if (!branches.length || action.note) throw new Error("示例缺少可选的方向。");
  return { kind: "thought", action, branches };
}

function submissionTarget(turn: TutorialTrackScript["turns"][number]): SubmissionTarget {
  const [action] = turn.submission?.actions ?? [];
  if (!action || turn.submission?.actions.length !== 1 || turn.submission.message) throw new Error("示例缺少引导选项。");
  const canvas = tutorialTurnCanvas(turn);
  const matchesCard = ({ id, version }: { id: string; version: number }) => id === action.id && version === action.version;
  if (action.type === "respond_thought") return thoughtTarget(canvas, action);
  if (action.type === "continue_exploration") {
    const card = canvas.continuations?.find(matchesCard);
    const direction = card?.directions?.find(({ id }) => id === action.directionId);
    if (direction && card?.response === undefined && !action.text) return { kind: "continuation", action, direction };
  }
  if (action.type === "answer" && action.answers) {
    const card = canvas.questions?.find(matchesCard);
    const items = card ? questionItems(card) : [];
    const choices = items.flatMap((item) => {
      const value = action.answers?.[item.id];
      if (item.type === "text") return [];
      const options = item.type === "multiple_choice" ? Array.isArray(value) ? value : [] : typeof value === "string" ? [value] : [];
      return options.filter((option) => item.options.includes(option))
        .map((option) => ({ itemId: item.id, option, multiple: item.type === "multiple_choice" }));
    });
    if (items.length && Object.keys(action.answers).length === items.length &&
      items.every(({ id }) => choices.some(({ itemId }) => itemId === id))) return { kind: "question", action, choices };
  }
  throw new Error("示例的引导选项不可用。");
}

export function tutorialLessonTargets(script: TutorialTrackScript) {
  const submissions = script.turns.slice(0, -1).map(submissionTarget);
  const { groups, items, order } = tutorialTurnCanvas(script.turns[1]);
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
  const cards: TutorialCardNavigation[] = [
    { action: "group", from: {}, to: categoryPage, name: group.title },
    { action: "person", from: groupView, to: experiencePage(personView), name: experienceName(person) },
  ];
  const pairedPerson = pairedMirror && pairs.get(pairedMirror.id);
  const returnGroup = pairedPerson ? { groupId: pairedPerson.groupId } : groupView;
  const lastPerson = pairedPerson ? { ...returnGroup, personId: pairedPerson.id } : personView;
  if (pairedPerson) cards.push({ action: "read-pair", from: personView, to: experiencePage(lastPerson), name: experienceName(pairedPerson) });
  cards.push(
    { action: "back-to-people", from: lastPerson, to: experiencePage(returnGroup) },
    { action: "back-to-groups", from: returnGroup, to: "overview" },
  );
  const finalCanvas = tutorialTurnCanvas(script.turns.at(-1)!);
  const note = finalCanvas.notes?.at(-1);
  if (!note) throw new Error("示例缺少整理卡。");
  return { submissions, cards, note, experiment: finalCanvas.experiments?.[0] };
}

export type TutorialSubmissionStep =
  | { kind: "branch"; branch: ThoughtBranch }
  | { kind: "continuation"; label: string; directionId: string }
  | ({ kind: "question-choice" } & QuestionChoice)
  | { kind: "stage"; card: "thought" | "question" }
  | { kind: "send"; nextTurn: number };

export type TutorialCue =
  | { kind: "intro" | "tutorial-entry" | "examples" | "model" | "reasoning-trigger" | "reasoning-slider" | "loading" | "first-send" |
      "workspace-split" | "canvas-intro" | "riemann-sources" | "results-intro" | "collapse-sidebar" | "expand-sidebar" | "conversation" |
      "return" | "experiment-intro" | "map-entry" }
  | { kind: "watch"; turn: number }
  | { kind: "checkpoint"; checkpoint: TutorialCheckpoint; early?: true }
  | { kind: "notes-intro"; title: string; hasExperiment?: boolean }
  | { kind: "atlas"; progress: TutorialAtlasStep; place: string; companion: string; practice: string; failed: boolean; publicEntry?: boolean }
  | TutorialSubmissionStep
  | { kind: "card"; step: TutorialCardNavigation };

export function tutorialAcknowledgement(cue: TutorialCue | undefined, track?: TutorialTrackId): {
  label: string;
  action: LessonAcknowledgement | { type: "play-first" } | { type: "retry-atlas" } | { type: "exit" };
} | undefined {
  switch (cue?.kind) {
    case "intro": return { label: "开始教程", action: { type: "begin" } };
    case "tutorial-entry": return { label: "我知道了", action: { type: "ack-entry" } };
    case "model": return { label: "我知道了", action: { type: "ack-model" } };
    case "workspace-split": return { label: "开始探索", action: { type: "play-first" } };
    case "canvas-intro":
    case "riemann-sources": return { label: "我知道了", action: { type: "ack-canvas" } };
    case "results-intro": return { label: "继续", action: { type: "ack-results" } };
    case "checkpoint": return { label: "继续", action: { type: "ack-checkpoint", checkpoint: cue.checkpoint } };
    case "notes-intro": return { label: track ? "继续" : "我知道了", action: { type: "ack-notes" } };
    case "experiment-intro": return { label: "继续", action: { type: "ack-experiment" } };
    case "atlas":
      if (cue.progress.kind === "complete") return { label: "退出教程", action: { type: "exit" } };
      if (cue.failed) return { label: "重试", action: { type: "retry-atlas" } };
  }
}

export function resolveTutorialGuide({ lesson, activeId, explorations, section, obscured, publicEntry, view, canStage, targets,
  stagedActions, questionDraft, busy, sampleStatus, reasoningOpen, narrow, sidebarOpen, sidebarView, atlasFailed }: TutorialState & {
  lesson: TutorialLesson; section: "start" | "map" | "canvas"; obscured: boolean; publicEntry: boolean; view: ExperienceView;
  canStage: boolean; targets?: ReturnType<typeof tutorialLessonTargets>; stagedActions: readonly CanvasAction[];
  questionDraft: (card: AnswerAction, itemId: string) => QuestionDraft;
  busy: boolean; sampleStatus?: "loading" | "ready" | "failed"; reasoningOpen: boolean;
  narrow: boolean; sidebarOpen: boolean; sidebarView: "conversation" | "agent"; atlasFailed: boolean;
}) {
  const active = activeId ? explorations[activeId] : undefined;
  const phase = active?.phase;
  const turn = active?.chat.turns.length ?? 0;
  const explore = lesson.step === "explore" ? lesson : undefined;
  const guided = explore && explorations[explore.id];
  const choices = explore?.choices ?? [];
  const cardStep = guided?.phase === "awaiting_submission" && guided.chat.turns.length === 2 && explore
    ? targets?.cards[explore.cardIndex] : undefined;
  const target = canStage ? targets?.submissions[turn - 1] : undefined;
  const submissionStep = target && !cardStep ? tutorialSubmissionStep(target, turn, choices, stagedActions,
    (itemId) => target.kind === "question" ? questionDraft(target.action, itemId) : emptyQuestionDraft) : undefined;
  const previousCard = explore && targets?.cards[explore.cardIndex - 1];
  const pair = previousCard?.action === "read-pair" ? previousCard : undefined;
  const candidate = cardStep?.action === "read-pair" ? "context"
    : cardStep?.action === "back-to-people" ? pair ? "compare" : "context"
    : turn === 1 && explore?.id === tutorialRiemannId && explore.canvasRead ? "thought"
    : submissionStep?.kind === "question-choice" ? "questions" : undefined;
  const checkpoint = candidate && !explore?.checkpointsRead?.[candidate] ? candidate : undefined;
  const mirrorView = checkpoint === "compare" ? pair?.from : undefined;
  const page = experiencePage(view);
  const readingMirror = mirrorView !== undefined && experiencePage(mirrorView) === page;
  const nearGuide = Boolean(active && explore && activeId === explore.id && section === "canvas" && !obscured &&
    (cardStep ? readingMirror || experiencePage(cardStep.from) === page : page === "overview"));
  const onHome = section === "start" && !obscured;
  const canChoose = onHome && !busy && (lesson.step === "examples" || sampleStatus === "failed");
  const canAdjust = onHome && sampleStatus !== "failed" && (lesson.step === "reasoning" || lesson.step === "first-send");
  const opening = lesson.step === "intro" || lesson.step === "tutorial-entry";
  const chapter: 0 | 1 | 2 | 3 = opening ? 0 : explore ? 2 : lesson.step === "atlas" ? 3 : 1;

  let cue: TutorialCue | undefined;
  if (lesson.step === "atlas") {
    cue = lesson.progress.kind === "complete" || (section === "map" && !obscured) ? {
      kind: "atlas", progress: lesson.progress, failed: atlasFailed, publicEntry,
      place: explorations[lesson.id]?.summary?.title ?? "",
      companion: explorations[tutorialCompanion(lesson.id)]?.summary?.title ?? "",
      practice: explorations[tutorialTimeId]?.summary?.title ?? "",
    } : { kind: "return" };
  } else if (!explore) {
    if (!onHome) cue = { kind: "return" };
    else if (opening) cue = { kind: lesson.step };
    else if (canChoose) cue = { kind: "examples" };
    else if (lesson.step === "model") cue = { kind: "model" };
    else if (lesson.step === "reasoning") cue = { kind: reasoningOpen ? "reasoning-slider" : "reasoning-trigger" };
    else if (lesson.step === "first-send") cue = { kind: sampleStatus === "ready" && !busy ? "first-send" : "loading" };
  } else if (!nearGuide) cue = { kind: "return" };
  else if (phase === "orient") cue = { kind: "workspace-split" };
  else if (phase === "playing") cue = { kind: "watch", turn };
  else if (submissionStep?.kind === "send") {
    cue = sidebarOpen ? sidebarView === "agent" ? { kind: "conversation" } : submissionStep : { kind: "expand-sidebar" };
  } else if (submissionStep || cardStep || phase === "complete") {
    if (narrow && sidebarOpen) cue = { kind: "collapse-sidebar" };
    else if (turn === 1 && !explore.canvasRead) cue = { kind: explore.id === tutorialRiemannId ? "riemann-sources" : "canvas-intro" };
    else if (checkpoint) cue = { kind: "checkpoint", checkpoint, ...(readingMirror ? { early: true } : {}) };
    else if (cardStep) cue = explore.resultsRead ? { kind: "card", step: cardStep } : { kind: "results-intro" };
    else if (submissionStep) cue = submissionStep;
    else if (phase === "complete" && targets) {
      cue = !explore.notesRead ? { kind: "notes-intro", title: targets.note.title, hasExperiment: Boolean(targets.experiment) }
        : targets.experiment && !explore.experimentRead ? { kind: "experiment-intro" } : { kind: "map-entry" };
    }
  }

  const highlightedPage = cue?.kind === "card" ? cue.step.to
    : cue?.kind === "checkpoint" && cue.checkpoint === "compare" && mirrorView && cardStep
      ? experiencePage(readingMirror ? cardStep.from : mirrorView) : undefined;
  const allowedPage: ExperiencePage | false | undefined = nearGuide ? highlightedPage ?? (phase !== "complete" ? false : undefined) : undefined;
  return { cue, chapter, canChoose, canAdjust, target, choices, cardStep, submissionStep, mirrorView, readingMirror, highlightedPage, allowedPage };
}

function sameChoices(expected: string[], actual: string[]) {
  return expected.length === actual.length && expected.every((choice) => actual.includes(choice));
}

export function matchesTutorialSubmission(expected: CanvasAction, action: CanvasAction | undefined) {
  if (action?.id !== expected.id || action.version !== expected.version) return false;
  if (expected.type === "respond_thought" && action.type === "respond_thought") {
    return !action.note?.trim() && sameChoices(expected.choices, action.choices);
  }
  if (expected.type === "continue_exploration" && action.type === "continue_exploration") {
    return action.directionId === expected.directionId && !action.text?.trim();
  }
  if (expected.type === "answer" && action.type === "answer" && expected.answers && action.answers && action.answer === undefined) {
    const answers = action.answers;
    const entries = Object.entries(expected.answers);
    return Object.keys(answers).length === entries.length && entries.every(([id, value]) => {
      const answer = answers[id];
      return Array.isArray(value) ? Array.isArray(answer) && sameChoices(value, answer) : value === answer;
    });
  }
  return false;
}

export function tutorialSubmissionStep(target: SubmissionTarget, completed: number, thoughtChoices: readonly string[],
  staged: readonly CanvasAction[], questionDraft: (itemId: string) => QuestionDraft): TutorialSubmissionStep {
  if (target.kind === "thought") {
    const branch = target.branches[thoughtChoices.length];
    if (branch) return { kind: "branch", branch };
  }
  if (target.kind === "question") {
    const choice = target.choices.find(({ itemId, option }) => !questionDraft(itemId).choices.includes(option));
    if (choice) return { kind: "question-choice", ...choice };
  }
  if (staged.length === 1 && matchesTutorialSubmission(target.action, staged[0])) return { kind: "send", nextTurn: completed + 1 };
  if (target.kind === "continuation") return { kind: "continuation", label: target.direction.label, directionId: target.direction.id };
  return { kind: "stage", card: target.kind };
}
