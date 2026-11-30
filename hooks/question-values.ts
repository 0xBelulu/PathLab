"use client";

import { useState } from "react";
import {
  answerFromDraft, applyChoice, applyCustom, emptyQuestionDraft,
  type QuestionAnswer, type QuestionAnswers, type QuestionDraft, type UserQuestion,
} from "@/lib/canvas-interactions";

export function useQuestionValues<Q extends UserQuestion = UserQuestion>({ pending, draft, onDraftChange, draftFor, onDraftForChange }: {
  pending: { id: string; questions: Q[] };
  draft?: QuestionDraft;
  onDraftChange?: (draft: QuestionDraft) => void;
  draftFor?: (question: Q) => QuestionDraft;
  onDraftForChange?: (question: Q, draft: QuestionDraft) => void;
}) {
  const [values, setValues] = useState(() => new Map<string, string | string[]>());
  const [custom, setCustom] = useState(() => new Map<string, string>());
  const questionById = new Map(pending.questions.map((item) => [item.id, item]));
  const singleControlled = draft !== undefined && onDraftChange !== undefined && pending.questions.length === 1;
  const controlledId = singleControlled ? pending.questions[0].id : undefined;

  function controlledDraft(id: string) {
    const question = questionById.get(id);
    if (!question) return;
    if (draftFor && onDraftForChange) return draftFor(question);
    if (singleControlled && controlledId === id) return draft;
  }

  function writeControlled(id: string, next: QuestionDraft) {
    const question = questionById.get(id);
    if (!question) return false;
    if (draftFor && onDraftForChange) {
      onDraftForChange(question, next);
      return true;
    }
    if (singleControlled && controlledId === id) {
      onDraftChange!(next);
      return true;
    }
    return false;
  }

  function valueFor(id: string, type: UserQuestion["type"]): string | string[] | undefined {
    const saved = controlledDraft(id);
    if (saved) {
      if (type === "text") return saved.custom;
      return type === "single_choice" ? saved.choices[0] ?? "" : saved.choices;
    }
    return values.get(id);
  }

  function customFor(id: string) {
    const saved = controlledDraft(id);
    if (saved) return saved.custom;
    return custom.get(id) ?? "";
  }

  function setText(id: string, text: string) {
    const saved = controlledDraft(id);
    if (saved && writeControlled(id, { ...saved, custom: text })) return;
    setValues((previous) => new Map(previous).set(id, text));
  }

  function setChoice(id: string, option: string, checked?: boolean) {
    const saved = controlledDraft(id);
    const type = questionById.get(id)?.type ?? "single_choice";
    if (saved && writeControlled(id, applyChoice(saved, type, option, checked))) return;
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
    const saved = controlledDraft(id);
    if (saved && writeControlled(id, applyCustom(saved, type, text))) return;
    if (single && text.trim()) setValues((previous) => new Map(previous).set(id, ""));
    setCustom((previous) => new Map(previous).set(id, text));
  }

  function clearQuestion(id: string) {
    if (writeControlled(id, emptyQuestionDraft)) return;
    setValues((previous) => {
      if (!previous.has(id)) return previous;
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
    setCustom((previous) => {
      if (!previous.has(id)) return previous;
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  }

  function answerFor(id: string, type: UserQuestion["type"]): QuestionAnswer | undefined {
    const saved = controlledDraft(id);
    const question = questionById.get(id);
    if (saved && question) return answerFromDraft(question, saved);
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

  return { valueFor, customFor, setText, setChoice, setCustomText, clearQuestion, answers: Object.fromEntries(answers) as QuestionAnswers };
}
