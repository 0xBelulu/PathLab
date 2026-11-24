import { formatExperimentValue, type CanvasSubmission, type SubmittedThoughtBranch } from "@/lib/canvas-interactions";
import { Icon } from "@/components/ui/icons";

function ThoughtBranches({ branches }: { branches: SubmittedThoughtBranch[] }) {
  return <ul className="submitted-branches">
    {branches.map(({ id, label, children }) => <li key={id}>
      <span>{label}</span>
      {children && <ThoughtBranches branches={children} />}
    </li>)}
  </ul>;
}

function SubmittedAnswer({ answer, questionType }: Extract<CanvasSubmission, { type: "question" }>) {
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
  experiment: "实验结果",
  continuation: "回应继续邀请",
};

export function CanvasSubmissionCard({ submission }: { submission: CanvasSubmission }) {
  const { type } = submission;
  const label = type === "continuation" && submission.accepted ? "已接受继续邀请" : submissionLabels[type];
  return <article className="canvas-submission" data-kind={type} aria-label={label}>
    <span className="submitted-label">{label}</span>
    {type === "thought" && <>
      <h3>{submission.title}</h3>
      {submission.branches.length > 0 && <ThoughtBranches branches={submission.branches} />}
      {submission.note && <p className="submitted-text">{submission.note}</p>}
    </>}
    {type === "question" && <>
      <h3>{submission.question}</h3>
      <SubmittedAnswer {...submission} />
    </>}
    {type === "experiment" && <>
      <h3>{submission.title}</h3>
      <SubmittedExperiment {...submission} />
    </>}
    {type === "continuation" && <>
      <p className="submitted-text">{submission.response}</p>
      {!submission.accepted && <p className="submitted-invitation">{submission.invitation}</p>}
    </>}
  </article>;
}
