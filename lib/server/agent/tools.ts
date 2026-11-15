import "server-only";
import type { QuestionAnswers, UserQuestion } from "@/lib/research-document";
import { ApiError, asRecord, requiredText } from "../http";
import { editCanvasTool, readCanvasTool, rewriteCanvasTool, stableId, stableIdParameter } from "./canvas";

export const searchTools = [
  { name: "search_zhihu", description: "在知乎站内搜索问题、回答和文章，寻找真实经历和有来由的分歧。结果的 ref 可用来引用。"},
  { name: "search_web", description: "在全网搜索网页、案例和公开资料。结果的 ref 可用来引用。"},
].map((tool) => ({
  type: "function" as const,
  function: {
    ...tool,
    parameters: {
      type: "object",
      properties: { query: { type: "string", description: "搜索关键词。" } },
      required: ["query"],
      additionalProperties: false,
    },
  },
}));

export const researchTools = [
  readCanvasTool,
  editCanvasTool,
  rewriteCanvasTool,
  {
    type: "function" as const,
    function: {
      name: "ask_user_questions",
      description: "暂停研究并等待用户填写 1–3 个会实质改变后续研究的问题。收到工具返回的答案后继续研究。",
      parameters: {
        type: "object",
        properties: {
          nodeId: { ...stableIdParameter, description: "问题关联的现有节点 ID。可用 root，省略时优先使用当前焦点。" },
          questions: {
            type: "array", minItems: 1, maxItems: 3,
            items: {
              type: "object",
              properties: {
                id: stableIdParameter,
                question: { type: "string", description: "让用户能直接作答的问题，最多 300 字。" },
                type: { type: "string", enum: ["single_choice", "multiple_choice", "text"] },
                options: {
                  type: "array", items: { type: "string" }, minItems: 2, maxItems: 6,
                  description: "单选和多选必填，提供 2–6 个不同的选项，每个最多 120 字。文本题省略此字段。",
                },
              },
              required: ["id", "question", "type"],
              additionalProperties: false,
            },
          },
        },
        required: ["questions"],
        additionalProperties: false,
      },
    },
  },
];

export function parseQuestions(input: Record<string, unknown> | undefined): UserQuestion[] {
  if (!Array.isArray(input?.questions) || !input.questions.length || input.questions.length > 3) {
    throw new ApiError(400, "invalid_questions", "请提供 1–3 个问题。");
  }
  const questions = input.questions.map((value): UserQuestion => {
    const entry = asRecord(value);
    const id = stableId(entry?.id, "问题 ID");
    const question = requiredText(entry?.question, 300, "问题");
    const type = entry?.type;
    if (type === "text" && entry?.options === undefined) return { id, question, type };
    const inputOptions = entry?.options;
    if ((type !== "single_choice" && type !== "multiple_choice") || !Array.isArray(inputOptions)
      || inputOptions.length < 2 || inputOptions.length > 6) {
      throw new ApiError(400, "invalid_questions", "请选择有效的问题类型。选择题需有 2–6 个选项。");
    }
    const options = inputOptions.map((option) => requiredText(option, 120, "选项"));
    if (new Set(options).size !== options.length) throw new ApiError(400, "invalid_questions", "选项不能重复。");
    return { id, question, type, options };
  });
  if (new Set(questions.map(({ id }) => id)).size !== questions.length) {
    throw new ApiError(400, "invalid_questions", "同一次提问的问题 ID 必须各不相同。");
  }
  return questions;
}

export function validateQuestionAnswers(value: unknown, questions: UserQuestion[]): QuestionAnswers {
  const input = asRecord(value);
  if (!input || Object.keys(input).length !== questions.length) {
    throw new ApiError(400, "invalid_answers", "请回答当前所有问题。");
  }
  return Object.fromEntries(questions.map((question) => {
    const answer = Object.hasOwn(input, question.id) ? input[question.id] : undefined;
    if (question.type === "text") return [question.id, requiredText(answer, 500, "回答")];
    const { options } = question;
    const mixed = asRecord(answer);
    const choices = mixed ? mixed.choices : answer;
    const validChoices = Array.isArray(choices) && choices.length <= options.length &&
      new Set(choices).size === choices.length && choices.every((choice) => options.includes(choice));
    if (mixed && validChoices && (question.type === "multiple_choice" || choices.length === 0)) {
      const custom = requiredText(mixed.custom, 500, "自定义回答");
      return [question.id, { choices, custom }];
    }
    if (question.type === "single_choice" && typeof answer === "string" && options.includes(answer)) {
      return [question.id, answer];
    }
    if (question.type === "multiple_choice" && validChoices && choices.length > 0) return [question.id, choices];
    throw new ApiError(400, "invalid_answers", "请选择题目提供的选项，或填写自己的回答。");
  }));
}
