"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/ui/icons";
import { agentQuestionAnswerLimit, answerForQuestion, hasQuestionAnswer, nextUnansweredQuestion,
  type AgentQuestion, type AgentQuestionAnswer } from "@/lib/agent-questions";
import { draftFromQuestionAnswer, emptyQuestionDraft } from "@/lib/canvas-interactions";

export type ComposerQuestionGroup = {
  id: string;
  items: AgentQuestion[];
  guidedOption?: string;
  layout?: "inline";
  secondaryOption?: string;
};
export type ComposerQuestionDraft = { group: string; answers: AgentQuestionAnswer[] };

const questionCues: Record<AgentQuestion["type"], string> = {
  single_choice: "选一项",
  multiple_choice: "可多选",
  text: "写下回答",
};

export function ComposerQuestions({ items, answers, onChange, disabled, guidedOption, layout, secondaryOption }: Omit<ComposerQuestionGroup, "id"> & {
  answers: AgentQuestionAnswer[];
  onChange: (answers: AgentQuestionAnswer[]) => void;
  disabled: boolean;
}) {
  const id = useId();
  const [page, setPage] = useState(() => ({ index: Math.max(0, nextUnansweredQuestion(items, -1, answers)), backward: false }));
  const [customVisibility, setCustomVisibility] = useState(() => new Map<string, boolean>());
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const panes = useRef<HTMLDivElement>(null);
  const customInput = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<number | undefined>(undefined);
  const activeIndex = Math.min(page.index, items.length - 1);

  useEffect(() => () => window.clearTimeout(pending.current), []);
  useEffect(() => { if (disabled) window.clearTimeout(pending.current); }, [disabled]);

  function goTo(index: number, focus = false) {
    window.clearTimeout(pending.current);
    if (index === activeIndex) return;
    setPage({ index, backward: index < activeIndex });
    panes.current?.scrollTo({ top: 0 });
    if (focus && panes.current?.contains(document.activeElement)) tabs.current[index]?.focus({ preventScroll: true });
  }

  function update(item: AgentQuestion, answer: AgentQuestionAnswer["answer"] | undefined, autoAdvance = false) {
    window.clearTimeout(pending.current);
    const next = items.flatMap(({ question }) => {
      const value = question === item.question ? answer : answerForQuestion(answers, question);
      return value === undefined ? [] : [{ question, answer: value }];
    });
    onChange(next);
    if (!autoAdvance) return;
    const target = nextUnansweredQuestion(items, activeIndex, next);
    if (target < 0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) goTo(target, true);
    else pending.current = window.setTimeout(() => goTo(target, true), 220);
  }

  if (!items.length) return null;
  const inline = layout === "inline";
  const multiple = items.length > 1;
  const current = items[activeIndex];
  const currentAnswer = answerForQuestion(answers, current.question);
  const currentDraft = currentAnswer === undefined ? emptyQuestionDraft : draftFromQuestionAnswer(current, currentAnswer);
  const customOpen = customVisibility.get(current.question) ?? Boolean(currentDraft.custom);
  const customId = `${id}-custom-${activeIndex}`;

  function showCustom(question: string, open: boolean) {
    setCustomVisibility((previous) => new Map(previous).set(question, open));
  }

  function toggleCustom() {
    window.clearTimeout(pending.current);
    showCustom(current.question, !customOpen);
    if (!customOpen) requestAnimationFrame(() => {
      if (customInput.current?.id === customId) customInput.current.focus();
    });
  }

  const customAction = current.type !== "text" && guidedOption === undefined &&
    <button type="button" className="text-button" aria-expanded={customOpen} aria-controls={`${customId}-panel`}
      disabled={disabled} onClick={toggleCustom}><Icon name="edit" size={14} />自己填写</button>;

  return <section className="agent-composer-questions" aria-label="待回答的问题" data-layout={layout} data-multiple={multiple || undefined}
    data-backward={page.backward || undefined}>
    <header className="agent-composer-question-head">
      <div className="agent-composer-question-tabs" role="group" aria-label={multiple ? "切换问题" : undefined}>
        {multiple ? items.map(({ label, question }, index) => <button key={question} type="button" disabled={disabled}
          ref={(element) => { tabs.current[index] = element; }}
          aria-pressed={activeIndex === index} onClick={() => goTo(index)}>
          <span>{label}</span><span className="agent-composer-question-check" aria-hidden="true"
            data-selected={hasQuestionAnswer(answerForQuestion(answers, question)) || undefined}><Icon name="check" size={13} /></span>
        </button>) : <span className={inline ? "agent-composer-question-cue" : undefined}>
          {inline ? questionCues[current.type] : current.label}
        </span>}
      </div>
      {multiple && <span className="agent-composer-question-count" role="status">
        已选 {answers.filter(({ answer }) => hasQuestionAnswer(answer)).length}/{items.length} 题
      </span>}
      <button className="text-button agent-composer-question-clear" type="button" disabled={disabled || currentAnswer === undefined}
        onClick={() => { update(current, undefined); showCustom(current.question, false); }}>清除本题</button>
    </header>
    <div ref={panes} className="agent-composer-question-panes" onPointerDown={() => window.clearTimeout(pending.current)}>
      {items.map((item, index) => {
        const active = index === activeIndex;
        const value = answerForQuestion(answers, item.question);
        const draft = value === undefined ? emptyQuestionDraft : draftFromQuestionAnswer(item, value);
        const choices = item.type === "text" ? [] : item.options.filter((option) => option !== secondaryOption).map((option) => ({
          option, parts: inline ? /^([^：:\n]{1,18})(?:：\s*|:\s+)(\S[\s\S]*)$/u.exec(option) : null,
        }));
        const secondary = item.type !== "text" && secondaryOption && item.options.includes(secondaryOption) ? secondaryOption : undefined;

        function renderOption(option: string, parts?: RegExpExecArray | null, isSecondary = false) {
          return <label key={option} className="agent-composer-question-option" data-secondary={isSecondary || undefined}
            data-tutorial-highlight={option === guidedOption && value !== option ? "target" : undefined}>
            <input name={`${id}-${index}`} type={item.type === "multiple_choice" ? "checkbox" : "radio"}
              aria-label={parts ? option : undefined} disabled={guidedOption !== undefined && option !== guidedOption}
              checked={draft.choices.includes(option)} onChange={(event) => {
                if (item.type === "single_choice") {
                  showCustom(item.question, false);
                  update(item, option, true);
                } else if (item.type === "multiple_choice") {
                  const choices = item.options.filter((choice) => choice === option ? event.currentTarget.checked : draft.choices.includes(choice));
                  update(item, draft.custom ? { choices, custom: draft.custom } : choices.length ? choices : undefined);
                }
              }} />
            {parts ? <span className="agent-composer-question-option-copy">
              <span>{parts[1]}</span><small>{parts[2]}</small>
            </span> : <span>{option}</span>}
          </label>;
        }

        return <fieldset key={item.question} className="agent-composer-question-pane" data-active={active || undefined}
          disabled={!active || disabled} inert={!active} aria-hidden={!active || undefined}>
          <legend>
            {inline && multiple && <span className="agent-composer-question-cue">{questionCues[item.type]}</span>}
            {item.question}
          </legend>
          {item.type === "text" ? <textarea className="agent-composer-question-text" aria-label={item.question} rows={2}
            maxLength={agentQuestionAnswerLimit} placeholder="写下你的回答…" value={typeof value === "string" ? value : ""}
            onChange={(event) => update(item, event.currentTarget.value || undefined)} />
            : <>
              <div className="agent-composer-question-options" data-detailed={choices.some(({ parts }) => parts !== null) || undefined}>
                {choices.map(({ option, parts }) => renderOption(option, parts))}
              </div>
              {(secondary || (inline && active && customAction)) && <div className="agent-composer-question-actions">
                {secondary && renderOption(secondary, null, true)}
                {inline && active && customAction}
              </div>}
            </>}
        </fieldset>;
      })}
    </div>
    {customAction && <div className="agent-composer-question-custom" hidden={inline && !customOpen}>
      {!inline && customAction}
      <div id={`${customId}-panel`} hidden={!customOpen}>
        <textarea id={customId} ref={customInput} className="agent-composer-question-text" rows={1}
          aria-label={`自定义回答：${current.question}`} placeholder="写下你自己的回答…" maxLength={agentQuestionAnswerLimit}
          disabled={disabled} value={currentDraft.custom} onChange={(event) => {
            const custom = event.currentTarget.value;
            const choices = current.type === "multiple_choice" ? currentDraft.choices : [];
            update(current, custom ? { choices, custom } : choices.length ? choices : undefined);
          }} />
      </div>
    </div>}
  </section>;
}
