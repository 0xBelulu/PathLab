export type QuestionKind =
  | { type: "text" }
  | { type: "single_choice" | "multiple_choice"; options: string[] };
export type UserQuestion = { id: string; question: string } & QuestionKind;
export type QuestionAnswer = string | string[] | { choices: string[]; custom: string } | null;
export type QuestionAnswers = Record<string, QuestionAnswer>;

export type CanvasLegacyQuestion = UserQuestion & { version: number; answer?: NonNullable<QuestionAnswer> };
export type CanvasQuestionGroup = {
  id: string;
  version: number;
  title?: string;
  items: UserQuestion[];
  answers?: Record<string, NonNullable<QuestionAnswer>>;
};
export type CanvasQuestion = CanvasLegacyQuestion | CanvasQuestionGroup;

export function isQuestionGroup(card: Pick<CanvasQuestionGroup, "items"> | Pick<CanvasLegacyQuestion, "question">): card is CanvasQuestionGroup {
  return "items" in card && Array.isArray(card.items);
}

export function questionItems(card: CanvasQuestion): UserQuestion[] {
  return isQuestionGroup(card) ? card.items : [card];
}

export function isQuestionAnswered(card: CanvasQuestion): boolean {
  return isQuestionGroup(card) ? card.answers !== undefined : card.answer !== undefined;
}

export function questionCardTitle(card: CanvasQuestion | Pick<CanvasQuestionGroup, "title" | "items"> | Pick<CanvasLegacyQuestion, "question">): string {
  if ("items" in card && Array.isArray(card.items)) {
    const title = card.title?.trim();
    return title || card.items[0]?.question || "补充几个前提";
  }
  return "question" in card ? card.question : "补充几个前提";
}

export function questionAnswerFor(card: CanvasQuestion, itemId: string): NonNullable<QuestionAnswer> | undefined {
  return isQuestionGroup(card) ? card.answers?.[itemId] : card.id === itemId ? card.answer : undefined;
}

export type ContinuationDirection = { id: string; label: string; hint?: string };
export type ContinuationResponse = string | { direction: Pick<ContinuationDirection, "id" | "label">; text?: string };

export type CanvasContinuationDisplay = {
  id: string;
  version: number;
  invitation: string;
  directions?: ContinuationDirection[];
  response?: ContinuationResponse;
};

export type CanvasContinuation = Omit<CanvasContinuationDisplay, "directions"> & (
  | { request: string; directions?: never }
  | { directions: (ContinuationDirection & { request: string })[]; request?: never }
);

export const continuationTextLimit = 500;

export function confirmsContinuation(message: string) {
  return /^(?:好(?:的)?(?:[，, ]*继续)?|继续|是)[。！!]*$/u.test(message.trim());
}

export type ThoughtBranch = { id: string; label: string; question?: string; children?: ThoughtBranch[] };

export const thoughtNoteLimit = 500;
export type ThoughtResponse = { choices: string[]; note?: string };
export type SubmittedThoughtBranch = { id: string; label: string; children?: SubmittedThoughtBranch[] };
export type CanvasThought = {
  id: string;
  version: number;
  title: string;
  intro: string;
  branches: ThoughtBranch[];
  response?: ThoughtResponse;
};

export function thoughtSelection(branches: ThoughtBranch[], selected: ReadonlySet<string>) {
  const choices: string[] = [];
  const paths: string[][] = [];
  function visit(branch: ThoughtBranch, parent: string[]): SubmittedThoughtBranch {
    choices.push(branch.id);
    const path = [...parent, branch.label];
    const children = branch.children?.filter(({ id }) => selected.has(id)).map((child) => visit(child, path));
    if (!children?.length) paths.push(path);
    return { id: branch.id, label: branch.label, ...(children?.length && { children }) };
  }
  const selectedBranches = branches.filter(({ id }) => selected.has(id)).map((branch) => visit(branch, []));
  return { choices, paths, branches: selectedBranches };
}

export type ExperimentInput = { id: string; label: string; initial: number } & (
  | { kind: "range"; min: number; max: number; step: number | "any"; unit?: string }
  | { kind: "choice"; options: { label: string; value: number }[] }
);

export const experimentOperations = ["sum", "difference", "product", "ratio", "min", "max"] as const;
export type ExperimentOutput = {
  id: string;
  label: string;
  unit?: string;
  operation: typeof experimentOperations[number];
  values: (string | number)[];
  meterMax?: number;
  feedback?: { atLeast: number; text: string }[];
};

export type CanvasExperiment = {
  id: string;
  version: number;
  title: string;
  description?: string;
  inputs: ExperimentInput[];
  outputs: ExperimentOutput[];
};

export type CanvasAction = { id: string; version: number } & (
  | { type: "answer"; answer?: QuestionAnswer; answers?: QuestionAnswers }
  | { type: "continue_exploration"; directionId?: string; text?: string }
  | ({ type: "respond_thought" } & ThoughtResponse)
  | { type: "share_experiment"; values: Record<string, number> }
);

