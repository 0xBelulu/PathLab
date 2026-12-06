import { randomUUID } from "node:crypto";
import type { ReasoningOption } from "@/lib/model-options";
import { readModelUsage } from "@/lib/model-usage";
import type { ContextBytes, ProbeError, ProbeEvent } from "@/lib/probe-events";
import { ApiError, asRecord } from "../http";
import { checkCompletionError, type llmSettings } from "../llm";
import type { ChatStreamDelta } from "../llm-stream";
import { limit } from "../rate-limit";
import { invalidUpstream } from "../upstream";
import type { ModelMessage, ToolCall, ToolResult } from "./conversations";
import { deepSeekToolMarkup, deepSeekVisibleLength } from "./deepseek-calls";
import { requestModel, type ModelExchange } from "./model-call";
import { flashModelCost, modelUsageTime } from "./model-cost";
import { parseModelJson } from "./model-json";
import { modelStream, type PublishModelStream } from "./model-stream";

export type AgentLifecycleEvent = Extract<ProbeEvent, {
  type: "model.start" | "model.stream" | "model.finish" | "assistant.delta" | "tool.start" | "tool.finish";
}>;
export type AgentEmit = (event: AgentLifecycleEvent, mode?: true | "stream") => void | Promise<void>;
export type AssistantMessage = Extract<ModelMessage, { role: "assistant" }>;
export type AgentToolDefinition = {
  type: "function";
  function: { name: string; description?: string; parameters?: unknown };
};
type ToolChoice = "auto" | "none" | { type: "function"; function: { name: string } };
type ToolContext = { signal: AbortSignal; call: ToolCall };
export type AgentTool = {
  definition: AgentToolDefinition;
  label?: string;
  execute: (fields: Record<string, unknown>, context: ToolContext) => unknown | Promise<unknown>;
  completesTurn?: boolean | ((output: unknown) => boolean);
};
export type AgentRole = {
  id?: string;
  prompt: string;
  tools?: readonly AgentTool[];
  toolChoice?: ToolChoice;
  maxToolCalls?: number;
  validateReply?: (message: AssistantMessage) => void;
};

export function registerAgentTools(tools: readonly AgentTool[], unknownToolMessage = "模型请求了当前角色未注册的工具。请改用可用工具。") {
  const registry = new Map<string, AgentTool>();
  for (const tool of tools) {
    const name = tool.definition.function.name;
    if (registry.has(name)) throw new ApiError(500, "agent_config", "Agent 重复注册了工具。");
    registry.set(name, tool);
  }
  return {
    definitions: tools.map(({ definition }) => definition),
    get: (name: string) => registry.get(name),
    execute(fields: Record<string, unknown>, context: ToolContext) {
      const tool = registry.get(context.call.function.name);
      if (!tool) throw new ApiError(400, "unknown_tool", unknownToolMessage);
      return tool.execute(fields, context);
    },
  };
}

type Settings = ReturnType<typeof llmSettings>;
type ModelStart = Extract<AgentLifecycleEvent, { type: "model.start" }>;
type ModelFinish = Extract<AgentLifecycleEvent, { type: "model.finish" }>;
type ToolStart = Extract<AgentLifecycleEvent, { type: "tool.start" }>;
type ToolFinish = Extract<AgentLifecycleEvent, { type: "tool.finish" }>;

export const toolFormatCorrection = "上条回复中的工具调用未被处理。请使用正式工具调用重试。";

function describeError(error: unknown): ProbeError {
  return error instanceof ApiError ? { code: error.code, message: error.message }
    : { code: "internal_error", message: "调用未能完成。" };
}

