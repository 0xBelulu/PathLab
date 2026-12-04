import { isDeepSeekFlash, readModelUsage } from "@/lib/model-usage";
import { holdModelBudget, settleModelBudget, settleModelBudgetStatement } from "../daily-budget";
import { environment } from "../environment";
import { ApiError, asRecord } from "../http";
import { isEventStream, readChatStream, type ChatStreamDelta } from "../llm-stream";
import { invalidUpstream, upstreamDetail, upstreamStatus } from "../upstream";
import { recordModelUsage, recordModelUsageStatement } from "../usage";
import { flashModelCost, modelUsageTime } from "./model-cost";

export type ModelSettings = { id?: string; key: string; model: string; endpoint: URL; profile: { modelTimeoutMs: number } };

export type ModelExchange = { output?: unknown; httpStatus?: number; finishReason?: string; requestedAt?: number; d1Queries?: number };

export type ModelRequestMessages = { timeout: string; streamTimeout: string; unreachable: string };

const defaultMessages: ModelRequestMessages = {
  timeout: "模型请求超时。",
  streamTimeout: "长时间没有收到模型输出，本次请求已超时。",
  unreachable: "服务端无法连接模型，请检查接入地址和网络。",
};

export type ModelRequestOptions = {
  billing?: { owner: string; id: string };
  timeoutMs?: number;
  reserveUnits?: number;
  messages?: Partial<ModelRequestMessages>;
  checkPayload?: (payload: Record<string, unknown>) => void;
  onText?: (delta: string, content: string) => void | Promise<void>;
  onProgress?: () => void;
  onDelta?: (delta: ChatStreamDelta) => void;
};

export async function requestModel(settings: ModelSettings, input: Record<string, unknown>,
  callerSignal: AbortSignal | undefined, exchange: ModelExchange, options: ModelRequestOptions = {}) {
  const { key, endpoint, profile } = settings;
  const { billing } = options;
  callerSignal?.throwIfAborted();
  const local = environment.getStore()?.localProviders;
  if (local && settings.id) {
    const result = await local.model(settings.id, input, billing?.id ?? crypto.randomUUID(), callerSignal);
    Object.assign(exchange, result);
    const payload = asRecord(exchange.output);
    if (!payload) throw invalidUpstream("LLM");
    options.checkPayload?.(payload);
    const choice = Array.isArray(payload.choices) ? asRecord(payload.choices[0]) : undefined;
    const message = asRecord(choice?.message);
    if (typeof message?.reasoning_content === "string") options.onDelta?.({ kind: "reasoning", text: message.reasoning_content });
    if (typeof message?.content === "string" && message.content) {
      options.onDelta?.({ kind: "answer" });
      await options.onText?.(message.content, message.content);
    }
    return exchange;
  }
  const requestedAt = Date.now();
  const hold = billing && isDeepSeekFlash(settings.model);
  let held = false;
  if (hold) {
    exchange.d1Queries = (exchange.d1Queries ?? 0) + 1;
    await holdModelBudget(billing.owner, billing.id, requestedAt, options.reserveUnits);
    held = true;
  }
  const messages = { ...defaultMessages, ...options.messages };
  const timeout = new AbortController();
  const deadline = callerSignal ? AbortSignal.any([callerSignal, timeout.signal]) : timeout.signal;
  const timeoutMs = options.timeoutMs ?? profile.modelTimeoutMs;
  // 长超时连接按 1 秒节流重置 timer，避免上万个流式 token 反复拆建定时器耗尽 CPU；短超时测试保持精确重置。
  const resetGapMs = timeoutMs >= 5000 ? 1000 : 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastResetAt = 0;
  const resetTimeout = (force = false) => {
    const now = resetGapMs ? Date.now() : 0;
    if (!force && resetGapMs && now - lastResetAt < resetGapMs) return;
    lastResetAt = now;
    clearTimeout(timer);
    timer = setTimeout(() => timeout.abort(), timeoutMs);
  };
  try {
    callerSignal?.throwIfAborted();
    resetTimeout(true);
    const body = JSON.stringify(input);
    exchange.requestedAt = requestedAt;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json",
        ...(Boolean(input.stream) && { Accept: "text/event-stream" }) },
      body,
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
    if (billing && (held || exchange.requestedAt !== undefined)) {
      const usage = readModelUsage(exchange.output);
      const { model } = settings;
      const cost = flashModelCost(model, modelUsageTime(exchange.output, requestedAt), usage);
      const settledUnits = exchange.requestedAt === undefined ? 0 : cost?.units;
      const db = environment.getStore()?.DB;
      const settle = held ? settleModelBudgetStatement(billing.id, settledUnits) : undefined;
      const record = exchange.requestedAt !== undefined && db
        ? recordModelUsageStatement(db, billing.owner, billing.id, model, requestedAt, usage, cost) : undefined;
      if (settle && record && db) {
        exchange.d1Queries = (exchange.d1Queries ?? 0) + 1;
        await db.batch([settle, record]).catch(async () => {
          // 合并批次偶发失败时各自退回单独重试，确保预算释放和统计独立。
          exchange.d1Queries = (exchange.d1Queries ?? 0) + 2;
          await Promise.all([
            settleModelBudget(billing.id, settledUnits)
              .catch((error) => console.error("model budget settlement failed", billing.id, error)),
            recordModelUsage(billing.owner, billing.id, model, requestedAt, usage, cost),
          ]);
        });
      } else {
        if (settle || record) exchange.d1Queries = (exchange.d1Queries ?? 0) + 1;
        await Promise.all([
          held && settleModelBudget(billing.id, settledUnits)
            .catch((error) => console.error("model budget settlement failed", billing.id, error)),
          exchange.requestedAt !== undefined && recordModelUsage(billing.owner, billing.id, model, requestedAt, usage, cost),
        ]);
      }
    }
  }
}