export type CanvasAnswer = Pick<CanvasQuestion, "id" | "version"> & { answer: NonNullable<QuestionAnswer> };
export type CanvasActionBatch = { type: "submit_canvas"; actions: CanvasAction[]; message?: string };
export type CanvasActionRequest = CanvasAction | CanvasActionBatch
  | { type: "answer_questions"; answers: CanvasAnswer[]; message?: string };
export type QuestionGroupSubmissionItem = {
  id: string;
  question: string;
  questionType: UserQuestion["type"];
  answer?: NonNullable<QuestionAnswer>;
  skipped?: boolean;
};
export type QuestionGroupSubmission = {
  type: "question";
  id: string;
  version: number;
  title: string;
  items: QuestionGroupSubmissionItem[];
};
export type QuestionSubmission =
  | (CanvasAnswer & { type: "question"; question: string; questionType: UserQuestion["type"] })
  | QuestionGroupSubmission;

export function isQuestionGroupSubmission(
  submission: Pick<Extract<QuestionSubmission, { type: "question" }>, "id"> & Partial<QuestionGroupSubmission>,
): submission is QuestionGroupSubmission {
  return "items" in submission && Array.isArray(submission.items);
}

export type CanvasItemSubmission =
  | QuestionSubmission
  | ({ id: string; version: number } & (
    | { type: "thought"; title: string; branches: SubmittedThoughtBranch[]; note?: string }
    | { type: "continuation"; invitation: string; response: ContinuationResponse; accepted: boolean }
    | {
      type: "experiment";
      title: string;
      settings: { id: string; label: string; value: string }[];
      results: (Pick<ExperimentOutput, "id" | "label" | "unit" | "meterMax"> & { value: number | null; feedback?: string })[];
    }
  ));

export type CanvasSubmission = CanvasItemSubmission
  | { type: "questions"; answers: QuestionSubmission[]; message?: string }
  | { type: "batch"; items: CanvasItemSubmission[]; message?: string };

export function canvasItemTitle(item: CanvasItemSubmission) {
  if (item.type === "question") return isQuestionGroupSubmission(item) ? item.title : item.question;
  if (item.type === "continuation") return item.invitation;
  return item.title;
}

export type QuestionDraft = { choices: string[]; custom: string };
export const emptyQuestionDraft: QuestionDraft = { choices: [], custom: "" };

export function questionDraftKey(card: Pick<CanvasQuestion, "id" | "version">, itemId?: string) {
  const base = card.id + "@" + card.version;
  return itemId && itemId !== card.id ? `${base}:${itemId}` : base;
}

export function draftFromQuestionAnswer(question: QuestionKind, answer: NonNullable<QuestionAnswer>): QuestionDraft {
  const selectedOption = question.type === "single_choice" && typeof answer === "string" && question.options.includes(answer);
  return typeof answer === "string"
    ? selectedOption ? { choices: [answer], custom: "" } : { choices: [], custom: answer }
    : Array.isArray(answer) ? { choices: answer, custom: "" } : answer;
}

export function cardAnswersFromDrafts(card: CanvasQuestion, draftFor: (item: UserQuestion) => QuestionDraft) {
  const result: Record<string, NonNullable<QuestionAnswer>> = {};
  for (const item of questionItems(card)) {
    const answer = answerFromDraft(item, draftFor(item));
    if (answer != null) result[item.id] = answer;
  }
  return result;
}

export function sameQuestionValue(a: QuestionAnswer | undefined, b: QuestionAnswer | undefined): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function sameQuestionAnswers(
  a: Record<string, NonNullable<QuestionAnswer>> | undefined,
  b: Record<string, NonNullable<QuestionAnswer>> | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const aKeys = Object.keys(a).sort();
  const bKeys = Object.keys(b).sort();
  return aKeys.length === bKeys.length && aKeys.every((key, i) => key === bKeys[i] && sameQuestionValue(a[key], b[key]));
}

export function buildGroupQuestionSubmission(
  card: CanvasQuestionGroup,
  answers: Record<string, NonNullable<QuestionAnswer>>,
): QuestionGroupSubmission {
  return {
    type: "question",
    id: card.id,
    version: card.version,
    title: questionCardTitle(card),
    items: card.items.map((item) => {
      const answer = answers[item.id];
      return answer !== undefined
        ? { id: item.id, question: item.question, questionType: item.type, answer }
        : { id: item.id, question: item.question, questionType: item.type, skipped: true };
    }),
  };
}

export function answerFromDraft(question: UserQuestion, draft: QuestionDraft): QuestionAnswer | undefined {
  const custom = draft.custom.trim();
  if (question.type === "text") return custom || undefined;
  const choices = draft.choices.filter((choice) => question.options.includes(choice));
  if (custom) return { choices: question.type === "single_choice" ? [] : choices, custom };
  if (question.type === "single_choice") return choices[0] || undefined;
  return choices.length ? choices : undefined;
}

