import { randomUUID } from "node:crypto";
import {
  evaluateExperiment, experimentOperations, experimentSubmission, formatExperimentValue, formatQuestionAnswer, initialExperimentValues,
  validExperimentValue, type CanvasExperiment, type CanvasItemSubmission, type CanvasQuestion, type CanvasSubmission, type ExperimentInput, type ExperimentOutput,
  type QuestionSubmission,
} from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";
import { ApiError, asRecord, requiredText } from "../http";
import { layoutRefSchema } from "./experience-layout";
import { parseQuestions, validateQuestionAnswers } from "./tools";
import { resolveThoughtResponse } from "./thoughts";
import { resolveContinuation } from "./continuations";

const string = { type: "string" };
const number = { type: "number" };
const maxControls = 8;
const controlId = /^[a-z][a-z0-9_]{0,31}$/;

export const questionEditSchema = {
  type: "object", additionalProperties: false,
  description: "新建时填写 question。修改未答问题时传 id 和要改的字段。用户提交答案时会在同一画布开启新一轮。",
  properties: {
    id: { ...string, description: "仅更新未答的问题时填写已保存的 ID。新建时省略，若需编排请用 ref。" },
    ref: layoutRefSchema,
    question: { ...string, maxLength: 300, description: "只问答案会改变下一步的事。比如用户要找周末能做的兼职，可以问「你周末最多能留几个小时？」" },
    type: { ...string, enum: ["text", "single_choice", "multiple_choice"],
      description: "可省略。已有选择题沿用原类型，其他情况有选项默认单选、无选项默认文字题。多选填 multiple_choice。" },
    options: { type: "array", maxItems: 6, items: { ...string, maxLength: 120 },
      description: "选择题提供 2–6 个不同选项。修改时省略则沿用原选项。文字题可省略。" },
  },
};

export const experimentEditSchema = {
  type: "object", additionalProperties: false,
  description: "用少量可调条件帮用户看清一个实际取舍，保持克制精简（通常 2–3 个输入、1–2 个核心输出），默认排在经历卡片下方。比如想试午休够不够去一趟图书馆，调午休时长和往返时间，只显示「能在馆里待多久」。午休 60 分钟、往返 35 分钟，就剩 25 分钟。新增时提供标题、输入和输出。修改时传已有 id 和变动字段，传入的 inputs 或 outputs 会整组替换。",
  properties: {
    id: { ...string, description: "仅修改实验时填写已保存的 ID。新建时省略，若需编排请用 ref。" },
    ref: layoutRefSchema,
    title: { ...string, maxLength: 60 },
    description: { ...string, maxLength: 280, description: "用一两句交代调什么、能看到什么，以及需要知道的数字假设。空字符串清除说明。" },
    inputs: { type: "array", minItems: 1, maxItems: maxControls, items: {
      type: "object", additionalProperties: false, required: ["id", "label", "kind", "initial"],
      properties: {
        id: { ...string, description: "供计算引用的小写英文 ID，允许数字和下划线。" },
        label: string, kind: { ...string, enum: ["range", "choice"] }, initial: number,
        min: number, max: number, step: { anyOf: [number, { ...string, enum: ["any"] }] }, unit: string,
        options: { type: "array", minItems: 2, maxItems: 6, items: {
          type: "object", additionalProperties: false, required: ["label", "value"], properties: { label: string, value: number },
        } },
      },
      description: "给用户少量熟悉的条件，用明确的单位和初始值。range 填 min、max 和符合日常颗粒度的 step（如小时用 0.5 或 1、分钟用 5 或 10、金额用 10 或 100），让 min、max、initial 按 step 对齐；只有确实需要任意小数时才传 \"any\"。choice 填 options，initial 为某个选项的数值。",
    } },
    outputs: { type: "array", minItems: 1, maxItems: maxControls,
      description: "每个结果回答一个不同的问题。同一个比例选一种好读的表示方式，每个结果用清楚的名称和单位；百分比输出优先用 0–100 数值搭配「%」单位，避免出现过细的小数。", items: {
      type: "object", additionalProperties: false, required: ["id", "label", "operation", "values"],
      properties: {
        id: string, label: string, unit: string,
        operation: { ...string, enum: experimentOperations },
        values: { type: "array", minItems: 1, maxItems: maxControls, items: { anyOf: [number, string] },
          description: "按顺序传数字常量、输入 ID 或前面输出的 ID。difference 和 ratio 恰好两个值，分别是相减和相除。" },
        meterMax: { ...number, description: "可选，正数，输出同时显示此量程的进度条。" },
        feedback: { type: "array", maxItems: 4, items: {
          type: "object", additionalProperties: false, required: ["atLeast", "text"],
          properties: { atLeast: number, text: string },
        }, description: "可选，显示不超过当前输出的最大阈值对应的说明。" },
      },
    } },
  },
};

