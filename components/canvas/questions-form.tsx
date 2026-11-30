"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from "react";
import type { QuestionAnswer, QuestionAnswers, QuestionDraft, UserQuestion } from "@/lib/canvas-interactions";
import { useQuestionValues } from "@/hooks/question-values";
import { StageButton } from "@/components/canvas/stage-button";

export type QuestionGuide = {
  itemId: string;
  option?: string;
  canStage: boolean;
};

export function QuestionStageButton({ answer, stagedAnswer, staged, unchanged, remove, disabled, submitting, className, highlighted }: {
  answer?: QuestionAnswer; stagedAnswer?: NonNullable<QuestionAnswer>;
  staged?: boolean; unchanged?: boolean; remove?: boolean;
  disabled?: boolean; submitting?: boolean; className?: string; highlighted?: boolean;
}) {
  const isStaged = staged ?? stagedAnswer !== undefined;
  const isRemove = remove ?? (isStaged && answer == null);
  const isUnchanged = unchanged ?? (isStaged && !isRemove && JSON.stringify(answer) === JSON.stringify(stagedAnswer));
  const empty = answer === undefined ? staged === undefined : answer == null;
  return <StageButton label="暂存回答" staged={isStaged} unchanged={isUnchanged} remove={isRemove}
    disabled={disabled || (!isStaged && empty)} submitting={submitting} className={className} highlighted={highlighted} />;
}