export function applyChoice(draft: QuestionDraft, type: UserQuestion["type"], option: string, checked?: boolean): QuestionDraft {
  if (checked === undefined) return { choices: [option], custom: "" };
  const choices = checked ? [...draft.choices, option] : draft.choices.filter((choice) => choice !== option);
  return { ...draft, choices };
}

export function applyCustom(draft: QuestionDraft, type: UserQuestion["type"], text: string): QuestionDraft {
  return { choices: type === "single_choice" && text.trim() ? [] : draft.choices, custom: text };
}

export function formatQuestionAnswer(answer: QuestionAnswer | undefined) {
  // 展示函数对旧记录的空值保持容错：custom 可能为空串，整体可能缺失。
  if (answer == null || typeof answer === "string") return typeof answer === "string" ? answer : "";
  return (Array.isArray(answer) ? answer : [...answer.choices, answer.custom]).filter(Boolean).join("、");
}

export function initialExperimentValues(experiment: CanvasExperiment) {
  return Object.fromEntries(experiment.inputs.map(({ id, initial }) => [id, initial]));
}

export function validExperimentValue(input: ExperimentInput, value: unknown): value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  if (input.kind === "choice") return input.options.some((option) => option.value === value);
  if (value < input.min || value > input.max) return false;
  if (input.step === "any") return true;
  const steps = (value - input.min) / input.step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

function calculate(operation: ExperimentOutput["operation"], values: number[]) {
  switch (operation) {
    case "sum": return values.reduce((total, value) => total + value, 0);
    case "difference": return values[0] - values[1];
    case "product": return values.reduce((total, value) => total * value, 1);
    case "ratio": return values[0] / values[1];
    case "min": return Math.min(...values);
    case "max": return Math.max(...values);
  }
}

export function evaluateExperiment(experiment: CanvasExperiment, inputs: Record<string, number>) {
  const computed = new Map<string, number | null>(Object.entries(inputs));
  return experiment.outputs.map((output) => {
    const operands = output.values.map((value) => typeof value === "number" ? value : computed.get(value));
    const result = operands.every((value): value is number => typeof value === "number")
      ? calculate(output.operation, operands) : NaN;
    const value = Number.isFinite(result) ? result : null;
    computed.set(output.id, value);
    const feedback = value === null ? undefined : output.feedback?.findLast(({ atLeast }) => value >= atLeast)?.text;
    return { output, value, feedback };
  });
}

const wholeExperimentNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });
const smallExperimentNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const tinyExperimentNumber = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 2 });
export function formatExperimentValue(value: number, unit?: string) {
  const abs = Math.abs(value);
  const formatter = abs >= 1 ? wholeExperimentNumber
    : abs === 0 || abs >= 0.01 ? smallExperimentNumber : tinyExperimentNumber;
  return [formatter.format(value), unit].filter(Boolean).join(" ");
}

export function experimentSubmission(experiment: CanvasExperiment, values: Record<string, number>): Extract<CanvasItemSubmission, { type: "experiment" }> {
  const settings = experiment.inputs.map((input) => ({
    id: input.id, label: input.label, value: input.kind === "choice"
      ? input.options.find((option) => option.value === values[input.id])!.label
      : formatExperimentValue(values[input.id], input.unit),
  }));
  const results = evaluateExperiment(experiment, values)
    .map(({ output: { id, label, unit, meterMax }, value, feedback }) => ({ id, label, unit, meterMax, value, feedback }));
  return { type: "experiment", id: experiment.id, version: experiment.version, title: experiment.title, settings, results };
}

export function continuationResponseText(response: ContinuationResponse) {
  if (typeof response === "string") return response;
  return response.text ? `${response.direction.label}\n补充：${response.text}` : response.direction.label;
}

export function continuationSubmission(continuation: CanvasContinuation, { directionId, text }: {
  directionId?: string; text?: string;
}) {
  const { id, version, invitation, request } = continuation;
  const base = { type: "continuation" as const, id, version, invitation };
  if (directionId !== undefined) {
    const directions = continuation.directions ?? [{ id, label: invitation, request }];
    const selected = directions.find((direction) => direction.id === directionId);
    if (selected?.request === undefined) return;
    const response = { direction: { id: selected.id, label: selected.label }, ...(text && { text }) };
    const message = text ? `${selected.request}\n补充：${text}` : selected.request;
    return { canvasSubmission: { ...base, response, accepted: true }, message };
  }
  if (request !== undefined && (text === undefined || confirmsContinuation(text))) {
    return { canvasSubmission: { ...base, response: request, accepted: true }, message: request };
  }
  if (text) return { canvasSubmission: { ...base, response: text, accepted: false }, message: text };
}