export function saveCanvasQuestion(collection: ExperienceCollection, fields: Record<string, unknown>, path: string) {
  const existing = collection.questions?.find(({ id }) => id === fields.id);
  if (fields.id !== undefined && !existing) {
    throw new ApiError(404, "question_missing", "找不到该问题 ID。新建时省略 id，可用 ref 参与本次编排。");
  }
  if (existing?.answer !== undefined) throw new ApiError(409, "question_answered", "已提交的问答不能更改。");
  const question = fields.question === undefined && existing ? existing.question : requiredText(fields.question, 300, path + ".question");
  const existingChoice = existing && existing.type !== "text" ? existing : undefined;
  const options = fields.options === undefined ? existingChoice?.options : fields.options;
  const hasOptions = options !== undefined && !(Array.isArray(options) && options.length === 0);
  const defaultType = existingChoice?.type ?? (hasOptions ? "single_choice" : "text");
  const type = fields.type === undefined ? defaultType : fields.type;
  if (type !== "text" && type !== "single_choice" && type !== "multiple_choice") {
    throw new ApiError(400, "invalid_questions", `${path}.type 请指定 text、single_choice 或 multiple_choice。`);
  }
  if (type !== "text" && (!Array.isArray(options) || options.length < 2 || options.length > 6 ||
    options.some((option) => typeof option !== "string" || !option.trim() || option.trim().length > 120) ||
    new Set(options.map((option: string) => option.trim())).size !== options.length)) {
    throw new ApiError(400, "invalid_questions", `${path}.options 需要 2–6 个不重复的选项，每项 1–120 个字符。`);
  }
  const [parsed] = parseQuestions({ questions: [{ id: existing?.id, question, type, options }] });
  const next: CanvasQuestion = { ...parsed, version: (existing?.version ?? 0) + 1 };
  const changed = existing && [
    ...(existing.question !== next.question ? ["question"] : []),
    ...(existing.type !== next.type ? ["type"] : []),
    ...(JSON.stringify(existing.type === "text" ? undefined : existing.options) !==
      JSON.stringify(next.type === "text" ? undefined : next.options) ? ["options"] : []),
  ];
  if (existing && !changed?.length) return { question: existing, changed };
  collection.questions = existing ? collection.questions?.map((item) => item.id === existing.id ? next : item)
    : [...collection.questions ?? [], next];
  return { question: next, changed };
}

function invalidExperiment(message: string): never {
  throw new ApiError(400, "invalid_experiment", message);
}

function definition(value: unknown, keys: string[], label: string) {
  const object = asRecord(value);
  if (!object || Object.keys(object).some((key) => !keys.includes(key))) invalidExperiment(label + "格式无效，请使用工具定义中的字段。");
  return object;
}

function boundedNumber(value: unknown, label: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e9) {
    invalidExperiment(label + "需要是绝对值不超过 10 亿的有限数字。");
  }
  return value;
}

function boundedList(value: unknown, min: number, max: number, label: string) {
  if (!Array.isArray(value) || value.length < min || value.length > max) invalidExperiment(label + `需要有 ${min}–${max} 项。`);
  return value as unknown[];
}

function optionalText(value: unknown, max: number, label: string) {
  return value === undefined || value === "" ? undefined : requiredText(value, max, label);
}

