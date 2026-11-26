import {
  continuationSubmission, experimentSubmission, thoughtSelection, type CanvasAction, type CanvasItemSubmission,
} from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";

export type StagedCanvasItem = { action: CanvasAction; preview: CanvasItemSubmission };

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
      if (continuation && continuation.response === undefined) return continuationSubmission(continuation, action.text);
      break;
    }
  }
}