function modelMessage(choice: Record<string, unknown> | undefined): AssistantMessage {
  const message = asRecord(choice?.message);
  if (!message || (message.content !== null && message.content !== undefined && typeof message.content !== "string")) {
    throw invalidUpstream("LLM");
  }
  const result: AssistantMessage = { role: "assistant", content: typeof message.content === "string" ? message.content : null };
  if (typeof message.reasoning_content === "string") result.reasoning_content = message.reasoning_content;
  if (message.tool_calls != null) {
    if (!Array.isArray(message.tool_calls) || message.tool_calls.length > 16) throw invalidUpstream("LLM");
    result.tool_calls = message.tool_calls.map((value): ToolCall => {
      const call = asRecord(value);
      const fn = asRecord(call?.function);
      if (call?.type !== "function" || typeof call.id !== "string" || !call.id ||
        typeof fn?.name !== "string" || !fn.name || typeof fn.arguments !== "string") throw invalidUpstream("LLM");
      return { id: call.id, type: "function", function: { name: fn.name, arguments: fn.arguments } };
    });
    if (new Set(result.tool_calls.map(({ id }) => id)).size !== result.tool_calls.length) throw invalidUpstream("LLM");
  }
  if (!result.tool_calls?.length && !result.content?.trim()) throw invalidUpstream("LLM");
  return result;
}

export function agentModelInput(settings: Settings, messages: ModelMessage[], { stream, reasoning, requestOptions,
  tools, toolChoice = "auto" }: {
  stream: boolean;
  reasoning?: ReasoningOption;
  requestOptions?: Record<string, unknown>;
  tools?: readonly AgentToolDefinition[];
  toolChoice?: ToolChoice;
}) {
  return {
    model: settings.model,
    messages,
    stream,
    ...settings.profile.requestOptions(reasoning?.id),
    ...requestOptions,
    ...(tools?.length && { tools, tool_choice: toolChoice }),
  };
}

