import { consultationCommentLimit, consultationDraftLimit, consultationHistoryLimit, consultationMessageLimit,
  consultationQuoteCount, consultationQuoteLimit, consultationReplayBytes, consultationTimeoutMs,
  type ConsultationEvent, type ConsultationQuote, type ConsultationReplayTurn, type ConsultationRequest } from "@/lib/consultation";
import type { ModelMessage, ToolCall } from "@/lib/model-messages";
import { favoriteTargetPattern, type FavoriteTarget } from "@/lib/favorites";
import { agentQuestionCount, agentQuestionReplyExtra, agentQuestionTextLimit } from "@/lib/agent-questions";
import { readQuestionResponse } from "../agent/ask-user-question";
import { loadConsultationContext } from "../agent/consultation-context";
import { runConsultation } from "../agent/consultation";
import { serverEnvironment } from "../environment";
import { ApiError, asRecord, errorResponse, guard, ndjson, readJson, requiredText } from "../http";
import { limit } from "../rate-limit";
import { requireSession } from "../session";

function optionalText(value: unknown, max: number, label: string) {
  return value === undefined || value === "" ? undefined : requiredText(value, max, label);
}

function readQuotes(input: unknown): ConsultationQuote[] | undefined {
  if (input === undefined) return;
  if (!Array.isArray(input) || input.length > consultationQuoteCount) {
    throw new ApiError(400, "invalid_input", `每轮最多添加 ${consultationQuoteCount} 段引用。`);
  }
  return input.length ? input.map((value) => {
    const quote = asRecord(value);
    const source = quote?.source;
    const text = requiredText(quote?.text, consultationQuoteLimit, "引用");
    const comment = optionalText(quote?.comment, consultationCommentLimit, "评论");
    if (source === "draft" && typeof quote?.start === "number" && Number.isInteger(quote.start) &&
        quote.start >= 0 && quote.start + text.length <= consultationDraftLimit) {
      return { source, start: quote.start, text, comment };
    }
    if (typeof source === "string" && favoriteTargetPattern.test(source) && !source.startsWith("exploration:")) {
      return { source: source as FavoriteTarget, text, comment };
    }
    throw new ApiError(400, "invalid_input", "引用位置无效。");
  }) : undefined;
}

const invalidReplay = () => new ApiError(400, "invalid_input", "请教调用记录无效。");

function readToolCalls(value: unknown): ToolCall[] {
  if (!Array.isArray(value) || !value.length || value.length > 3) throw invalidReplay();
  const calls = value.map((item): ToolCall => {
    const call = asRecord(item);
    const fn = asRecord(call?.function);
    if (call?.type !== "function" || typeof call.id !== "string" || !call.id ||
        typeof fn?.name !== "string" || !fn.name || typeof fn.arguments !== "string") throw invalidReplay();
    return { id: call.id, type: "function", function: { name: fn.name, arguments: fn.arguments } };
  });
  if (new Set(calls.map(({ id }) => id)).size !== calls.length) throw invalidReplay();
  return calls;
}

function readReplay(value: unknown): ConsultationReplayTurn[] | undefined {
  if (value === undefined) return;
  if (!Array.isArray(value) || Buffer.byteLength(JSON.stringify(value)) > consultationReplayBytes) throw invalidReplay();
  return value.map((item) => {
    const turn = asRecord(item);
    if (typeof turn?.modelId !== "string" || !turn.modelId || turn.modelId.length > 64 ||
        !Array.isArray(turn.messages) || asRecord(turn.messages[0])?.role !== "user" ||
        (turn.sourceKey !== undefined && (typeof turn.sourceKey !== "string" || !/^[a-f0-9]{24}$/.test(turn.sourceKey)))) throw invalidReplay();
    const awaiting: string[] = [];
    const messages = turn.messages.map((item): ModelMessage => {
      const message = asRecord(item);
      if (awaiting.length) {
        if (message?.role !== "tool" || message.tool_call_id !== awaiting.shift() || typeof message.content !== "string") throw invalidReplay();
        return { role: "tool", tool_call_id: message.tool_call_id as string, content: message.content };
      }
      if (message?.role === "user" && typeof message.content === "string") return { role: "user", content: message.content };
      if (message?.role !== "assistant" || (message.content !== null && typeof message.content !== "string") ||
          (message.reasoning_content !== undefined && typeof message.reasoning_content !== "string")) throw invalidReplay();
      const toolCalls = message.tool_calls === undefined ? undefined : readToolCalls(message.tool_calls);
      if (!toolCalls && !message.content) throw invalidReplay();
      if (toolCalls) awaiting.push(...toolCalls.map(({ id }) => id));
      return { role: "assistant", content: message.content,
        ...(message.reasoning_content !== undefined && { reasoning_content: message.reasoning_content }), ...(toolCalls && { tool_calls: toolCalls }) };
    });
    if (awaiting.length || messages.length < 2 || messages.at(-1)?.role === "user") throw invalidReplay();
    return { modelId: turn.modelId, ...(turn.sourceKey && { sourceKey: turn.sourceKey }), messages };
  });
}

