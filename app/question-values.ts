"use client";

import { useState } from "react";
import {
  applyChoice, applyCustom,
  type QuestionAnswer, type QuestionAnswers, type QuestionDraft, type UserQuestion,
} from "@/lib/canvas-interactions";

export function useQuestionValues({ pending, draft, onDraftChange }: {
  pending: { id: string; questions: UserQuestion[] };
  draft?: QuestionDraft;
  onDraftChange?: (draft: QuestionDraft) => void;
}) {
  const [values, setValues] = useState(() => new Map<string, string | string[]>());
  const [custom, setCustom] = useState(() => new Map<string, string>());
  const controlled = draft !== undefined && onDraftChange !== undefined && pending.questions.length === 1;
  const controlledId = controlled ? pending.questions[0].id : undefined;

  function valueFor(id: string, type: UserQuestion["type"]): string | string[] | undefined {
    if (controlled && controlledId === id) {
      if (type === "text") return draft!.custom;
      return type === "single_choice" ? draft!.choices[0] ?? "" : draft!.choices;
    }
    return values.get(id);
  }

  function customFor(id: string) {
    if (controlled && controlledId === id) return draft!.custom;
    return custom.get(id) ?? "";
  }

  function setText(id: string, text: string) {
    if (controlled && controlledId === id) {
      onDraftChange!({ ...draft!, custom: text });
      return;
    }
    setValues((previous) => new Map(previous).set(id, text));
  }

  function setChoice(id: string, option: string, checked?: boolean) {
    if (controlled && controlledId === id) {
      const type = pending.questions[0].type;
      onDraftChange!(applyChoice(draft!, type, option, checked));
      return;
    }
    if (checked === undefined) {
      setValues((previous) => new Map(previous).set(id, option));
      setCustom((previous) => new Map(previous).set(id, ""));
      return;
    }
    const currentValue = values.get(id);
    const current: QuestionDraft = { choices: Array.isArray(currentValue) ? currentValue : [], custom: "" };
    setValues((previous) => new Map(previous).set(id, applyChoice(current, "multiple_choice", option, checked).choices));
  }

  function setCustomText(id: string, text: string, single: boolean) {
    const type = single ? "single_choice" as const : "multiple_choice" as const;
    if (controlled && controlledId === id) {
      onDraftChange!(applyCustom(draft!, type, text));
      return;
    }
    if (single && text.trim()) setValues((previous) => new Map(previous).set(id, ""));
    setCustom((previous) => new Map(previous).set(id, text));
  }

  function answerFor(id: string, type: UserQuestion["type"]): QuestionAnswer | undefined {
    const value = valueFor(id, type);
    const text = customFor(id).trim();
    if (type !== "text" && text) return { choices: Array.isArray(value) ? value : [], custom: text };
    if (typeof value === "string") return value.trim() || undefined;
    return value?.length ? value : undefined;
  }

  const answers = pending.questions.flatMap(({ id, type }) => {
    const answer = answerFor(id, type);
    return answer === undefined ? [] : [[id, answer] as const];
  });

  return { valueFor, customFor, setText, setChoice, setCustomText, answers: Object.fromEntries(answers) as QuestionAnswers };
}