export async function executeAgentModel(settings: Settings, input: Record<string, unknown>, emit: AgentEmit, signal: AbortSignal,
  { owner, reasoning, contextBytes, historyLength, onStart, onComplete, publishStream, onD1Queries, timeoutMs,
    archivedTools, canvasDrafts = false, streamReply = true, onDelta, validateMessage }: {
    owner?: string;
    reasoning?: ReasoningOption;
    contextBytes?: ContextBytes;
    historyLength?: number;
    onStart?: (event: ModelStart) => void | Promise<void>;
    onComplete?: (id: string, message: AssistantMessage) => void;
    publishStream?: PublishModelStream;
    onD1Queries?: (count: number) => void;
    timeoutMs?: number;
    archivedTools?: boolean;
    canvasDrafts?: boolean;
    streamReply?: boolean;
    onDelta?: (id: string, delta: ChatStreamDelta) => void;
    validateMessage?: (message: AssistantMessage) => void;
  } = {}) {
  limit("llm:all", 1000, 3600);
  const { model, profile } = settings;
  const hideToolMarkup = profile.recoverCanvasCalls;
  const id = randomUUID();
  const start = performance.now();
  const exchange: ModelExchange = {};
  const finishModel = async (error?: ProbeError) => {
    const usage = readModelUsage(exchange.output);
    const cache = usage && (usage.hit !== undefined || usage.miss !== undefined) ? { hit: usage.hit, miss: usage.miss } : undefined;
    const pricedAt = modelUsageTime(exchange.output, exchange.requestedAt ?? 0);
    const event: ModelFinish = { type: "model.finish", id, output: exchange.output, httpStatus: exchange.httpStatus,
      finishReason: exchange.finishReason, error,
      ...(cache && { cache }), ...(usage && { cost: flashModelCost(model, pricedAt, usage) ?? null }),
      durationMs: Math.round(performance.now() - start) };
    await emit(event);
  };
  let emittedChars = 0;
  const publishText = async (text: string, end = text.length, defer?: true) => {
    if (!streamReply || end <= emittedChars) return;
    await emit({ type: "assistant.delta", id, text: text.slice(emittedChars, end) }, defer);
    emittedChars = end;
  };
  const event: ModelStart = { type: "model.start", id, model, input, reasoning, contextBytes, historyLength, role: "main" };
  await (onStart ?? emit)(event);
  const live = input.stream && publishStream ? modelStream(id, publishStream, archivedTools, canvasDrafts) : undefined;
  const receiveMessage = async () => {
    signal.throwIfAborted();
    await requestModel(settings, input, signal, exchange, {
      billing: owner ? { owner, id } : undefined,
      checkPayload: checkCompletionError,
      onText: streamReply ? async (_, text) => {
        await publishText(text, hideToolMarkup ? deepSeekVisibleLength(text) : text.length);
      } : undefined,
      onDelta: onDelta ? (delta) => { live?.receive(delta); onDelta(id, delta); } : live?.receive,
      timeoutMs,
    });
    const payload = asRecord(exchange.output);
    if (!payload) throw invalidUpstream("LLM");
    const choices = payload.choices;
    const choice = Array.isArray(choices) ? asRecord(choices[0]) : undefined;
    const rawMessage = asRecord(choice?.message);
    const content = rawMessage?.content;
    const markup = hideToolMarkup && typeof content === "string" ? deepSeekToolMarkup(content) : undefined;
    const hasToolCalls = Array.isArray(rawMessage?.tool_calls) && rawMessage.tool_calls.length > 0;
    const truncated = exchange.finishReason === "length";
    if (markup && !hasToolCalls && !truncated) {
      throw new ApiError(502, "llm_tool_format", "模型把工具调用写成了正文，工具未执行。");
    }
    if (truncated) {
      const partial = markup?.prefix ?? content;
      if (typeof partial === "string" && partial.trim()) await publishText(partial);
      throw new ApiError(502, "llm_length", "模型达到生成或上下文长度上限，回答可能不完整。");
    }
    const message = modelMessage(markup ? { ...choice, message: { ...rawMessage, content: markup.prefix || null } } : choice);
    if (input.tool_choice === "none" && message.tool_calls?.length) {
      throw new ApiError(502, "tool_budget", "已达到本轮调用上限，模型未能结束调用并回答。");
    }
    validateMessage?.(message);
    return message;
  };
  try {
    const message = await receiveMessage().catch(async (cause: unknown) => {
      signal.throwIfAborted();
      const error = cause instanceof ApiError ? cause
        : new ApiError(502, "upstream_unreachable", "服务端无法连接模型，请检查接入地址和网络。");
      if (error.code !== "save_failed" && error.code !== "operation_interrupted") await finishModel(describeError(error));
      throw error;
    });
    signal.throwIfAborted();
    // 最终正文、已校验的模型消息及下一个阶段随 model.finish 一并提交。
    onComplete?.(id, message);
    if (message.content) await publishText(message.content, message.content.length, true);
    await finishModel();
    return { id, message };
  } finally {
    if (exchange.d1Queries) onD1Queries?.(exchange.d1Queries);
    live?.flush();
  }
}

function parseToolArguments(args: string): { fields: Record<string, unknown>; error?: never } | { error: ApiError; fields?: never } {
  try {
    const input = parseModelJson(args);
    const fields = asRecord(input);
    if (fields) return { fields };
    return { error: new ApiError(400, "invalid_tool_arguments", "工具参数需要是 JSON 对象。请按工具参数定义传入字段，再调用一次。") };
  } catch (cause) {
    const position = cause instanceof SyntaxError ? /\bposition (\d+)\b/.exec(cause.message)?.[1] : undefined;
    const location = position === undefined ? "" : "（在第 " + (Number(position) + 1) + " 个字符附近检测到问题）";
    return { error: new ApiError(400, "invalid_tool_json",
      "工具参数的 JSON 无法解析" + location + "。请检查逗号、括号和引号。正文里的英文双引号需要转义，也可以改用「」后重试。") };
  }
}

