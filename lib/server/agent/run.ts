import { archivedContinuationTool, recordedToolName, toolNames } from "@/lib/tool-names";
import { randomUUID } from "node:crypto";
import { readModelUsage } from "@/lib/model-usage";
import type { ContextBytes, ProbeError, ProbeEvent } from "@/lib/probe-events";
import { ApiError, asRecord, requiredText } from "../http";
import { checkCompletionError, type llmSettings } from "../llm";
import { limit } from "../rate-limit";
import { invalidUpstream } from "../upstream";
import { search } from "../zhihu";
import { summarize, type ActiveRun, type Conversation, type ModelMessage, type ToolCall, type ToolResult } from "./conversations";
import { conversationHistory } from "./conversation-history";
import { parseModelJson } from "./model-json";
import { flashModelCost, modelUsageTime } from "./model-cost";
import { requestModel, type ModelExchange } from "./model-call";
import { modelStream, type PublishModelStream } from "./model-stream";
import { deepSeekVisibleLength, deepSeekToolMarkup } from "./deepseek-calls";
import { registerSources } from "./sources";
import { callExperienceTool, canvasCheckpoint, experiencesPrompt, experienceTools, isCanvasCheckpoint, restoreCanvasTool } from "./experiences";

const modelBudget = 20;
const maxHandoffs = 40;
const sliceLimits = { modelCalls: 2, chars: 12_000, contextBytes: 96 * 1024 };

type Emit = (event: ProbeEvent, mode?: true | "stream") => void | Promise<void>;
type ModelStart = Extract<ProbeEvent, { type: "model.start" }>;
type AssistantMessage = Extract<ModelMessage, { role: "assistant" }>;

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

const serializedBytes = new WeakMap<object, number>();
const beijingDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
});
let cachedSystem: { date: string; message: ModelMessage } | undefined;

function experiencesSystemMessage() {
  const date = beijingDate.format(Date.now());
  if (cachedSystem?.date !== date) {
    cachedSystem = { date, message: { role: "system", content: `${experiencesPrompt}\n当前北京时间日期：${date}` } };
  }
  return cachedSystem.message;
}

