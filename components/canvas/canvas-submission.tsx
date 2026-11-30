import {
  canvasItemTitle, formatExperimentValue, isQuestionGroupSubmission,
  type CanvasItemSubmission, type CanvasSubmission, type QuestionAnswer, type QuestionGroupSubmission,
  type SubmittedThoughtBranch, type UserQuestion,
} from "@/lib/canvas-interactions";
import { Icon } from "@/components/ui/icons";

function ThoughtBranches({ branches }: { branches: SubmittedThoughtBranch[] }) {
  return <ul className="submitted-branches">
    {branches.map(({ id, label, children }) => <li key={id}>
      <span>{label}</span>
      {children && <ThoughtBranches branches={children} />}
    </li>)}
  </ul>;
}

function QuestionAnswerContent({ answer, questionType }: { answer: NonNullable<QuestionAnswer>; questionType: UserQuestion["type"] }) {
  let choices: string[] = [];
  let text = "";
  if (typeof answer === "string") {
    if (questionType === "text") text = answer;
    else choices = [answer];
  } else if (Array.isArray(answer)) choices = answer;
  else ({ choices, custom: text } = answer);

  return <>
    {choices.length > 0 && <ul className="submitted-choices">
      {choices.map((choice) => <li key={choice}><Icon name="check" size={14} /><span>{choice}</span></li>)}
    </ul>}
    {text && <p className="submitted-text">{text}</p>}
  </>;
}

function SubmittedExperiment({ results, settings }: Extract<CanvasSubmission, { type: "experiment" }>) {
  return <>
    <dl className="submitted-results">
      {results.map(({ id, label, value, unit, meterMax, feedback }) => <div key={id}>
        <dt>{label}</dt>
        <dd>
          {value === null ? <span>无法计算</span> : <strong>{formatExperimentValue(value, unit)}</strong>}
          {meterMax !== undefined && value !== null && <meter min={0} max={meterMax}
            value={Math.max(0, Math.min(value, meterMax))} aria-label={label} />}
          {feedback && <p>{feedback}</p>}
        </dd>
      </div>)}
    </dl>
    <dl className="submitted-settings" aria-label="这次的设置">
      {settings.map(({ id, label, value }) => <div key={id}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  </>;
}

const submissionLabels = {
  thought: "Thought 回应",
  question: "问答",
  questions: "问答",
  batch: "画布内容",
  experiment: "实验结果",
  continuation: "回应继续邀请",
};

function QuestionGroupDetails({ item, showSkipped = false }: { item: QuestionGroupSubmission; showSkipped?: boolean }) {
  const answered = item.items.filter((entry) => entry.answer !== undefined && !entry.skipped);
  const skippedCount = item.items.length - answered.length;
  return <>
    <ul className="submitted-question-group">
      {answered.map((entry) => <li key={entry.id} className="submitted-question-entry">
        <span className="submitted-question-prompt">{entry.question}</span>
        <QuestionAnswerContent answer={entry.answer!} questionType={entry.questionType} />
      </li>)}
    </ul>
    {showSkipped && skippedCount > 0 && <p className="submitted-question-skipped">已跳过 {skippedCount} 题</p>}
  </>;
}

export function CanvasItemDetails({ item, showSkipped = false }: { item: CanvasItemSubmission; showSkipped?: boolean }) {
  return <>
    {item.type === "thought" && <>
      {item.branches.length > 0 && <ThoughtBranches branches={item.branches} />}
      {item.note && <p className="submitted-text">{item.note}</p>}
    </>}
    {item.type === "question" && (isQuestionGroupSubmission(item)
      ? <QuestionGroupDetails item={item} showSkipped={showSkipped} />
      : <QuestionAnswerContent answer={item.answer} questionType={item.questionType} />)}
    {item.type === "experiment" && <SubmittedExperiment {...item} />}
    {item.type === "continuation" && (typeof item.response === "string" ? <p className="submitted-text">
      <span className="submitted-response-label">{item.accepted ? "接受邀请" : "我的想法"}：</span>{item.response}
    </p> : <>
      <ul className="submitted-choices">
        <li><Icon name="check" size={14} /><span>{item.response.direction.label}</span></li>
      </ul>
      {item.response.text && <p className="submitted-text">补充：{item.response.text}</p>}
    </>)}
  </>;
}

function CanvasItemContent({ item }: { item: CanvasItemSubmission }) {
  return <>
    <h3>{canvasItemTitle(item)}</h3>
    <CanvasItemDetails item={item} showSkipped />
  </>;
}

export function CanvasSubmissionCard({ submission }: { submission: CanvasSubmission }) {
  const { type } = submission;
  const label = type === "continuation" && submission.accepted ? "已接受继续邀请" : submissionLabels[type];
  return <article className="canvas-submission" data-kind={type} aria-label={label}>
    <span className="submitted-label">{label}</span>
    {type === "questions" || type === "batch" ? <>
      <ul className="submitted-canvas-items">
        {(type === "batch" ? submission.items : submission.answers).map((item) => <li key={item.id}>
          <CanvasItemContent item={item} />
        </li>)}
      </ul>
      {submission.message && <p className="submitted-text submitted-follow-up">{submission.message}</p>}
    </> : type === "continuation" ? <>
      {typeof submission.response === "string" ? <p className="submitted-text">{submission.response}</p>
        : <CanvasItemDetails item={submission} />}
      {!submission.accepted && <p className="submitted-invitation">{submission.invitation}</p>}
    </> : <CanvasItemContent item={submission} />}
  </article>;
}