export function prepareAgentTool(call: ToolCall, modelId: string, label?: string) {
  const { name, arguments: args } = call.function;
  const parsed = parseToolArguments(args);
  const start: ToolStart = {
    type: "tool.start", id: randomUUID(), modelId, callId: call.id, name, ...(label && { label }), input: parsed.fields ?? args,
  };
  return { start, call, parsed };
}

export async function executeAgentTool(tool: ReturnType<typeof prepareAgentTool>, signal: AbortSignal, execute: AgentTool["execute"],
  startedAt = Date.now()) {
  signal.throwIfAborted();
  let output: unknown;
  let error: ProbeError | undefined;
  let content: string;
  try {
    if (tool.parsed.error) throw tool.parsed.error;
    output = await execute(tool.parsed.fields, { signal, call: tool.call });
    content = JSON.stringify(output ?? null);
    if (content === undefined) throw new ApiError(500, "invalid_tool_result", "工具返回了无法读取的结果。");
  } catch (cause) {
    signal.throwIfAborted();
    error = describeError(cause);
    content = JSON.stringify({ error });
  }
  const result: ToolResult = { role: "tool", tool_call_id: tool.call.id, content };
  const finish: ToolFinish = { type: "tool.finish", id: tool.start.id, ...(error ? { error } : { output }),
    durationMs: Math.max(0, Date.now() - startedAt) };
  return { result, finish };
}

type AgentToolBatch = { modelId: string; results: ToolResult[] };
type StepState<Batch extends AgentToolBatch> = { messages: ModelMessage[]; toolBatch?: Batch };

// 画布提供检查点和批次调度，其他角色可直接使用 runAgentTurn 的顺序工具批次。
export async function runAgentSteps<Batch extends AgentToolBatch, Outcome>(
  state: StepState<Batch>, signal: AbortSignal, { beforeStep, modelStep, toolStep, afterTools }: {
    beforeStep?: () => Promise<void>;
    modelStep: () => Promise<Outcome | undefined>;
    toolStep: (message: AssistantMessage & { tool_calls: ToolCall[] }, batch: Batch) => Promise<Outcome | undefined>;
    afterTools?: (message: AssistantMessage & { tool_calls: ToolCall[] }, batch: Batch) => Outcome | undefined;
  },
): Promise<{ message: AssistantMessage } | { outcome: Outcome }> {
  for (;;) {
    signal.throwIfAborted();
    const latest = state.messages.at(-1);
    if (latest?.role === "assistant" && !latest.tool_calls?.length) return { message: latest };
    if (beforeStep) await beforeStep();
    const batch = state.toolBatch;
    if (!batch) {
      const outcome = await modelStep();
      if (outcome !== undefined) return { outcome };
      continue;
    }
    if (latest?.role !== "assistant" || !latest.tool_calls?.length) throw new ApiError(500, "invalid_run", "工具调用状态不完整。");
    const message = latest as AssistantMessage & { tool_calls: ToolCall[] };
    const outcome = await toolStep(message, batch);
    const results = new Map(batch.results.map((result) => [result.tool_call_id, result]));
    state.messages.push(...message.tool_calls.map(({ id }) => {
      const result = results.get(id);
      if (!result) throw new ApiError(500, "invalid_run", "已保存的工具结果不完整。");
      return result;
    }));
    state.toolBatch = undefined;
    if (outcome !== undefined) return { outcome };
    const next = afterTools?.(message, batch);
    if (next !== undefined) return { outcome: next };
  }
}

type TerminalTool = { kind: "tool"; id: string; name: string; output: unknown };
type AgentTurnResult = { kind: "reply"; message: AssistantMessage } | TerminalTool;

function retryTransientModelError(error: ApiError) {
  if (error.code === "llm_tool_format") return toolFormatCorrection;
  if (["upstream_response", "upstream_timeout", "upstream_unreachable", "upstream_error"].includes(error.code)) return true;
}