export function QuestionsForm<Q extends UserQuestion = UserQuestion>({
  pending, submitting, disabled = false, onAnswer, onUnstage,
  draft, onDraftChange, draftFor, onDraftForChange, stagedAnswer, stagedAnswerFor, itemAttributes,
  headerCaption, cardTitle, guide,
}: {
  pending: { id: string; questions: Q[] }; submitting: boolean; disabled?: boolean;
  onAnswer: (answers: QuestionAnswers) => void;
  onUnstage?: () => void;
  draft?: QuestionDraft; onDraftChange?: (draft: QuestionDraft) => void;
  draftFor?: (question: Q) => QuestionDraft;
  onDraftForChange?: (question: Q, draft: QuestionDraft) => void;
  stagedAnswer?: NonNullable<QuestionAnswer>;
  stagedAnswerFor?: (question: Q) => NonNullable<QuestionAnswer> | undefined;
  itemAttributes?: (question: Q) => HTMLAttributes<HTMLDivElement> | undefined;
  headerCaption?: ReactNode;
  cardTitle?: string;
  guide?: QuestionGuide;
}) {
  const namePrefix = useId();
  const { valueFor, customFor, setText, setChoice, setCustomText, clearQuestion, answers } = useQuestionValues({
    pending, draft, onDraftChange, draftFor, onDraftForChange,
  });
  const total = pending.questions.length;
  const multi = total > 1;
  const hasAnswer = Object.keys(answers).length > 0;
  const stagedFor = (item: Q) => stagedAnswerFor ? stagedAnswerFor(item)
    : total === 1 ? stagedAnswer : undefined;
  const hasStaged = pending.questions.some((item) => stagedFor(item) !== undefined);
  const canRemove = hasStaged && !hasAnswer;
  const unchanged = hasStaged && hasAnswer && pending.questions.every((item) => {
    const current = answers[item.id] ?? undefined;
    const saved = stagedFor(item);
    return current === undefined && saved === undefined
      ? true
      : saved !== undefined && JSON.stringify(current) === JSON.stringify(saved);
  });
  const canSubmit = (hasAnswer || canRemove) && !submitting && !disabled && (!guide || guide.canStage);
  const lockNavigation = disabled || submitting || Boolean(guide);

  const [activeIndex, setActiveIndex] = useState(() => guide ? Math.max(0, pending.questions.findIndex(({ id }) => id === guide.itemId)) : 0);
  const safeIndex = Math.min(activeIndex, Math.max(0, total - 1));
  const [slide, setSlide] = useState<{ key: number; direction: "forward" | "backward"; exiting?: { item: Q; index: number } }>({
    key: 0, direction: "forward",
  });
  const [justPicked, setJustPicked] = useState<string>();
  const [readyPulse, setReadyPulse] = useState(false);
  const [stageHeight, setStageHeight] = useState<number>();
  const stageRef = useRef<HTMLDivElement>(null);
  const activePaneRef = useRef<HTMLDivElement>(null);
  const autoTimer = useRef<number | undefined>(undefined);
  const exitTimer = useRef<number | undefined>(undefined);
  const pickTimer = useRef<number | undefined>(undefined);
  const pulseTimer = useRef<number | undefined>(undefined);
  const heightTimer = useRef<number | undefined>(undefined);

  function clearAutoAdvance() {
    if (autoTimer.current !== undefined) {
      window.clearTimeout(autoTimer.current);
      autoTimer.current = undefined;
    }
  }

  useEffect(() => () => {
    clearAutoAdvance();
    if (exitTimer.current !== undefined) window.clearTimeout(exitTimer.current);
    if (pickTimer.current !== undefined) window.clearTimeout(pickTimer.current);
    if (pulseTimer.current !== undefined) window.clearTimeout(pulseTimer.current);
    if (heightTimer.current !== undefined) window.clearTimeout(heightTimer.current);
  }, []);

  useEffect(() => {
    if (disabled || submitting) clearAutoAdvance();
  }, [disabled, submitting]);

  const activeItemId = pending.questions[safeIndex]?.id;
  const guidedOption = guide?.itemId === activeItemId ? guide?.option : undefined;
  useEffect(() => {
    if (!guidedOption || disabled || submitting) return;
    const frame = window.requestAnimationFrame(() => {
      activePaneRef.current?.querySelector("[data-tutorial-highlight]")?.scrollIntoView({ block: "center", inline: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeItemId, disabled, guidedOption, submitting]);

  function stepTo(targetIndex: number, explicitDirection?: "forward" | "backward") {
    clearAutoAdvance();
    const clamped = Math.max(0, Math.min(total - 1, targetIndex));
    if (clamped === safeIndex) return;
    const direction = explicitDirection ?? (clamped > safeIndex ? "forward" : "backward");
    const exitingItem = pending.questions[safeIndex];
    const fromHeight = stageRef.current?.getBoundingClientRect().height;
    if (fromHeight && fromHeight > 0) setStageHeight(fromHeight);

    if (exitTimer.current !== undefined) window.clearTimeout(exitTimer.current);
    if (heightTimer.current !== undefined) window.clearTimeout(heightTimer.current);
    setSlide((previous) => ({
      key: previous.key + 1,
      direction,
      exiting: exitingItem ? { item: exitingItem, index: safeIndex } : undefined,
    }));
    setActiveIndex(clamped);

    window.requestAnimationFrame(() => {
      const nextHeight = activePaneRef.current?.scrollHeight;
      if (fromHeight && nextHeight && nextHeight > 0) setStageHeight(nextHeight);
      heightTimer.current = window.setTimeout(() => setStageHeight(undefined), 250);
    });
    exitTimer.current = window.setTimeout(() => {
      setSlide((previous) => previous.exiting ? { ...previous, exiting: undefined } : previous);
    }, 230);
  }

  function scheduleAutoAdvance(item: Q, option: string) {
    clearAutoAdvance();
    if (!multi || disabled || submitting) return;
    if (pickTimer.current !== undefined) window.clearTimeout(pickTimer.current);
    setJustPicked(`${item.id}:${option}`);
    pickTimer.current = window.setTimeout(() => setJustPicked(undefined), 260);
    autoTimer.current = window.setTimeout(() => {
      autoTimer.current = undefined;
      if (safeIndex < total - 1) {
        stepTo(safeIndex + 1, "forward");
      } else {
        if (pulseTimer.current !== undefined) window.clearTimeout(pulseTimer.current);
        setReadyPulse(true);
        pulseTimer.current = window.setTimeout(() => setReadyPulse(false), 450);
      }
    }, 270);
  }

  function hasItemDraft(item: Q) {
    if (item.type === "text") return String(valueFor(item.id, "text") ?? "").trim().length > 0;
    const picked = valueFor(item.id, item.type);
    const hasChoice = Array.isArray(picked) ? picked.length > 0 : Boolean(picked);
    return hasChoice || customFor(item.id).trim().length > 0;
  }

  function renderFields(item: Q, index: number, inert = false) {
    const fieldName = inert ? undefined : `${namePrefix}-${item.id}`;
    const value = valueFor(item.id, item.type);
    const custom = customFor(item.id);
    const isSingle = item.type === "single_choice";
    const fieldId = `${namePrefix}-${item.id}`;
    const itemHasDraft = hasItemDraft(item);

    const body = <fieldset disabled={inert || disabled || submitting} className="research-question"
      aria-hidden={inert || undefined}>
      {multi ? <div className="q-item-head">
        <div className="q-item-title-row">
          <span className="q-index">{String(index + 1).padStart(2, "0")} / {String(total).padStart(2, "0")}</span>
          <legend className="q-title">{item.question}</legend>
        </div>
        {item.type === "multiple_choice" ? <span className="q-multi-tag">可多选</span>
          : item.type === "text" ? <span className="q-multi-tag">自由填写</span>
          : <span className="q-auto-hint">点选后自动进下一题</span>}
      </div> : <>
        <legend>{item.question}</legend>
        {item.type === "multiple_choice" && <p className="question-hint">可多选</p>}
      </>}

      {item.type === "text" ? (
        <div className={multi ? "q-text-row" : "question-inline-row"}>
          <textarea
            aria-label={item.question}
            rows={multi ? 2 : 1}
            placeholder={multi ? "写下你的回答或范围约束…" : "写下你的回答"}
            value={String(value ?? "")}
            disabled={Boolean(guide)}
            onFocus={clearAutoAdvance}
            onChange={(event) => {
              clearAutoAdvance();
              setText(item.id, event.target.value);
            }}
          />
          {multi && itemHasDraft && !inert && !guide && (
            <button type="button" className="q-clear-link" onClick={() => { clearAutoAdvance(); clearQuestion(item.id); }}>
              清除
            </button>
          )}
          {!multi && <QuestionStageButton staged={hasStaged} unchanged={unchanged} remove={canRemove}
            disabled={!canSubmit} submitting={submitting} highlighted={guide?.canStage} />}
        </div>
      ) : <>
        <div className="question-options">
          {item.options.map((option) => {
            const checked = Array.isArray(value) ? value.includes(option) : value === option;
            const pickedNow = !inert && justPicked === `${item.id}:${option}`;
            const guidedChoice = guide?.itemId === item.id && guide.option === option;
            const locked = guide && (!guidedChoice || checked);
            return <label key={option} className="question-option" data-checked={checked || undefined} data-just-picked={pickedNow || undefined}
              data-tutorial-highlight={guidedChoice && !inert && !disabled && !submitting && !checked ? "target" : undefined}>
              <input
                type={isSingle ? "radio" : "checkbox"}
                name={fieldName}
                checked={checked}
                disabled={locked || undefined}
                onChange={(event) => {
                  if (inert || disabled || submitting || locked || (guide && !event.target.checked)) return;
                  if (isSingle) {
                    setChoice(item.id, option, true);
                    if (!inert && !checked) scheduleAutoAdvance(item, option);
                  } else {
                    clearAutoAdvance();
                    setChoice(item.id, option, event.target.checked);
                  }
                }}
              />
              <span>{option}</span>
            </label>;
          })}
        </div>
        <div className={multi ? "q-custom-row" : "question-inline-row"}>
          <textarea
            id={inert ? undefined : fieldId + "-custom"}
            aria-label={`自定义回答：${item.question}`}
            rows={1}
            placeholder="补充自己的回答"
            value={custom}
            disabled={Boolean(guide)}
            onFocus={clearAutoAdvance}
            onChange={(event) => {
              clearAutoAdvance();
              setCustomText(item.id, event.target.value, isSingle);
            }}
          />
          {multi && itemHasDraft && !inert && !guide && (
            <button type="button" className="q-clear-link" onClick={() => { clearAutoAdvance(); clearQuestion(item.id); }}>
              清除本回答
            </button>
          )}
          {!multi && <QuestionStageButton staged={hasStaged} unchanged={unchanged} remove={canRemove}
            disabled={!canSubmit} submitting={submitting} highlighted={guide?.canStage} />}
        </div>
      </>}
    </fieldset>;

    return !inert && !multi && itemAttributes
      ? <div key={item.id} {...itemAttributes(item)}>{body}</div>
      : <div key={item.id}>{body}</div>;
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearAutoAdvance();
    if (!canSubmit) return;
    if (canRemove) {
      onUnstage?.();
      return;
    }
    onAnswer(answers);
  }

  const activeItem = pending.questions[safeIndex];
  const answeredCount = Object.keys(answers).length;
  const activeAnswered = activeItem ? answers[activeItem.id] !== undefined : false;

  if (!multi) {
    return <form className="questions-form" onSubmit={submit}>
      {(headerCaption || cardTitle) && <div className="q-single-head">
        {headerCaption && <span className="canvas-exhibit-caption">{headerCaption}</span>}
        {cardTitle && cardTitle !== pending.questions[0]?.question && <span className="q-card-title">{cardTitle}</span>}
      </div>}
      <div className="canvas-question-body">{pending.questions.map((item, idx) => renderFields(item, idx))}</div>
    </form>;
  }

  const enterClass = slide.key > 0 ? (slide.direction === "forward" ? "enter-forward" : "enter-backward") : "";
  const exitClass = slide.exiting ? (slide.direction === "forward" ? "exit-forward" : "exit-backward") : "";

  return <form className="questions-form q-multi-form" onSubmit={submit}>
    <div className="q-head">
      <div className="q-head-left">
        {headerCaption && <span className="canvas-exhibit-caption">{headerCaption}</span>}
        {cardTitle && <span className="q-card-title">{cardTitle}</span>}
        <span className="q-subhint">只答关心的部分就行，未填的可跳过</span>
      </div>
      <div className="q-head-right">
        <div className="q-stepper-dots" role="tablist" aria-label="切换问题">
          {pending.questions.map((item, idx) => {
            const filled = answers[item.id] !== undefined;
            const current = idx === safeIndex;
            return <button key={item.id} type="button" role="tab" aria-selected={current}
              aria-label={`第 ${idx + 1} 题：${item.question}${filled ? "（已答）" : ""}`}
              title={item.question}
              className="q-step-pill"
              data-filled={filled || undefined}
              data-current={current || undefined}
              disabled={lockNavigation}
              onClick={() => stepTo(idx)}>
              <i aria-hidden="true" />
              <span>{String(idx + 1).padStart(2, "0")}</span>
            </button>;
          })}
        </div>
        <div className="q-arrow-pair">
          <button type="button" className="q-nav-arrow" aria-label="上一题"
            disabled={lockNavigation || safeIndex === 0}
            onClick={() => stepTo(safeIndex - 1, "backward")}>‹</button>
          <button type="button" className="q-nav-arrow" aria-label="下一题"
            disabled={lockNavigation || safeIndex === total - 1}
            onClick={() => stepTo(safeIndex + 1, "forward")}>›</button>
        </div>
      </div>
    </div>

    <div ref={stageRef} className="q-stage" style={stageHeight !== undefined ? { height: stageHeight } : undefined}>
      {slide.exiting && <div className={`q-pane is-exiting ${exitClass}`} aria-hidden="true">
        {renderFields(slide.exiting.item, slide.exiting.index, true)}
      </div>}
      {activeItem && <div ref={activePaneRef} key={`${activeItem.id}-${slide.key}`} className={`q-pane ${enterClass}`.trim()}>
        {renderFields(activeItem, safeIndex)}
      </div>}
    </div>

    <div className="q-foot">
      <div className="q-foot-left">
        <button type="button" className="q-step-action"
          disabled={lockNavigation || safeIndex === 0}
          onClick={() => stepTo(safeIndex - 1, "backward")}>
          ‹ 上一题
        </button>
        {safeIndex < total - 1 ? (
          <button type="button" className={`q-step-action${activeAnswered ? " is-next-emphasis" : ""}`}
            disabled={lockNavigation}
            onClick={() => stepTo(safeIndex + 1, "forward")}>
            {activeAnswered ? "下一题 ›" : "跳过这题 ›"}
          </button>
        ) : !activeAnswered ? (
          <span className="q-foot-meta">最后一题未填会自动跳过</span>
        ) : null}
        <span className="q-foot-meta">已答 {answeredCount} / {total} 题（未填跳过不暂存）</span>
      </div>
      <QuestionStageButton
        staged={hasStaged}
        unchanged={unchanged}
        remove={canRemove}
        disabled={!canSubmit}
        submitting={submitting}
        highlighted={guide?.canStage}
        className={readyPulse ? "stage-ready-pulse" : undefined}
      />
    </div>
  </form>;
}
