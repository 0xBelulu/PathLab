import { agentQuestionAnswerLimit, agentQuestionCount, agentQuestionOptionCount, agentQuestionOptionLimit, agentQuestionTextLimit, askUserQuestionName,
  type AgentQuestion, type AgentQuestionAnswer, type AgentQuestionResponse } from "@/lib/agent-questions";
import { ApiError, asRecord, requiredText } from "../http";
import type { AgentTool } from "./agent-runtime";

const labelLimit = 16;
const introLimit = 240;

type QuestionGroup = { items: AgentQuestion[]; intro?: string };

export function askUserQuestion(prepare: (group: QuestionGroup) => QuestionGroup = (group) => group): AgentTool {
  return {
    label: "提问",
    definition: { type: "function", function: {
      name: askUserQuestionName,
      description: "一次提出一到三个关联问题。每题的 label 是短页签，question 是完整题干。只问能影响下一步的信息，用户可以答其中一部分。选项列出具体候选，界面会为每道选择题提供自填入口。",
      parameters: { type: "object", additionalProperties: false, required: ["items"], properties: {
        intro: { type: "string", maxLength: introLimit, description: "可选的一句对话正文，和题干分别显示。" },
        items: { type: "array", minItems: 1, maxItems: agentQuestionCount, items: {
          type: "object", additionalProperties: false, required: ["label", "question", "type"], properties: {
            label: { type: "string", maxLength: labelLimit },
            question: { type: "string", maxLength: agentQuestionTextLimit },
            type: { enum: ["single_choice", "multiple_choice", "text"] },
            options: { type: "array", minItems: 2, maxItems: agentQuestionOptionCount, items: { type: "string", maxLength: agentQuestionOptionLimit } },
          },
        } },
      } },
    } },
    execute(fields) {
      const { items, intro } = fields;
      if (!Array.isArray(items) || !items.length || items.length > agentQuestionCount) {
        throw new ApiError(400, "invalid_input", "请提供一到三个问题。");
      }
      const questions = items.map((value): AgentQuestion => {
        const item = asRecord(value);
        const label = requiredText(item?.label, labelLimit, "题签");
        const question = requiredText(item?.question, agentQuestionTextLimit, "问题");
        const type = item?.type;
        if (type === "text") return { label, question, type };
        if ((type !== "single_choice" && type !== "multiple_choice") || !Array.isArray(item?.options) ||
            item.options.length < 2 || item.options.length > agentQuestionOptionCount) {
          throw new ApiError(400, "invalid_input", "选择题需要两个到四个不同选项。");
        }
        const options = item.options.map((option) => requiredText(option, agentQuestionOptionLimit, "选项"));
        if (new Set(options).size !== options.length) throw new ApiError(400, "invalid_input", "各选项需要不同。");
        return { label, question, type, options };
      });
      if (new Set(questions.map(({ question }) => question)).size !== questions.length) {
        throw new ApiError(400, "invalid_input", "这组题需要各问一件不同的事。");
      }
      return prepare({ items: questions, ...(intro !== undefined && { intro: requiredText(intro, introLimit, "引导语") }) });
    },
    completesTurn: true,
  };
}

function readChoices(value: unknown, allowEmpty = false) {
  if (!Array.isArray(value) || (!allowEmpty && !value.length) || value.length > agentQuestionOptionCount) {
    throw new ApiError(400, "invalid_input", "请选择有效的回答。");
  }
  return [...new Set(value.map((option) => requiredText(option, agentQuestionOptionLimit, "回答")))];
}

export function readQuestionResponse(text: unknown, values: unknown, max: number, field: string): AgentQuestionResponse {
  const message = typeof text === "string" ? text.trim() : text;
  if (values === undefined) return { text: requiredText(message, max, field) };
  if (!Array.isArray(values) || !values.length || values.length > agentQuestionCount) {
    throw new ApiError(400, "invalid_input", "请选择一到三道题的回答。");
  }
  const answers = values.map((value): AgentQuestionAnswer => {
    const item = asRecord(value);
    const question = requiredText(item?.question, agentQuestionTextLimit, "问题");
    const answer = item?.answer;
    if (Array.isArray(answer)) return { question, answer: readChoices(answer) };
    const custom = asRecord(answer);
    if (custom) return { question, answer: {
      choices: readChoices(custom.choices, true), custom: requiredText(custom.custom, agentQuestionAnswerLimit, "自定义回答"),
    } };
    return { question, answer: requiredText(answer, agentQuestionAnswerLimit, "回答") };
  });
  if (new Set(answers.map(({ question }) => question)).size !== answers.length) {
    throw new ApiError(400, "invalid_input", "每道题只需提交一次回答。");
  }
  return { text: message === undefined || message === "" ? "" : requiredText(message, max, field), answers };
}