function readRequest(input: Record<string, unknown>): ConsultationRequest {
  const { action, history } = input;
  if (action !== "open" && action !== "chat" && action !== "draft") throw new ApiError(400, "invalid_input", "请选择请教操作。");
  if (!Array.isArray(history) || history.length > consultationHistoryLimit) throw new ApiError(400, "invalid_input", "请教对话记录无效。");
  const quotes = readQuotes(input.quotes);
  const maxMessage = consultationMessageLimit + (input.answers === undefined ? agentQuestionReplyExtra : 0);
  const response = action !== "chat" ? undefined : quotes && input.answers === undefined
    ? { text: optionalText(typeof input.message === "string" ? input.message.trim() : input.message, maxMessage, "消息") ?? "" }
    : readQuestionResponse(input.message, input.answers, maxMessage, "消息");
  const draft = input.draft === undefined ? "" : input.draft;
  const draftBase = input.draftBase;
  if (typeof draft !== "string" || draft.length > consultationDraftLimit ||
      (draftBase !== undefined && (typeof draftBase !== "string" || draftBase.length > consultationDraftLimit))) {
    throw new ApiError(400, "invalid_input", `草稿最多 ${consultationDraftLimit} 字。`);
  }
  return {
    conversationId: requiredText(input.conversationId, 64, "探索编号"),
    branchId: requiredText(input.branchId, 64, "消息版本"),
    cardId: requiredText(input.cardId, 100, "人物卡编号"),
    action, message: response?.text, answers: response?.answers, quotes,
    draft, draftBase, replay: readReplay(input.replay),
    modelId: optionalText(input.modelId, 64, "模型"),
    reasoningLevel: optionalText(input.reasoningLevel, 32, "思考强度"),
    history: history.map((value) => {
      const turn = asRecord(value);
      if (!turn) throw new ApiError(400, "invalid_input", "请教对话记录无效。");
      if (turn.questions !== undefined && (!Array.isArray(turn.questions) || turn.questions.length > agentQuestionCount)) {
        throw new ApiError(400, "invalid_input", "请教问题记录无效。");
      }
      const quotes = readQuotes(turn.quotes);
      const max = consultationMessageLimit + agentQuestionReplyExtra;
      return { message: quotes && turn.message === "" ? "" : requiredText(turn.message, max, "消息"), quotes,
        reply: optionalText(turn.reply, 900, "回复"), question: optionalText(turn.question, 350, "问题"),
        questions: turn.questions?.map((question) => requiredText(question, agentQuestionTextLimit, "问题")) };
    }),
  };
}

export function POST(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const input = readRequest(await readJson(request, 512 * 1024));
    limit(`consultation:${owner}`, 16, 60);
    const context = await loadConsultationContext(serverEnvironment().DB, owner, input);
    const cancelled = new AbortController();
    const connection = AbortSignal.any([request.signal, cancelled.signal]);
    const deadline = AbortSignal.timeout(consultationTimeoutMs - 5_000);
    const signal = AbortSignal.any([connection, deadline]);
    const encoder = new TextEncoder();
    const started = Date.now();
    return ndjson(new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (event?: ConsultationEvent) => {
          if (!connection.aborted) controller.enqueue(encoder.encode(event ? JSON.stringify(event) + "\n" : "\n"));
        };
        const keepalive = setInterval(() => emit(), 10_000);
        try {
          emit();
          await runConsultation(context, input, owner, signal, emit);
          emit({ type: "run.end", elapsedMs: Date.now() - started });
        } catch (error) {
          if (!connection.aborted) {
            const response = errorResponse(deadline.aborted ? new ApiError(504, "consultation_timeout", "请教草稿等待超时，请重试。") : error);
            const { error: detail } = await response.json() as { error: Extract<ConsultationEvent, { type: "run.error" }>["error"] };
            emit({ type: "run.error", error: detail, elapsedMs: Date.now() - started });
          }
        } finally {
          clearInterval(keepalive);
          if (!cancelled.signal.aborted) controller.close();
        }
      },
      cancel() { cancelled.abort(); },
    }));
  });
}