export function parseExperiment(value: Record<string, unknown>, existing?: CanvasExperiment): CanvasExperiment {
  definition(value, ["id", "ref", "title", "description", "inputs", "outputs"], "实验");
  const source = { ...existing, ...value };
  const title = requiredText(source.title, 60, "实验标题");
  const description = optionalText(source.description, 280, "实验说明");
  const ids = new Set<string>();
  const useId = (id: unknown) => {
    if (typeof id !== "string" || !controlId.test(id) || ids.has(id)) {
      invalidExperiment("输入和输出必须使用不同的小写英文 ID，可包含数字和下划线。");
    }
    ids.add(id);
    return id;
  };
  const inputs = boundedList(source.inputs, 1, maxControls, "输入").map((raw): ExperimentInput => {
    const kind = asRecord(raw)?.kind;
    const fields = definition(raw, ["id", "label", "kind", "initial",
      ...(kind === "choice" ? ["options"] : ["min", "max", "step", "unit"])], "实验输入");
    const spec = { id: useId(fields.id), label: requiredText(fields.label, 48, "输入名称"),
      initial: boundedNumber(fields.initial, "初始值") };
    let input: ExperimentInput;
    if (kind === "range") {
      const min = boundedNumber(fields.min, "最小值"), max = boundedNumber(fields.max, "最大值");
      const step = fields.step === undefined || fields.step === "any" ? "any" : boundedNumber(fields.step, "步长");
      const unit = optionalText(fields.unit, 16, "单位");
      input = { ...spec, kind, min, max, step, ...(unit && { unit }) };
      if (max <= min) invalidExperiment(spec.label + "的最大值需要大于最小值。");
      if (step !== "any" && step < 0.0001) invalidExperiment(spec.label + "的步长需要至少为 0.0001。");
      if (!validExperimentValue(input, max) || !validExperimentValue(input, spec.initial)) {
        // Preserve the supplied scenario and range when they do not share a fixed step.
        input.step = "any";
      }
    } else if (kind === "choice") {
      const options = boundedList(fields.options, 2, 6, "选项").map((option) => {
        const { label, value } = definition(option, ["label", "value"], "选项");
        return { label: requiredText(label, 60, "选项名称"), value: boundedNumber(value, "选项值") };
      });
      if (new Set(options.map(({ value }) => value)).size !== options.length) invalidExperiment("同一输入中选项的值必须不同。");
      input = { ...spec, kind, options };
    } else invalidExperiment("输入 kind 需要是 range 或 choice。");
    if (!validExperimentValue(input, spec.initial)) invalidExperiment(spec.label + "的初始值不在输入范围内。");
    return input;
  });
  const outputs = boundedList(source.outputs, 1, maxControls, "输出").map((raw): ExperimentOutput => {
    const fields = definition(raw, ["id", "label", "unit", "operation", "values", "meterMax", "feedback"], "实验输出");
    const operation = experimentOperations.find((operator) => operator === fields.operation);
    if (!operation) invalidExperiment("请使用已支持的计算方式。");
    const binary = operation === "difference" || operation === "ratio";
    const values = boundedList(fields.values, binary ? 2 : 1, binary ? 2 : maxControls, "计算参数").map((operand) => {
      if (typeof operand !== "string") return boundedNumber(operand, "计算常量");
      if (!ids.has(operand)) invalidExperiment("找不到计算引用 " + operand.slice(0, 32) + "，请引用已有输入或前面的输出。");
      return operand;
    });
    const meterMax = fields.meterMax === undefined ? undefined : boundedNumber(fields.meterMax, "进度条量程");
    if (meterMax !== undefined && meterMax <= 0) invalidExperiment("进度条量程需要大于零。");
    const feedback = fields.feedback === undefined ? undefined : boundedList(fields.feedback, 0, 4, "反馈").map((entry) => {
      const { atLeast, text } = definition(entry, ["atLeast", "text"], "反馈");
      return { atLeast: boundedNumber(atLeast, "反馈阈值"), text: requiredText(text, 160, "反馈文字") };
    }).sort((a, b) => a.atLeast - b.atLeast);
    const unit = optionalText(fields.unit, 16, "单位");
    return { id: useId(fields.id), label: requiredText(fields.label, 48, "输出名称"), operation, values,
      ...(unit && { unit }), ...(meterMax && { meterMax }), ...(feedback?.length && { feedback }) };
  });
  const experiment = { id: existing?.id ?? randomUUID(), version: (existing?.version ?? 0) + 1,
    title, ...(description && { description }), inputs, outputs };
  if (evaluateExperiment(experiment, initialExperimentValues(experiment)).some(({ value }) => value === null)) {
    invalidExperiment("默认设置下有无法计算的输出，请检查除数。");
  }
  return experiment;
}

function invalidCanvasAction(): never {
  throw new ApiError(400, "invalid_canvas_action", "请在当前画布上提交回答、想法或实验结果。");
}

function resolveQuestionAnswer(collection: ExperienceCollection, action: Record<string, unknown> | undefined) {
  if (!action || typeof action.id !== "string" || !Number.isInteger(action.version)) invalidCanvasAction();
  const question = collection.questions?.find(({ id }) => id === action.id);
  if (!question || question.version !== action.version || question.answer !== undefined) {
    throw new ApiError(409, "question_stale", "问题已变化或已提交，请同步后检查暂存的回答。");
  }
  const answer = validateQuestionAnswers({ [question.id]: action.answer }, [question])[question.id];
  if (answer == null) throw new ApiError(400, "invalid_answers", "请先填写答案再提交。");
  const canvasSubmission: QuestionSubmission = {
    type: "question", id: question.id, version: question.version, question: question.question, questionType: question.type, answer,
  };
  const message = `画布问答｜${question.question}\n我的回答：${formatQuestionAnswer(answer)}`;
  return { canvasSubmission, message, apply: () => { question.answer = answer; } };
}

