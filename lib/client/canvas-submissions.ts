import {
  buildGroupQuestionSubmission, continuationSubmission, draftFromQuestionAnswer, experimentSubmission,
  isQuestionAnswered, isQuestionGroup, isQuestionGroupSubmission, questionDraftKey, questionItems, thoughtSelection,
  type CanvasAction, type CanvasItemSubmission, type QuestionAnswer, type QuestionDraft, type UserQuestion,
} from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";
import type { TurnInput } from "@/lib/probe-events";

export type StagedCanvasItem = { action: CanvasAction; preview: CanvasItemSubmission };

function hasAnswerValue(value: QuestionAnswer | undefined): value is NonNullable<QuestionAnswer> {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return value.choices.length > 0 || value.custom.trim().length > 0;
}

export function restoreTurnInput(collection: ExperienceCollection | undefined, input: TurnInput) {
  const { canvasAction } = input;
  const items: StagedCanvasItem[] = [];
  const questionDrafts: Record<string, QuestionDraft> = {};
  if (!canvasAction) return { message: input.message, items, questionDrafts };
  const { type } = canvasAction;
  const actions: CanvasAction[] = type === "submit_canvas" ? canvasAction.actions
    : type === "answer_questions" ? canvasAction.answers.map((answer) => ({ ...answer, type: "answer" })) : [canvasAction];
  for (const action of actions) {
    const preview = previewCanvasAction(collection, action);
    if (!preview) continue;
    items.push({ action, preview });
    if (preview.type !== "question") continue;
    const card = collection?.questions?.find(({ id }) => id === preview.id);
    const itemsList = card ? questionItems(card) : [];
    if (isQuestionGroupSubmission(preview)) {
      for (const entry of preview.items) {
        if (entry.answer === undefined) continue;
        const item: UserQuestion = itemsList.find(({ id }) => id === entry.id)
          ?? (entry.questionType === "text" ? { id: entry.id, question: entry.question, type: "text" }
            : { id: entry.id, question: entry.question, type: entry.questionType, options: [] });
        questionDrafts[questionDraftKey(preview, entry.id)] = draftFromQuestionAnswer(item, entry.answer);
      }
    } else {
      const item: UserQuestion = itemsList[0]
        ?? (preview.questionType === "text" ? { id: preview.id, question: preview.question, type: "text" }
          : { id: preview.id, question: preview.question, type: preview.questionType, options: [] });
      questionDrafts[questionDraftKey(preview)] = draftFromQuestionAnswer(item, preview.answer);
    }
  }
  const message = type === "submit_canvas" || type === "answer_questions" ? canvasAction.message ?? "" : "";
  return { message, items, questionDrafts };
}

export function previewCanvasAction(collection: ExperienceCollection | undefined, action: CanvasAction): CanvasItemSubmission | undefined {
  const { id, version } = action;
  const matches = (card: { id: string; version: number }) => card.id === id && card.version === version;
  switch (action.type) {
    case "answer": {
      const card = collection?.questions?.find(matches);
      if (!card || isQuestionAnswered(card)) break;
      if (isQuestionGroup(card)) {
        const raw = action.answers;
        if (!raw || typeof raw !== "object") break;
        const answers: Record<string, NonNullable<QuestionAnswer>> = {};
        for (const item of card.items) {
          const value = raw[item.id];
          if (hasAnswerValue(value)) answers[item.id] = value;
        }
        if (Object.keys(answers).length) return buildGroupQuestionSubmission(card, answers);
        break;
      }
      const answer = action.answer ?? action.answers?.[card.id];
      if (hasAnswerValue(answer)) {
        return { type: "question", id, version, question: card.question, questionType: card.type, answer };
      }
      break;
    }
    case "respond_thought": {
      const thought = collection?.thoughts?.find(matches);
      if (thought && !thought.response) {
        const { branches } = thoughtSelection(thought.branches, new Set(action.choices));
        return { type: "thought", id, version, title: thought.title, branches, note: action.note };
      }
      break;
    }
    case "share_experiment": {
      const experiment = collection?.experiments?.find(matches);
      if (experiment) return experimentSubmission(experiment, action.values);
      break;
    }
    case "continue_exploration": {
      const continuation = collection?.continuations?.find(matches);
      if (continuation && continuation.response === undefined) {
        return continuationSubmission(continuation, { directionId: action.directionId?.trim(), text: action.text?.trim() })?.canvasSubmission;
      }
      break;
    }
  }
}
