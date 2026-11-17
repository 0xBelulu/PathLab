import { randomUUID } from "node:crypto";
import type { QuestionAnswers, UserQuestion } from "@/lib/research-document";
import { ApiError, asRecord, requiredText } from "../http";
import { editCanvasTool, readCanvasTool, rewriteCanvasTool, stableIdParameter } from "./canvas";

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
      description: "暂停研究并等待用户回答会实质改变后续研究的问题，建议一次 1–3 个。允许部分作答或跳过，答案 null 表示暂未回答。收到工具返回的答案和补充消息后继续研究。",
      parameters: {
        type: "object",
        properties: {
          nodeId: { ...stableIdParameter, description: "问题关联的现有节点 ID。可用 root，省略时优先使用当前焦点。" },
          questions: {
            type: "array", minItems: 1,
            items: {
              type: "object",
              properties: {
                id: { ...stableIdParameter, description: "稳定的问题 ID，可省略由系统生成。" },
                question: { type: "string", description: "让用户能直接作答的问题，建议 300 字以内。" },
                type: { type: "string", enum: ["single_choice", "multiple_choice", "text"] },
                options: {
                  type: "array", items: { type: "string" },
                  description: "单选和多选建议提供 2–6 个不同的选项，每个尽量控制在 120 字以内。文本题可省略此字段。",
                },
              },
              required: ["question"],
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
  if (!Array.isArray(input?.questions) || !input.questions.length) {
    throw new ApiError(400, "invalid_questions", "请提供非空的问题数组，建议一次 1–3 个问题。");
  }
  const questions: UserQuestion[] = [];
  const ids = new Set<string>();
  for (const value of input.questions) {
    const entry = asRecord(value);
    const question = typeof entry?.question === "string" ? entry.question.trim() : "";
    if (!question) continue;
    const candidate = typeof entry?.id === "string" ? entry.id.trim() : "";
    const id = /^[a-zA-Z0-9_-]{1,80}$/.test(candidate) && !ids.has(candidate) ? candidate : randomUUID();
    ids.add(id);
    const type = entry?.type;
    const options = Array.isArray(entry?.options)
      ? [...new Set(entry.options.filter((option): option is string => typeof option === "string").map((option) => option.trim()).filter(Boolean))] : [];
    questions.push(type === "text" || !options.length ? { id, question, type: "text" }
      : { id, question, type: type === "multiple_choice" ? type : "single_choice", options });
  }
  if (!questions.length) throw new ApiError(400, "invalid_questions", "没有可用的问题，请提供非空的 question 文本。");
  return questions;
}

export function validateQuestionAnswers(value: unknown, questions: UserQuestion[]): QuestionAnswers {
  const input = asRecord(value);
  if (!input) throw new ApiError(400, "invalid_answers", "请使用对象提交已知答案，空对象表示暂时跳过。");
  return Object.fromEntries(questions.map((question) => {
    const answer = Object.hasOwn(input, question.id) ? input[question.id] : undefined;
    if (answer == null || typeof answer === "string" && !answer.trim() || Array.isArray(answer) && !answer.length) return [question.id, null];
    if (question.type === "text") return [question.id, requiredText(answer, 500, "回答")];
    const { options } = question;
    if (typeof answer === "string") {
      const text = requiredText(answer, 500, "回答");
      return [question.id, options.includes(text) && question.type === "single_choice" ? text : { choices: [], custom: text }];
    }
    const mixed = asRecord(answer);
    const values = mixed ? mixed.choices ?? [] : answer;
    if (!Array.isArray(values) || !values.every((choice) => typeof choice === "string") ||
      mixed?.custom != null && typeof mixed.custom !== "string") {
      throw new ApiError(400, "invalid_answers", "选择题请提交选项数组或自己的文字回答。");
    }
    const choices = [...new Set(values.filter((choice) => options.includes(choice)))];
    const custom = [mixed?.custom, ...values.filter((choice) => !options.includes(choice))].filter(Boolean).join("、").trim();
    if (custom) return [question.id, { choices, custom: requiredText(custom, 500, "自定义回答") }];
    if (!choices.length) return [question.id, null];
    return [question.id, question.type === "single_choice" && choices.length === 1 ? choices[0] : choices];
  }));
}
