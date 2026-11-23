import { readModelUsage } from "@/lib/model-usage";
import { ApiError, asRecord } from "../http";
import { isEventStream, readChatStream, type ChatStreamDelta } from "../llm-stream";
import { invalidUpstream, upstreamDetail, upstreamStatus } from "../upstream";
import { recordModelUsage } from "../usage";
import { flashModelCost, modelUsageTime } from "./model-cost";

export type ModelSettings = { key: string; model: string; endpoint: URL; profile: { modelTimeoutMs: number } };

export type ModelExchange = { output?: unknown; httpStatus?: number; finishReason?: string };

export type ModelRequestMessages = { timeout: string; streamTimeout: string; unreachable: string };

const defaultMessages: ModelRequestMessages = {
  timeout: "模型请求超时。",
  streamTimeout: "长时间没有收到模型输出，本次请求已超时。",
  unreachable: "服务端无法连接模型，请检查接入地址和网络。",
};

export type ModelRequestOptions = {
  timeoutMs?: number;
  messages?: Partial<ModelRequestMessages>;
  checkPayload?: (payload: Record<string, unknown>) => void;
  onText?: (delta: string, content: string) => void | Promise<void>;
  onProgress?: () => void;
  onDelta?: (delta: ChatStreamDelta) => void;
};

export async function requestModel(settings: ModelSettings, input: Record<string, unknown>,
  callerSignal: AbortSignal | undefined, exchange: ModelExchange, options: ModelRequestOptions = {}) {
  const { key, endpoint, profile } = settings;
  const messages = { ...defaultMessages, ...options.messages };
  const timeout = new AbortController();
  const deadline = callerSignal ? AbortSignal.any([callerSignal, timeout.signal]) : timeout.signal;
  const timeoutMs = options.timeoutMs ?? profile.modelTimeoutMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const resetTimeout = () => {
    clearTimeout(timer);
    timer = setTimeout(() => timeout.abort(), timeoutMs);
  };
  try {
    resetTimeout();
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json",
        ...(Boolean(input.stream) && { Accept: "text/event-stream" }) },
      body: JSON.stringify(input),
      cache: "no-store",
      redirect: "manual",
      signal: deadline,
    });
    exchange.httpStatus = response.status;
    if (!response.ok) {
      const detail = await upstreamDetail(response);
      if (detail) console.error(`LLM responded ${response.status}: ${detail}`);
      throw upstreamStatus("LLM", response.status);
    }
    if (input.stream && isEventStream(response)) {
      exchange.output = await readChatStream(response, (payload) => {
        try {
          options.checkPayload?.(payload);
        } catch (error) {
          exchange.output = payload;
          throw error;
        }
      }, async (delta, content) => {
        deadline.throwIfAborted();
        await options.onText?.(delta, content);
      }, () => {
        resetTimeout();
        options.onProgress?.();
      }, options.onDelta);
    } else {
      exchange.output = await response.json();
    }
    deadline.throwIfAborted();
    const payload = asRecord(exchange.output);
    if (!payload) throw invalidUpstream("LLM");
    options.checkPayload?.(payload);
    const choices = payload.choices;
    const choice = Array.isArray(choices) ? asRecord(choices[0]) : undefined;
    if (typeof choice?.finish_reason === "string") exchange.finishReason = choice.finish_reason;
    return exchange;
  } catch (cause) {
    callerSignal?.throwIfAborted();
    if (cause instanceof ApiError) throw cause;
    if (timeout.signal.aborted) {
      throw new ApiError(504, "upstream_timeout", input.stream ? messages.streamTimeout : messages.timeout);
    }
    if (cause instanceof SyntaxError) throw invalidUpstream("LLM");
    throw new ApiError(502, "upstream_unreachable", messages.unreachable);
  } finally {
    clearTimeout(timer);
  }
}

export async function recordModelCall(owner: string, id: string, model: string, requestedAt: number, output: unknown) {
  try {
    const usage = readModelUsage(output);
    await recordModelUsage(owner, id, model, requestedAt, usage, flashModelCost(model, modelUsageTime(output, requestedAt), usage));
  } catch (error) {
    // 计费落库失败不应覆盖正常返回值或原始错误。
    console.error("model usage recording failed", error);
  }
}