type ResolvedCanvasAction<T extends CanvasSubmission = CanvasSubmission> = {
  message: string;
  canvasSubmission: T;
  apply?: () => void;
  origin?: string;
};

function resolveCanvasItem(collection: ExperienceCollection, action: Record<string, unknown> | undefined): ResolvedCanvasAction<CanvasItemSubmission> {
  if (!action || typeof action.id !== "string" || !Number.isInteger(action.version)) invalidCanvasAction();
  if (action.type === "answer") return resolveQuestionAnswer(collection, action);
  if (action.type === "respond_thought") {
    const { thought, thoughtResponse, message, canvasSubmission } = resolveThoughtResponse(collection, action);
    return { message, canvasSubmission, apply: () => { thought.response = thoughtResponse; } };
  }
  if (action.type === "continue_exploration") {
    const { continuation, message, canvasSubmission } = resolveContinuation(collection, action);
    const origin = canvasSubmission.accepted ? undefined : "\n\n发起这条补充的画布邀请\n" + continuation.invitation;
    return { message, canvasSubmission, origin, apply: () => { continuation.response = canvasSubmission.response; } };
  }
  if (action.type !== "share_experiment") throw new ApiError(400, "invalid_canvas_action", "无法识别画布操作。");
  const experiment = collection.experiments?.find(({ id }) => id === action.id);
  if (!experiment || experiment.version !== action.version) {
    throw new ApiError(409, "experiment_stale", "实验已变化，请重新打开研究记录后再试。");
  }
  const values = asRecord(action.values);
  if (!values || Object.keys(values).length !== experiment.inputs.length) {
    throw new ApiError(400, "invalid_experiment_values", "请完整提交实验里的输入。");
  }
  const validated = experiment.inputs.map((input) => {
    const value = Object.hasOwn(values, input.id) ? values[input.id] : undefined;
    if (!validExperimentValue(input, value)) throw new ApiError(400, "invalid_experiment_values", input.label + "的值不在可选范围内。");
    return [input, value] as const;
  });
  const canvasSubmission = experimentSubmission(experiment, Object.fromEntries(validated.map(([input, value]) => [input.id, value])));
  const { settings, results } = canvasSubmission;
  const settingText = settings.map(({ label, value }) => `${label}：${value}`).join("；");
  const resultText = results.map(({ label, value, unit, feedback }) =>
    `${label}：${value === null ? "无法计算" : formatExperimentValue(value, unit)}${feedback ? `（${feedback}）` : ""}`).join("；");
  const message = [`分享实验｜${experiment.title}`, "我的设置：" + settingText, "实验结果：" + resultText].join("\n");
  return { message, canvasSubmission };
}

export function resolveCanvasAction(collection: ExperienceCollection | undefined, raw: unknown): ResolvedCanvasAction {
  const action = asRecord(raw);
  if (!collection || !action) invalidCanvasAction();
  const questionsOnly = action.type === "answer_questions";
  if (!questionsOnly && action.type !== "submit_canvas") return resolveCanvasItem(collection, action);

  const entries = questionsOnly ? action.answers : action.actions;
  if (!Array.isArray(entries) || !entries.length) {
    throw new ApiError(400, questionsOnly ? "invalid_answers" : "invalid_canvas_action", "请至少暂存一项画布内容。");
  }
  const resolved = entries.map((entry: unknown) => questionsOnly
    ? resolveQuestionAnswer(collection, asRecord(entry)) : resolveCanvasItem(collection, asRecord(entry)));
  const items = resolved.map(({ canvasSubmission }) => canvasSubmission);
  if (new Set(items.map(({ id }) => id)).size !== items.length) {
    throw new ApiError(400, questionsOnly ? "invalid_answers" : "invalid_canvas_action", "每张卡片只能提交一次。");
  }
  const text = action.message === undefined ? undefined : requiredText(action.message, 2_000, "补充消息");
  const sections = resolved.map(({ message, canvasSubmission }) => canvasSubmission.type === "continuation"
    ? `继续邀请｜${canvasSubmission.invitation}\n${canvasSubmission.accepted ? "接受邀请" : "我的想法"}：${message}` : message);
  if (text) sections.push(`补充消息｜${text}`);
  const notes = text ? { message: text } : {};
  const canvasSubmission: CanvasSubmission = questionsOnly
    ? { type: "questions", answers: items.filter((item) => item.type === "question"), ...notes }
    : { type: "batch", items, ...notes };
  const updates = resolved.flatMap(({ apply }) => apply ? [apply] : []);
  const apply = updates.length ? () => { updates.forEach((save) => save()); } : undefined;
  return { message: sections.join("\n\n"), canvasSubmission, apply };
}
