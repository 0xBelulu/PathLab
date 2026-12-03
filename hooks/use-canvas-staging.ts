"use client";

import { useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  emptyQuestionDraft, questionDraftKey,
  type CanvasAction, type CanvasQuestion, type QuestionAnswer, type QuestionDraft,
} from "@/lib/canvas-interactions";
import { previewCanvasAction, restoreTurnInput, type StagedCanvasItem } from "@/lib/client/canvas-submissions";
import type { ExperienceCollection } from "@/lib/experiences";
import { messageQuoteCount, type MessageQuote } from "@/lib/message-quotes";
import type { TurnInput } from "@/lib/probe-events";
import type { SidebarView } from "@/hooks/use-replay";

export type PendingComposerSend = {
  conversationId: string;
  operationId: string;
  draft: string;
  items: StagedCanvasItem[];
  quotes: MessageQuote[];
};

/**
 * 画布问答草稿与暂存区：维护每张问题卡的草稿、待发送项目、
 * 以及提交后等待服务端回执的确认状态。
 */
export function useCanvasStaging({
  liveExperiences, readOnly, canStage, busy, sending, hasReplaySession, quoteScope = "",
  setAnswerError, setSidebarView, setSidebarOpen, setCanvasDraft,
}: {
  liveExperiences?: ExperienceCollection;
  readOnly: boolean;
  canStage: boolean;
  busy: boolean;
  sending: MutableRefObject<boolean>;
  hasReplaySession: () => boolean;
  quoteScope?: string;
  setAnswerError: (message: string) => void;
  setSidebarView: (view: SidebarView) => void;
  setSidebarOpen: (open: boolean) => void;
  setCanvasDraft: Dispatch<SetStateAction<string>>;
}) {
  const [questionDrafts, setQuestionDrafts] = useState<Record<string, QuestionDraft>>({});
  const [stagedItems, setStagedItems] = useState<StagedCanvasItem[]>([]);
  const [quoteDraft, setQuoteDraft] = useState<{ scope: string; items: MessageQuote[] }>();
  const quotes = quoteDraft?.scope === quoteScope ? quoteDraft.items : [];
  const pendingComposerSend = useRef<PendingComposerSend | undefined>(undefined);
  const unavailableItems = useMemo(() => new Set(stagedItems.flatMap(({ action }) =>
    previewCanvasAction(liveExperiences, action) ? [] : [action.id])), [liveExperiences, stagedItems]);

  function questionDraftFor(question: Pick<CanvasQuestion, "id" | "version">, itemId?: string) {
    return questionDrafts[questionDraftKey(question, itemId)] ?? emptyQuestionDraft;
  }

  function stagedActionFor(card: Pick<CanvasQuestion, "id" | "version">) {
    if (!readOnly) return stagedItems.find(({ action }) => action.id === card.id && action.version === card.version)?.action;
  }

  function stagedQuestionAnswerFor(question: CanvasQuestion) {
    const staged = stagedActionFor(question);
    return staged?.type === "answer" ? (staged.answer ?? staged.answers?.[question.id] ?? undefined) : undefined;
  }

  function stagedQuestionAnswersFor(question: CanvasQuestion): Record<string, NonNullable<QuestionAnswer>> | undefined {
    const staged = stagedActionFor(question);
    if (staged?.type !== "answer") return undefined;
    if (staged.answers) {
      const entries = Object.entries(staged.answers).filter((entry): entry is [string, NonNullable<QuestionAnswer>] => entry[1] != null);
      return entries.length ? Object.fromEntries(entries) : undefined;
    }
    return staged.answer != null ? { [question.id]: staged.answer } : undefined;
  }

  function stageCanvasAction(action: CanvasAction) {
    if (!canStage || sending.current || hasReplaySession()) return;
    const preview = previewCanvasAction(liveExperiences, action);
    if (!preview) return;
    const staged = { action, preview };
    setStagedItems((previous) => previous.some((item) => item.action.id === action.id)
      ? previous.map((item) => item.action.id === action.id ? staged : item) : [...previous, staged]);
    setAnswerError("");
    setSidebarView("conversation");
    if (!window.matchMedia("(max-width: 850px)").matches) setSidebarOpen(true);
  }

  function removeStagedItem(id: string) {
    if (busy || sending.current || hasReplaySession()) return;
    setStagedItems((previous) => previous.filter(({ action }) => action.id !== id));
    setAnswerError("");
  }

  function stageQuote(quote: MessageQuote) {
    if (!canStage || sending.current || hasReplaySession()) return;
    setSidebarView("conversation");
    setSidebarOpen(true);
    if (quotes.length >= messageQuoteCount) {
      setAnswerError(`每轮最多添加 ${messageQuoteCount} 段引用。`);
      return;
    }
    setQuoteDraft({ scope: quoteScope, items: [...quotes, quote] });
    setAnswerError("");
  }

  function removeQuote(index?: number) {
    if (busy || sending.current || hasReplaySession()) return;
    setQuoteDraft(index === undefined ? undefined : { scope: quoteScope, items: quotes.filter((_, i) => i !== index) });
    setAnswerError("");
  }

  function confirmComposerSend(operationId?: string) {
    const sent = pendingComposerSend.current;
    if (!sent || sent.operationId !== operationId) return;
    pendingComposerSend.current = undefined;
    setStagedItems((previous) => previous.filter((item) => !sent.items.includes(item)));
    if (sent.quotes.length) setQuoteDraft((previous) => previous && {
      ...previous, items: previous.items.filter((quote) => !sent.quotes.includes(quote)),
    });
    setCanvasDraft((current) => current === sent.draft ? "" : current);
    setAnswerError("");
  }

  function cancelPendingSend(operationId: string) {
    if (pendingComposerSend.current?.operationId === operationId) pendingComposerSend.current = undefined;
  }

  function updateQuestionDraft(question: Pick<CanvasQuestion, "id" | "version">, next: QuestionDraft, itemId?: string) {
    setQuestionDrafts((previous) => {
      const key = questionDraftKey(question, itemId);
      const entries = Object.entries(previous).filter(([existing]) => existing !== key);
      entries.push([key, next]);
      // 草稿只增不减会随长会话累积，仅保留最近的草稿。
      return Object.fromEntries(entries.slice(-50));
    });
  }

  function clearStaging() {
    setQuestionDrafts({});
    setStagedItems([]);
    setQuoteDraft(undefined);
    pendingComposerSend.current = undefined;
  }

  function restoreStaging(collection: ExperienceCollection | undefined, input: TurnInput) {
    const { message, items, questionDrafts } = restoreTurnInput(collection, input);
    pendingComposerSend.current = undefined;
    setQuestionDrafts(questionDrafts);
    setStagedItems(items);
    setQuoteDraft(input.quotes?.length ? { scope: quoteScope, items: input.quotes } : undefined);
    setCanvasDraft(message);
    setAnswerError("");
  }

  return {
    stagedItems, unavailableItems, quotes, stageQuote, removeQuote, pendingComposerSend,
    questionDraftFor, stagedActionFor, stagedQuestionAnswerFor, stagedQuestionAnswersFor,
    stageCanvasAction, removeStagedItem, confirmComposerSend, cancelPendingSend,
    updateQuestionDraft, clearStaging, restoreStaging,
  };
}
