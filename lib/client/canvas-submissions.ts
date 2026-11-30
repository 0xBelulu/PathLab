import {
  continuationSubmission, experimentSubmission, questionDraftKey, thoughtSelection,
  type CanvasAction, type CanvasItemSubmission, type QuestionDraft,
} from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";
import type { TurnInput } from "@/lib/probe-events";

export type StagedCanvasItem = { action: CanvasAction; preview: CanvasItemSubmission };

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
    const { answer, questionType } = preview;
    const question = collection?.questions?.find(({ id }) => id === preview.id);
    const selectedOption = question?.type === "single_choice" && typeof answer === "string" && question.options.includes(answer);
    const draft = typeof answer === "string"
      ? selectedOption ? { choices: [answer], custom: "" } : { choices: [], custom: answer }
      : Array.isArray(answer) ? { choices: answer, custom: "" } : answer;
    questionDrafts[questionDraftKey(preview)] = draft;
  }
  const message = type === "submit_canvas" || type === "answer_questions" ? canvasAction.message ?? "" : "";
  return { message, items, questionDrafts };
}

export function previewCanvasAction(collection: ExperienceCollection | undefined, action: CanvasAction): CanvasItemSubmission | undefined {
  const { id, version } = action;
  const matches = (card: { id: string; version: number }) => card.id === id && card.version === version;
  switch (action.type) {
    case "answer": {
      const question = collection?.questions?.find(matches);
      if (question && question.answer === undefined && action.answer != null) {
        return { type: "question", id, version, question: question.question, questionType: question.type, answer: action.answer };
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
