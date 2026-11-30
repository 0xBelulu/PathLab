"use client";

import { useId, useState } from "react";
import {
  confirmsContinuation, continuationTextLimit, evaluateExperiment, formatExperimentValue, formatQuestionAnswer, initialExperimentValues,
  type CanvasAction, type CanvasContinuationDisplay, type CanvasExperiment, type CanvasQuestion, type QuestionDraft,
} from "@/lib/canvas-interactions";
import { Icon } from "@/components/ui/icons";
import { QuestionsForm } from "@/components/canvas/questions-form";
import { StageButton } from "@/components/canvas/stage-button";
import type { NotebookCardAttributes } from "@/lib/client/notebook-source";

export type CanvasInteractionProps = {
  disabled: boolean; readOnly?: boolean; submitting: boolean; error: string;
  stagedAction?: CanvasAction; onStage?: (action: CanvasAction) => void; onUnstage?: (id: string) => void;
  notebookCard?: NotebookCardAttributes;
};

export function CanvasQuestionCard({ question, draft, onDraftChange, disabled, readOnly, submitting, stagedAction, onStage, onUnstage, notebookCard }: Omit<CanvasInteractionProps, "error"> & {
  question: CanvasQuestion; draft?: QuestionDraft; onDraftChange?: (draft: QuestionDraft) => void;
}) {
  const { id, version, answer } = question;
  const stagedAnswer = stagedAction?.type === "answer" ? stagedAction.answer ?? undefined : undefined;
  return <section className="canvas-exhibit canvas-question" id={readOnly ? undefined : "canvas-question-" + id}
    data-answered={answer !== undefined} tabIndex={-1} aria-label={question.question} {...notebookCard}>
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
      </div> : <QuestionsForm key={version} pending={{ id, questions: [question] }} draft={draft} onDraftChange={onDraftChange}
        submitting={submitting} disabled={disabled} stagedAnswer={stagedAnswer}
        onUnstage={() => onUnstage?.(id)}
        onAnswer={(answers) => {
          if (answers[id] != null) onStage?.({ type: "answer", id, version, answer: answers[id] });
        }} />}
    </>}
  </section>;
}

export function CanvasContinuationCard({ continuation, disabled, readOnly, submitting, error, stagedAction, onStage, onUnstage, notebookCard }: CanvasInteractionProps & {
  continuation: CanvasContinuationDisplay;
}) {
  const heading = useId();
  const staged = stagedAction?.type === "continue_exploration" ? stagedAction : undefined;
  const { id, version, invitation, response } = continuation;
  const directions = continuation.directions ?? [{ id, label: invitation, hint: undefined }];
  const acceptsLegacy = staged && !staged.directionId && !continuation.directions
    && (!staged.text || confirmsContinuation(staged.text));
  const selectedId = acceptsLegacy ? id : staged?.directionId?.trim();
  const stagedText = acceptsLegacy ? "" : staged?.text?.trim() ?? "";
  const [editedText, setEditedText] = useState<string>();
  const draft = editedText ?? stagedText;
  const text = draft.trim();
  const unavailable = disabled || submitting;
  const noteStaged = Boolean(text && text === stagedText);
  const removing = Boolean(staged && !selectedId && !text);
  const choice = typeof response === "string" ? response : response?.direction.label;
  const supplement = typeof response === "object" ? response.text : undefined;

  function stage(directionId?: string) {
    onStage?.({ type: "continue_exploration", id, version, ...(directionId && { directionId }), ...(text && { text }) });
  }

  return <section className="canvas-exhibit canvas-continuation"
    aria-labelledby={heading} data-answered={response !== undefined} {...notebookCard}>
    <header className="continuation-heading">
      <div className="continuation-heading-row">
        <span className="continuation-caption">{response === undefined ? "接着往下探" : "已继续"}</span>
        {response === undefined && !readOnly && <span className="continuation-instruction">点任一条直接暂存，或者在下面自己写</span>}
      </div>
      <h2 id={heading}>{invitation}</h2>
    </header>
    {response !== undefined ? (choice !== invitation || supplement) && <div className="continuation-receipt">
      <p className="continuation-receipt-choice"><Icon name="check" size={13} /><span>{choice}</span></p>
      {supplement && <p className="continuation-receipt-note">补充：{supplement}</p>}
    </div> : <>
      <ol className="continuation-list" aria-label="可选下一步方向">
        {directions.map(({ id: directionId, label, hint }, index) => {
          const selected = selectedId === directionId;
          const copy = <span className="continuation-row-main">
            <span className="continuation-row-index" aria-hidden="true">0{index + 1}</span>
            <span className="continuation-row-copy">
              <span className="continuation-row-label">{label}</span>
              {hint && <span className="continuation-row-hint">{hint}</span>}
            </span>
          </span>;
          return <li key={directionId}>{readOnly ? <div className="continuation-row">{copy}</div>
            : <button type="button" className="continuation-row" disabled={unavailable} aria-pressed={selected}
              title={selected ? "取消暂存" : undefined}
              onClick={() => selected ? onUnstage?.(id) : stage(directionId)}>
              {copy}
              <span className="continuation-row-tail" aria-hidden="true">
                {selected ? <span className="continuation-staged-tag"><Icon name="check" size={11} />已暂存</span> : <>
                  <span className="continuation-row-action-label">暂存这一步</span>
                  <span className="continuation-row-arrow"><Icon name="arrow" size={13} /></span>
                </>}
              </span>
            </button>}</li>;
        })}
      </ol>
      {!readOnly && <form className="continuation-custom" onSubmit={(event) => {
        event.preventDefault();
        if (unavailable || noteStaged) return;
        if (removing) onUnstage?.(id);
        else if (text) stage(selectedId);
      }}>
        <textarea className="continuation-note" aria-label={selectedId ? "补充条件" : "自定义下一步"}
          placeholder={selectedId ? "已暂存上方方向，如需附带具体条件可在这里补充…" : "或者自己写下一步，回车 / 点右侧即可暂存…"}
          rows={1} maxLength={continuationTextLimit} disabled={unavailable} value={draft}
          onChange={(event) => setEditedText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (text || removing) event.currentTarget.form?.requestSubmit();
          }} />
        <button type="submit" className="continuation-custom-action" disabled={unavailable || (!text && !removing)}
          data-ready={Boolean(text && !noteStaged)} data-staged={noteStaged}>
          {removing ? "移除暂存" : noteStaged ? <><Icon name="check" size={11} />已暂存</>
            : <>{selectedId ? "带补充暂存" : "暂存想法"}<Icon name="arrow" size={13} /></>}
        </button>
      </form>}
      {error && <p className="call-error" role="alert">{error}</p>}
    </>}
  </section>;
}

export function CanvasExperimentCard({ experiment, disabled, readOnly, submitting, error, stagedAction, onStage, notebookCard }: CanvasInteractionProps & { experiment: CanvasExperiment }) {
  const heading = useId();
  const staged = stagedAction?.type === "share_experiment" ? stagedAction : undefined;
  const [values, setValues] = useState(() => staged?.values ?? initialExperimentValues(experiment));
  const unchanged = staged !== undefined && experiment.inputs.every(({ id }) => values[id] === staged.values[id]);
  const results = evaluateExperiment(experiment, values);

  return <section className="canvas-exhibit canvas-experiment" aria-labelledby={heading} {...notebookCard}>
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
      <StageButton className="secondary" label="暂存结果" staged={staged !== undefined} unchanged={unchanged}
        disabled={disabled} submitting={submitting}
        onClick={() => onStage?.({ type: "share_experiment", id: experiment.id, version: experiment.version, values })} />
    </footer>}
  </section>;
}