export async function runAgentTurn({ role, settings, messages, owner, reasoning, signal, emit, publishStream,
  stream = Boolean(publishStream), timeoutMs, requestOptions, maxModelCalls = 3, retryModel, preserveRejectedReply,
  onDelta, onTurnMessages, streamReply = true }: {
  role: AgentRole;
  settings: Settings;
  messages: readonly ModelMessage[];
  owner?: string;
  reasoning?: ReasoningOption;
  signal: AbortSignal;
  emit: AgentEmit;
  publishStream?: PublishModelStream;
  stream?: boolean;
  timeoutMs?: number;
  requestOptions?: Record<string, unknown>;
  maxModelCalls?: number;
  retryModel?: (error: ApiError, failedAttempt: number) => string | boolean | undefined;
  preserveRejectedReply?: boolean;
  onDelta?: (id: string, delta: ChatStreamDelta) => void;
  onTurnMessages?: (messages: readonly ModelMessage[]) => void;
  streamReply?: boolean;
}): Promise<AgentTurnResult> {
  const tools = registerAgentTools(role.tools ?? []);
  const state: StepState<AgentToolBatch> = { messages: [{ role: "system", content: role.prompt }, ...messages] };
  const historyLength = messages.findLastIndex(({ role }) => role === "user");
  let attempt = 0;
  let retriedModel = false;
  const result = await runAgentSteps<AgentToolBatch, TerminalTool>(state, signal, {
    async modelStep() {
      if (attempt >= maxModelCalls) throw new ApiError(502, "model_budget", "已达到本轮模型调用上限，请重试。");
      attempt += 1;
      const input = agentModelInput(settings, [...state.messages], { stream, reasoning, requestOptions,
        tools: tools.definitions, toolChoice: role.toolChoice });
      let rejectedReply: AssistantMessage | undefined;
      try {
        await executeAgentModel(settings, input, emit, signal, {
          owner, reasoning, publishStream, timeoutMs, onDelta, streamReply,
          historyLength: historyLength >= 0 ? historyLength : undefined,
          validateMessage(message) {
            const calls = message.tool_calls?.length ?? 0;
            if (role.maxToolCalls !== undefined && calls > role.maxToolCalls) {
              throw new ApiError(502, "tool_batch_limit", `本轮最多同时调用 ${role.maxToolCalls} 个工具。请按要求重新生成。`);
            }
            if (!calls && role.validateReply) {
              try { role.validateReply(message); }
              catch (error) {
                if (preserveRejectedReply) rejectedReply = message;
                throw error;
              }
            }
          },
          onComplete(modelId, message) {
            state.messages.push(message);
            if (message.tool_calls?.length) state.toolBatch = { modelId, results: [] };
          },
        });
      } catch (error) {
        const correction = error instanceof ApiError && attempt < maxModelCalls
          ? retryModel?.(error, attempt) ?? (!retriedModel ? retryTransientModelError(error) : undefined) : undefined;
        if (!correction) throw error;
        retriedModel = true;
        if (typeof correction === "string") {
          if (rejectedReply) state.messages.push(rejectedReply);
          state.messages.push({ role: "user", content: correction });
        }
      }
      return undefined;
    },
    async toolStep(message, batch) {
      let terminal: TerminalTool | undefined;
      for (const call of message.tool_calls) {
        const name = call.function.name;
        const registration = tools.get(name);
        const tool = prepareAgentTool(call, batch.modelId, registration?.label);
        const startedAt = Date.now();
        await emit(tool.start);
        const { result, finish } = await executeAgentTool(tool, signal, tools.execute, startedAt);
        batch.results.push(result);
        await emit(finish);
        const completes = registration?.completesTurn;
        if (!finish.error && !terminal && (typeof completes === "function" ? completes(finish.output) : completes)) {
          terminal = { kind: "tool", id: finish.id, name, output: finish.output };
        }
      }
      return terminal;
    },
  });
  onTurnMessages?.(state.messages);
  return "outcome" in result ? result.outcome : { kind: "reply", message: result.message };
}
