"use client";

import { useId, useState } from "react";
import {
  continuationTextLimit, evaluateExperiment, formatExperimentValue, formatQuestionAnswer, initialExperimentValues,
  type CanvasAction, type CanvasContinuation, type CanvasExperiment, type CanvasQuestion, type QuestionDraft,
} from "@/lib/canvas-interactions";
import { Icon } from "@/components/ui/icons";
import { QuestionsForm } from "@/components/canvas/questions-form";

export type CanvasInteractionProps = { disabled: boolean; readOnly?: boolean; submitting: boolean; error: string; onSubmit: (action: CanvasAction) => void };

export function CanvasQuestionCard({ question, draft, onDraftChange, disabled, readOnly, submitting, error, onSubmit }: CanvasInteractionProps & {
  question: CanvasQuestion; draft?: QuestionDraft; onDraftChange?: (draft: QuestionDraft) => void;
}) {
  const { id, version, answer } = question;
  return <section className="canvas-exhibit canvas-question" id={readOnly ? undefined : "canvas-question-" + id}
    data-answered={answer !== undefined} tabIndex={-1} aria-label={question.question}>
    {answer !== undefined ? <>
      <span className="canvas-exhibit-caption"><Icon name="check" size={14} />已提交</span>
      <div className="canvas-question-body">
        <h2>{question.question}</h2>
        <p className="canvas-saved-answer">{formatQuestionAnswer(answer)}</p>
      </div>
    </> : <>
      <span className="canvas-exhibit-caption"><Icon name="question" size={14} />留给你的问题</span>
      {readOnly ? <div className="canvas-question-body">
        <h2>{question.question}</h2>
        {question.type !== "text" && <ul className="shared-question-options">{question.options.map((option) => <li key={option}>{option}</li>)}</ul>}
      </div> : <QuestionsForm key={version} pending={{ id, questions: [question] }} error={error} draft={draft} onDraftChange={onDraftChange}
        submitting={submitting} disabled={disabled}
        onAnswer={(answers) => onSubmit({ type: "answer", id, version, answer: answers[id] })} />}
    </>}
  </section>;
}

export function CanvasContinuationCard({ continuation, disabled, readOnly, submitting, error, onSubmit }: CanvasInteractionProps & {
  continuation: Omit<CanvasContinuation, "request">;
}) {
  const heading = useId();
  const [draft, setDraft] = useState("");
  const { id, version, invitation, response } = continuation;
  const text = draft.trim();
  const unavailable = disabled || submitting;
  return <section className="canvas-exhibit canvas-question canvas-continuation"
    aria-labelledby={heading} data-answered={response !== undefined}>
    {response !== undefined && <span className="canvas-exhibit-caption"><Icon name="check" size={14} />已继续</span>}
    <h2 id={heading}>{invitation}</h2>
    {response !== undefined ? response !== invitation && <p className="canvas-saved-answer">{response}</p>
      : !readOnly && <form className="questions-form" onSubmit={(event) => {
        event.preventDefault();
        if (!unavailable) onSubmit({ type: "continue_exploration", id, version, ...(text && { text }) });
      }}>
        <button type="submit" disabled={unavailable}>
          {submitting ? "正在继续…" : text ? "发送想法" : "好，继续"} <Icon name="arrow" size={14} />
        </button>
        <div className="research-question">
          <textarea aria-label="输入你的想法" placeholder="输入你的想法…" rows={1} maxLength={continuationTextLimit}
            disabled={unavailable} value={draft} onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (text) event.currentTarget.form?.requestSubmit();
            }} />
        </div>
        {error && <p className="call-error" role="alert">{error}</p>}
      </form>}
  </section>;
}

export function CanvasExperimentCard({ experiment, disabled, readOnly, submitting, error, onSubmit }: CanvasInteractionProps & { experiment: CanvasExperiment }) {
  const heading = useId();
  const [values, setValues] = useState(() => initialExperimentValues(experiment));
  const results = evaluateExperiment(experiment, values);

  return <section className="canvas-exhibit canvas-experiment" aria-labelledby={heading}>
    <header>
      <span className="canvas-exhibit-caption">小实验</span>
      <h2 id={heading}>{experiment.title}</h2>
      {experiment.description && <p>{experiment.description}</p>}
    </header>
    <div className="canvas-experiment-body">
      <dl className="canvas-experiment-results">
        {results.map(({ output, value, feedback }) => {
          const { meterMax } = output;
          const meterValue = meterMax === undefined || value === null ? null : Math.max(0, Math.min(value, meterMax));
          return <div key={output.id}>
            <dt>{output.label}</dt>
            <dd>
              <output>{value === null ? "无法计算" : formatExperimentValue(value, output.unit)}</output>
              {meterMax !== undefined && meterValue !== null && <>
                <meter className="visually-hidden" aria-label={output.label} min={0} max={meterMax} value={meterValue} />
                <span className="canvas-experiment-meter" aria-hidden="true">
                  <span style={{ transform: `scaleX(${meterValue / meterMax})` }} />
                </span>
              </>}
              {feedback && <p>{feedback}</p>}
            </dd>
          </div>;
        })}
      </dl>
      <div className="canvas-experiment-inputs">
        {experiment.inputs.map((input) => {
          const setValue = (value: number) => setValues((current) => ({ ...current, [input.id]: value }));
          return <label key={input.id}>
            <span>{input.label}</span>
            {input.kind === "range" ? <>
              <span className="canvas-range-value" aria-hidden="true">{formatExperimentValue(values[input.id], input.unit)}</span>
              <input type="range" min={input.min} max={input.max} step={input.step} value={values[input.id]}
                aria-label={input.label} aria-valuetext={formatExperimentValue(values[input.id], input.unit)}
                onChange={(event) => setValue(event.currentTarget.valueAsNumber)} />
            </> : <select value={values[input.id]} onChange={(event) => setValue(Number(event.currentTarget.value))}>
              {input.options.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}
            </select>}
          </label>;
        })}
      </div>
    </div>
    {!readOnly && <footer>
      {error && <p className="call-error" role="alert">{error}</p>}
      <button type="button" className="secondary" disabled={disabled || submitting}
        onClick={() => onSubmit({ type: "share_experiment", id: experiment.id, version: experiment.version, values })}>
        {submitting ? "正在分享…" : "分享这次结果"} <Icon name="arrow" size={14} />
      </button>
    </footer>}
  </section>;
}
