import { toolNames } from "@/lib/tool-names";
import { randomUUID } from "node:crypto";
import type { QuestionAnswers, UserQuestion } from "@/lib/canvas-interactions";
import { ApiError, asRecord, requiredText } from "../http";

export const searchTools = [
  { name: toolNames.searchZhihu, description: "在知乎找有明确处境、做法或后续的亲历。把话题变成来源里可能出现的场景和做法。例如想看一个人住以后怎么吃饭，可以搜「独居 周末备菜 一个人做饭 经历」。遇到困境或方法型问题，也主动找同时写清卡点和后来走法的亲历，比如用「后来怎么通了」「从…到…」的视角换搜索词。符合条件的文章或回答 ref 可绑定为人物卡的 sourceRef。" },
  { name: toolNames.searchWeb, description: "在全网查证公开事实、近期新闻、官方政策和学术或行业进展。优先找适用的官方公告、原始论文或其他权威来源，核对日期和适用范围。结果可用于事实核查和链接引用，不可绑定为人物卡的 sourceRef。" },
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