function jsonBytes(value: unknown) {
  if (value && typeof value === "object") {
    const cached = serializedBytes.get(value);
    if (cached !== undefined) return cached;
    const size = Buffer.byteLength(JSON.stringify(value), "utf8");
    serializedBytes.set(value, size);
    return size;
  }
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

function measureContext(input: { messages: ModelMessage[]; tools?: unknown },
  historyLength: number, userTextLength: number | undefined): ContextBytes {
  const messageBytes = (messages: ModelMessage[]) =>
    messages.reduce((total, message) => total + jsonBytes(message), 0);
  const userIndex = 1 + historyLength;
  const user = input.messages[userIndex] ?? { role: "user" as const, content: "" };
  // Charge the message wrapper and string quotes to the user, and the escaped suffix to the workbench.
  const suffix = user.role === "user" && userTextLength !== undefined
    ? jsonBytes(user.content.slice(userTextLength)) - 2 : 0;
  const exchange = input.messages.slice(userIndex + 1);
  // Standalone canvas checkpoints are runtime state, not part of the tool exchange.
  const checkpointBytes = messageBytes(exchange.filter((message) => isCanvasCheckpoint(message.content)));
  return {
    system: jsonBytes(input.messages[0]),
    history: messageBytes(input.messages.slice(1, userIndex)),
    user: jsonBytes(user) - suffix,
    workbench: suffix + checkpointBytes,
    exchange: messageBytes(exchange) - checkpointBytes,
    tools: input.tools === undefined ? 0 : jsonBytes(input.tools),
  };
}

function normalizeToolCalls(message: ModelMessage): ModelMessage {
  if (message.role !== "assistant" || !message.tool_calls?.some(({ function: { name } }) => recordedToolName(name) !== name)) return message;
  return { ...message, tool_calls: message.tool_calls.map((call) => {
    const { name } = call.function;
    const canonical = recordedToolName(name);
    return canonical === name ? call : { ...call, function: { ...call.function, name: canonical } };
  }) };
}

export async function callModel(settings: ReturnType<typeof llmSettings>, messages: ModelMessage[],
  run: Pick<ActiveRun, "modelCalls" | "reasoning" | "userTextLength">, emit: Emit, signal: AbortSignal,
  { owner, historyLength, retry, archivedTools, onStart, onComplete, publishStream, onD1Queries }: {
    owner?: string; historyLength?: number; retry?: ModelStart; onStart?: (event: ModelStart) => Promise<void>;
    archivedTools?: boolean;
    onComplete?: (id: string, message: AssistantMessage) => void; publishStream?: PublishModelStream;
    onD1Queries?: (count: number) => void;
  } = {}) {
  limit("llm:all", 1000, 3600);
  const { model, profile } = settings;
  const { reasoning } = run;
  const hideToolMarkup = profile.recoverCanvasCalls;
  const fresh = retry ? undefined : {
    model,
    // Fresh requests use the current registry. Pending requests are retried with their saved input.
    messages: messages.map(normalizeToolCalls),
    stream: profile.streamProbe ?? false,
    ...profile.requestOptions(reasoning?.id),
    tools: experienceTools,
    tool_choice: run.modelCalls < modelBudget ? "auto" : "none",
  };
  const input = fresh ?? asRecord(retry?.input);
  if (!input) throw new ApiError(500, "invalid_run", "已保存的模型请求不完整。");
  const id = randomUUID();
  const start = performance.now();
  const exchange: ModelExchange = {};
  const finishModel = async (error?: ProbeError) => {
    const usage = readModelUsage(exchange.output);
    const cache = usage && (usage.hit !== undefined || usage.miss !== undefined) ? { hit: usage.hit, miss: usage.miss } : undefined;
    const pricedAt = modelUsageTime(exchange.output, exchange.requestedAt ?? 0);
    await emit({ type: "model.finish", id, output: exchange.output, httpStatus: exchange.httpStatus,
      finishReason: exchange.finishReason, error,
      ...(cache && { cache }), ...(usage && { cost: flashModelCost(model, pricedAt, usage) ?? null }),
      durationMs: Math.round(performance.now() - start) });
  };
  let emittedChars = 0;
  const publishText = async (text: string, end = text.length, defer?: true) => {
    if (end <= emittedChars) return;
    await emit({ type: "assistant.delta", id, text: text.slice(emittedChars, end) }, defer);
    emittedChars = end;
  };
  const contextBytes = fresh && historyLength !== undefined ? measureContext(fresh, historyLength, run.userTextLength) : retry?.contextBytes;
  const event: ModelStart = { type: "model.start", id, model, input, reasoning, contextBytes,
    historyLength: retry?.historyLength ?? historyLength, role: "main" };
  if (onStart) await onStart(event);
  else await emit(event);
  const live = input.stream && publishStream ? modelStream(id, publishStream, archivedTools) : undefined;
  const receiveMessage = async () => {
    signal.throwIfAborted();
    await requestModel(settings, input, signal, exchange, {
      billing: owner ? { owner, id } : undefined,
      checkPayload: (payload) => checkCompletionError(payload),
      onText: async (_, text) => {
        await publishText(text, hideToolMarkup ? deepSeekVisibleLength(text) : text.length);
      },
      onDelta: live?.receive,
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
    // Commit the final text, validated assistant message and next phase with model.finish.
    onComplete?.(id, message);
    if (message.content) await publishText(message.content, message.content.length, true);
    await finishModel();
    return { id, message };
  } finally {
    if (exchange.d1Queries) onD1Queries?.(exchange.d1Queries);
    live?.flush();
  }
}
function searchScope(name: string) {
  if (name === toolNames.searchZhihu) return "zhihu";
  if (name === toolNames.searchWeb) return "web";
}

function toolResult(callId: string, output: unknown): ToolResult {
  return { role: "tool", tool_call_id: callId, content: JSON.stringify(output) };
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

async function callTool(call: ToolCall, batch: NonNullable<ActiveRun["toolBatch"]>, conversation: Conversation, run: ActiveRun,
  emit: Emit, signal: AbortSignal) {
  signal.throwIfAborted();
  const { name, arguments: args } = call.function;
  const parsed = parseToolArguments(args);
  const id = randomUUID();
  const startedAt = Date.now();
  await emit({ type: "tool.start", id, modelId: batch.modelId, callId: call.id, name, input: parsed.fields ?? args });
  let output: unknown;
  let error: ProbeError | undefined;
  try {
    signal.throwIfAborted();
    if (parsed.error) throw parsed.error;
    const { fields } = parsed;
    const scope = searchScope(name);
    if (scope) {
      const query = requiredText(fields?.query, 200, "查询词");
      const results = await search(scope, query, 8, { signal });
      signal.throwIfAborted();
      output = registerSources(conversation.sources, results);
    } else {
      output = batch.canvasToolVersion === undefined ? restoreCanvasTool(name, conversation, fields, run)
        : callExperienceTool(name, conversation, fields, run, false, batch.canvasToolVersion);
    }
  } catch (cause) {
    signal.throwIfAborted();
    error = describeError(cause);
  }
  // Save the tool result in the same D1 batch as its receipt and any changed sources or canvas.
  const result = toolResult(call.id, error ? { error } : output);
  batch.results.push(result);
  await emit({ type: "tool.finish", id, ...(error ? { error } : { output }), durationMs: Math.max(0, Date.now() - startedAt) });
}

async function runSearchBatch(calls: ToolCall[], batch: NonNullable<ActiveRun["toolBatch"]>, conversation: Conversation,
  emit: Emit, signal: AbortSignal) {
  signal.throwIfAborted();
  const prepared = calls.map((call) => ({
    call,
    parsed: parseToolArguments(call.function.arguments),
    id: randomUUID(),
  }));
  for (let index = 0; index < prepared.length; index++) {
    const { call, parsed, id } = prepared[index];
    await emit({
      type: "tool.start", id, modelId: batch.modelId, callId: call.id,
      name: call.function.name, input: parsed.fields ?? call.function.arguments,
    }, index < prepared.length - 1 ? true : undefined);
  }
  let remaining = prepared.length;
  const searches = await Promise.allSettled(prepared.map(async ({ call, parsed, id }) => {
    signal.throwIfAborted();
    const startedAt = Date.now();
    let output: unknown;
    let error: ProbeError | undefined;
    try {
      if (parsed.error) throw parsed.error;
      const scope = searchScope(call.function.name)!;
      const query = requiredText(parsed.fields?.query, 200, "查询词");
      const results = await search(scope, query, 8, { signal });
      signal.throwIfAborted();
      output = registerSources(conversation.sources, results);
    } catch (cause) {
      signal.throwIfAborted();
      error = describeError(cause);
    }
    const result = toolResult(call.id, error ? { error } : output);
    batch.results.push(result);
    const last = --remaining === 0;
    await emit({
      type: "tool.finish", id, ...(error ? { error } : { output }), durationMs: Math.max(0, Date.now() - startedAt),
    }, last ? undefined : "stream");
  }));
  for (const result of searches) if (result.status === "rejected") throw result.reason;
}

async function runToolBatch(calls: ToolCall[], batch: NonNullable<ActiveRun["toolBatch"]>, conversation: Conversation,
  run: ActiveRun, emit: Emit, signal: AbortSignal) {
  const completed = new Set(batch.results.map((result) => result.tool_call_id));
  for (let index = 0; index < calls.length;) {
    const call = calls[index++];
    if (searchScope(call.function.name)) {
      // Keep parallel searches ordered around canvas writes, batching start/end saves while streaming each completion.
      const start = index - 1;
      while (index < calls.length && searchScope(calls[index].function.name)) index += 1;
      const pendingCalls = calls.slice(start, index).filter(({ id }) => !completed.has(id));
      if (pendingCalls.length) await runSearchBatch(pendingCalls, batch, conversation, emit, signal);
      continue;
    }
    if (completed.has(call.id)) continue;
    const revision = conversation.experiences.revision;
    await callTool(call, batch, conversation, run, emit, signal);
    if (conversation.experiences.revision !== revision) {
      await emit({ type: "experiences.update", experiences: conversation.experiences, conversation: summarize(conversation) });
    }
  }
  const results = new Map(batch.results.map((result) => [result.tool_call_id, result]));
  run.messages.push(...calls.map(({ id }) => {
    const result = results.get(id);
    if (!result) throw new ApiError(500, "invalid_run", "已保存的工具结果不完整。");
    return result;
  }));
  run.toolBatch = undefined;
}

function previousModelMessages(conversation: Conversation, settings: ReturnType<typeof llmSettings>) {
  return settings.profile.previousMessages(conversationHistory(conversation).flatMap((turn) => {
    // Tool exchanges and reasoning stay with the model that produced them.
    const origin = turn.modelId;
    if (origin === settings.id) return turn.messages;
    // Other models keep user text and final answers. Only the last canvas checkpoint is still useful state.
    const lastCheckpoint = turn.messages.findLast((message) => isCanvasCheckpoint(message.content));
    return turn.messages.flatMap((message): ModelMessage[] => {
      if (message.role === "user") {
        return isCanvasCheckpoint(message.content) && message !== lastCheckpoint ? [] : [message];
      }
      if (message.role === "assistant" && !message.tool_calls?.length && message.content) {
        return [{ role: "assistant", content: message.content }];
      }
      return [];
    });
  }));
}

function writesCanvas(message: AssistantMessage, archived: boolean) {
  return message.tool_calls?.some(({ function: { name } }) => name === toolNames.editCanvas ||
    (archived && (name === archivedContinuationTool || recordedToolName(name) === toolNames.editCanvas)));
}

function modelOutputChars(message: AssistantMessage) {
  let chars = (message.content?.length ?? 0) + (message.reasoning_content?.length ?? 0);
  for (const { function: call } of message.tool_calls ?? []) chars += call.arguments.length;
  return chars;
}

export async function runProbe(conversation: Conversation, run: ActiveRun, settings: ReturnType<typeof llmSettings>,
  emit: Emit, signal: AbortSignal, active: () => Promise<void>, publishStream?: PublishModelStream,
  onD1Queries?: (count: number) => void, limits = sliceLimits): Promise<"handoff" | void> {
  const archive = conversation.history.at(-1)!;
  let previous: ModelMessage[] | undefined;
  let modelCalls = 0;
  let chars = 0;
  let contextBytes = 0;
  const largeSlice = () => chars >= limits.chars || contextBytes >= limits.contextBytes;
  const handoff = () => {
    if ((run.handoffs ?? 0) >= maxHandoffs) {
      throw new ApiError(502, "handoff_budget", "已达到本轮接力上限，请发起新的追问。");
    }
    return "handoff" as const;
  };
  for (;;) {
    signal.throwIfAborted();
    const latest = run.messages.at(-1);
    if (latest?.role === "assistant" && !latest.tool_calls?.length) break;
    await active();
    if (run.toolBatch) {
      if (latest?.role !== "assistant" || !latest.tool_calls?.length) {
        throw new ApiError(500, "invalid_run", "工具调用状态不完整。");
      }
      const batch = run.toolBatch;
      await runToolBatch(latest.tool_calls, batch, conversation, run, emit, signal);
      // 工具结果将进入下一次模型请求，先计入本片的载荷，再决定是否接力。
      for (const result of batch.results) contextBytes += Buffer.byteLength(result.content, "utf8");
      // 若本片从工具批次开始，将恢复的工具参数计入工作量。
      if (!modelCalls) {
        for (const { function: call } of latest.tool_calls) chars += call.arguments.length;
      }
      // 画布写入和下一次完整模型请求各用一片，避免同一次调用同时承担两份序列化开销。
      if (modelCalls >= limits.modelCalls || largeSlice() || writesCanvas(latest, batch.canvasToolVersion === undefined)) return handoff();
      continue;
    }
    const pendingId = run.pendingModelId;
    const retry = pendingId ? archive.events.findLast((event): event is ModelStart => event.type === "model.start" && event.id === pendingId) : undefined;
    if (pendingId && !retry) throw new ApiError(500, "invalid_run", "找不到已保存的模型请求。");
    // 画布检查点只追加、不改写：工具批次推进 revision 后补一份最新索引，
    // 之前的搜索结果、工具回执和推理保持字节稳定，下一次调用可以直接复用前缀。
    if (!retry && (run.canvasRevision !== conversation.experiences.revision || run.canvasTitle !== conversation.title)) {
      run.messages.push({ role: "user", content: canvasCheckpoint(conversation.experiences, conversation.title) });
      run.canvasRevision = conversation.experiences.revision;
      run.canvasTitle = conversation.title;
    }
    previous ??= previousModelMessages(conversation, settings);
    const messages = [experiencesSystemMessage(), ...previous, ...run.messages];
    const archivedTools = retry !== undefined && run.pendingCanvasToolId !== retry.id;
    if (!retry) run.modelCalls += 1;
    modelCalls += 1;
    try {
      const { message } = await callModel(settings, messages, run, emit, signal, {
        owner: conversation.session, historyLength: previous.length, retry, archivedTools, publishStream, onD1Queries,
        onStart: async (event) => {
          if (event.contextBytes) {
            const { system, history, user, workbench, exchange, tools } = event.contextBytes;
            contextBytes += system + history + user + workbench + exchange + tools;
          }
          run.pendingModelId = event.id;
          // 随请求保存契约，确保部分重试及部署前的批次按原写入规则执行。
          run.pendingCanvasToolId = archivedTools ? undefined : event.id;
          await emit(event);
        },
        onComplete: (id, message) => {
          run.pendingModelId = undefined;
          run.pendingCanvasToolId = undefined;
          run.retriedToolFormat = undefined;
          run.messages.push(message);
          if (message.tool_calls?.length) run.toolBatch = { modelId: id, results: [], ...(!archivedTools && { canvasToolVersion: 2 }) };
        },
      });
      // 只在模型流完整保存后检查。最终回答直接收尾，重型画布参数留给下一片校验。
      if (message.tool_calls?.length) {
        chars += modelOutputChars(message);
        if (largeSlice() || writesCanvas(message, archivedTools)) {
          return handoff();
        }
      }
    } catch (error) {
      if (!(error instanceof ApiError) || run.modelCalls >= modelBudget) throw error;
      if (error.code !== "llm_tool_format" || run.retriedToolFormat) throw error;
      run.retriedToolFormat = true;
      run.pendingModelId = undefined;
      run.pendingCanvasToolId = undefined;
      // 纠正消息进入归档消息，重试前后的请求前缀保持一致。
      run.messages.push({ role: "user", content: "上条回复中的工具调用未被处理。请使用正式工具调用重试。" });
    }
  }
  conversation.turns.push({ modelId: settings.id, messages: run.messages, historyIndex: conversation.history.length - 1,
    ...(run.canvasRevision !== undefined && { canvasRevision: run.canvasRevision }),
    ...(run.canvasTitle !== undefined && { canvasTitle: run.canvasTitle }) });
}
