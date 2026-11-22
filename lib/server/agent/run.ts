import { randomUUID } from "node:crypto";
import { readModelUsage } from "@/lib/model-usage";
import type { ContextBytes, ProbeError, ProbeEvent } from "@/lib/probe-events";
import { ApiError, asRecord, requiredText } from "../http";
import { checkCompletionError, type llmSettings } from "../llm";
import { isEventStream, readChatStream } from "../llm-stream";
import { limit } from "../rate-limit";
import { invalidUpstream, upstreamDetail, upstreamStatus } from "../upstream";
import { recordModelUsage } from "../usage";
import { search } from "../zhihu";
import { summarize, type ActiveRun, type Conversation, type ModelMessage, type ToolCall } from "./conversations";
import { conversationHistory } from "./conversation-history";
import { parseModelJson } from "./model-json";
import { flashModelCost, modelUsageTime } from "./model-cost";
import { modelStream, type PublishModelStream } from "./model-stream";
import { deepSeekVisibleLength, deepSeekToolMarkup } from "./deepseek-calls";
import { registerSources } from "./sources";
import { searchTools } from "./tools";
import { callExperienceTool, canvasCheckpoint, experiencesPrompt, experienceTools, isCanvasCheckpoint } from "./experiences";

const modelBudget = 20;

type Emit = (event: ProbeEvent) => void | Promise<void>;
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

function measureContext(input: { messages: ModelMessage[]; tools?: unknown },
  historyLength: number, userTextLength: number | undefined): ContextBytes {
  const jsonBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");
  const messageBytes = (messages: ModelMessage[]) =>
    messages.reduce((total, message) => total + jsonBytes(message), 0);
  const userIndex = 1 + historyLength;
  const user = input.messages[userIndex];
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

export async function callModel(settings: ReturnType<typeof llmSettings>, messages: ModelMessage[],
  run: Pick<ActiveRun, "modelCalls" | "reasoning" | "userTextLength">, emit: Emit, signal: AbortSignal,
  { owner, historyLength, onStart, publishStream }: {
    owner?: string; historyLength?: number; onStart?: (event: ModelStart) => Promise<void>; publishStream?: PublishModelStream;
  } = {}) {
  limit("llm:all", 120, 3600);
  const { model, endpoint, key, profile } = settings;
  const { reasoning } = run;
  const toolsAvailable = run.modelCalls < modelBudget;
  const hideToolMarkup = profile.recoverCanvasCalls;
  const input = {
    model,
    messages: profile.requestMessages?.(messages) ?? messages,
    stream: profile.streamProbe ?? false,
    ...profile.requestOptions(reasoning?.id),
    tools: experienceTools,
    tool_choice: toolsAvailable ? "auto" : "none",
  };
  const id = randomUUID();
  const start = performance.now();
  const timeout = new AbortController();
  const deadline = AbortSignal.any([signal, timeout.signal]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const resetTimeout = () => {
    clearTimeout(timer);
    timer = setTimeout(() => timeout.abort(), profile.modelTimeoutMs);
  };
  let output: unknown;
  let requestedAt = 0;
  let httpStatus: number | undefined;
  let finishReason: string | undefined;
  let modelFinished = false;
  const finishModel = async (error?: ProbeError) => {
    const usage = readModelUsage(output);
    const cache = usage && (usage.hit !== undefined || usage.miss !== undefined) ? { hit: usage.hit, miss: usage.miss } : undefined;
    const pricedAt = modelUsageTime(output, requestedAt);
    await emit({ type: "model.finish", id, output, httpStatus, finishReason, error,
      ...(cache && { cache }), ...(usage && { cost: flashModelCost(model, pricedAt, usage) ?? null }),
      durationMs: Math.round(performance.now() - start) });
    modelFinished = true;
  };
  let emittedChars = 0;
  const publishText = async (text: string, end = text.length) => {
    if (end <= emittedChars) return;
    await emit({ type: "assistant.delta", id, text: text.slice(emittedChars, end) });
    emittedChars = end;
  };
  const contextBytes = historyLength === undefined ? undefined : measureContext(input, historyLength, run.userTextLength);
  const event: ModelStart = { type: "model.start", id, model, input, reasoning, contextBytes, historyLength, role: "main" };
  if (onStart) await onStart(event);
  else await emit(event);
  try {
    resetTimeout();
    requestedAt = Date.now();
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json",
        ...(input.stream && { Accept: "text/event-stream" }) },
      body: JSON.stringify(input),
      cache: "no-store",
      redirect: "manual",
      signal: deadline,
    });
    httpStatus = response.status;
    if (!response.ok) {
      const detail = await upstreamDetail(response);
      if (detail) console.error(`LLM responded ${response.status}: ${detail}`);
      throw upstreamStatus("LLM", response.status);
    }
    if (input.stream && isEventStream(response)) {
      const live = publishStream && modelStream(id, publishStream, true);
      try {
        output = await readChatStream(response, (chunk) => {
          try {
            checkCompletionError(profile, chunk);
          } catch (error) {
            output = chunk;
            throw error;
          }
        }, async (_, text) => {
          deadline.throwIfAborted();
          await publishText(text, hideToolMarkup ? deepSeekVisibleLength(text) : text.length);
        }, resetTimeout, live?.receive);
      } finally {
        live?.flush();
      }
    } else {
      output = await response.json();
    }
    deadline.throwIfAborted();
    const payload = asRecord(output);
    if (!payload) throw invalidUpstream("LLM");
    checkCompletionError(profile, payload);
    const choices = payload.choices;
    const choice = Array.isArray(choices) ? asRecord(choices[0]) : undefined;
    if (typeof choice?.finish_reason === "string") finishReason = choice.finish_reason;
    const rawMessage = asRecord(choice?.message);
    const content = rawMessage?.content;
    const markup = hideToolMarkup && typeof content === "string" ? deepSeekToolMarkup(content) : undefined;
    const hasToolCalls = Array.isArray(rawMessage?.tool_calls) && rawMessage.tool_calls.length > 0;
    const truncated = finishReason === "length";
    if (markup && !hasToolCalls && !truncated) {
      throw new ApiError(502, "llm_tool_format", "模型把工具调用写成了正文，工具未执行。");
    }
    if (truncated) {
      const partial = markup?.prefix ?? content;
      if (typeof partial === "string" && partial.trim()) await publishText(partial);
      throw new ApiError(502, "llm_length", "模型达到生成或上下文长度上限，回答可能不完整。");
    }
    const message = modelMessage(markup ? { ...choice, message: { ...rawMessage, content: markup.prefix || null } } : choice);
    if (!toolsAvailable && message.tool_calls?.length) {
      throw new ApiError(502, "tool_budget", "已达到本轮调用上限，模型未能结束调用并回答。");
    }
    await finishModel();
    if (message.content) await publishText(message.content);
    return { id, message };
  } catch (cause) {
    if (signal.aborted && !modelFinished && readModelUsage(output)) await finishModel();
    signal.throwIfAborted();
    const error = cause instanceof ApiError ? cause
      : timeout.signal.aborted ? new ApiError(504, "upstream_timeout", input.stream ? "长时间没有收到模型输出，本次请求已超时。" : "模型请求超时。")
      : cause instanceof SyntaxError ? invalidUpstream("LLM")
      : new ApiError(502, "upstream_unreachable", "服务端无法连接模型，请检查接入地址和网络。");
    if (!modelFinished) await finishModel(describeError(error));
    throw error;
  } finally {
    clearTimeout(timer);
    if (owner && requestedAt) {
      const usage = readModelUsage(output);
      await recordModelUsage(owner, id, model, requestedAt, usage, flashModelCost(model, modelUsageTime(output, requestedAt), usage));
    }
  }
}

function searchScope(name: string) {
  return name === "search_zhihu" ? "zhihu" : undefined;
}

function toolResult(callId: string, output: unknown): ModelMessage {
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

async function callTool(call: ToolCall, modelId: string, conversation: Conversation, run: ActiveRun,
  emit: Emit, signal: AbortSignal): Promise<ModelMessage | undefined> {
  signal.throwIfAborted();
  const { name, arguments: args } = call.function;
  const parsed = parseToolArguments(args);
  const id = randomUUID();
  const startedAt = Date.now();
  await emit({ type: "tool.start", id, modelId, callId: call.id, name, input: parsed.fields ?? args });
  try {
    signal.throwIfAborted();
    if (parsed.error) throw parsed.error;
    const { fields } = parsed;
    const scope = searchScope(name);
    let output: unknown;
    if (scope) {
      const query = requiredText(fields?.query, 200, "查询词");
      const results = await search(scope, query, 8, { signal });
      signal.throwIfAborted();
      output = registerSources(conversation.sources, results);
    } else {
      output = callExperienceTool(name, conversation, fields, run);
    }
    await emit({ type: "tool.finish", id, output, durationMs: Math.max(0, Date.now() - startedAt) });
    return toolResult(call.id, output);
  } catch (cause) {
    signal.throwIfAborted();
    const error = describeError(cause);
    await emit({ type: "tool.finish", id, error, durationMs: Math.max(0, Date.now() - startedAt) });
    return toolResult(call.id, { error });
  }
}

async function runToolBatch(calls: ToolCall[], batch: NonNullable<ActiveRun["toolBatch"]>, conversation: Conversation,
  run: ActiveRun, emit: Emit, signal: AbortSignal, checkpoint: () => Promise<void>) {
  while (batch.index < calls.length) {
    const call = calls[batch.index];
    if (searchScope(call.function.name)) {
      // Searches can run together. Preserve the original call order around document writes.
      let end = batch.index + 1;
      while (end < calls.length && searchScope(calls[end].function.name)) end += 1;
      const searches = await Promise.all(calls.slice(batch.index, end)
        .map((entry) => callTool(entry, batch.modelId, conversation, run, emit, signal)));
      for (const result of searches) {
        if (result) batch.results.push(result);
      }
      batch.index = end;
      continue;
    }
    const revision = conversation.experiences.revision;
    const result = await callTool(call, batch.modelId, conversation, run, emit, signal);
    if (!result) return false;
    batch.results.push(result);
    batch.index += 1;
    if (conversation.experiences.revision !== revision) {
      await checkpoint();
      await emit({ type: "experiences.update", experiences: conversation.experiences, conversation: summarize(conversation) });
    }
  }
  run.messages.push(...batch.results);
  run.toolBatch = undefined;
  return true;
}

export async function runProbe(conversation: Conversation, run: ActiveRun, settings: ReturnType<typeof llmSettings>,
  emit: Emit, signal: AbortSignal, checkpoint: () => Promise<void>, active: () => Promise<void>,
  startModel: (event: ModelStart) => Promise<void>, publishStream?: PublishModelStream): Promise<void> {
  const previous = settings.profile.previousMessages(conversationHistory(conversation).flatMap((turn) => {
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
  let retryToolFormat = false;
  for (;;) {
    signal.throwIfAborted();
    await active();
    if (run.toolBatch) {
      const latest = run.messages.at(-1);
      if (latest?.role !== "assistant" || !latest.tool_calls?.length) {
        throw new ApiError(500, "invalid_run", "工具调用状态不完整。");
      }
      if (!await runToolBatch(latest.tool_calls, run.toolBatch, conversation, run, emit, signal, checkpoint)) return;
      continue;
    }
    // 画布检查点只追加、不改写：工具批次推进 revision 后补一份最新索引，
    // 之前的搜索结果、工具回执和推理保持字节稳定，下一次调用可以直接复用前缀。
    if (run.canvasRevision !== conversation.experiences.revision || run.canvasTitle !== conversation.title) {
      run.messages.push({ role: "user", content: canvasCheckpoint(conversation.experiences, conversation.title) });
      run.canvasRevision = conversation.experiences.revision;
      run.canvasTitle = conversation.title;
    }
    const messages: ModelMessage[] = [
      { role: "system", content: experiencesPrompt }, ...previous, ...run.messages,
    ];
    run.modelCalls += 1;
    let result: Awaited<ReturnType<typeof callModel>>;
    try {
      result = await callModel(settings, messages, run, emit, signal,
        { owner: conversation.session, historyLength: previous.length, onStart: startModel, publishStream });
    } catch (error) {
      if (!(error instanceof ApiError) || run.modelCalls >= modelBudget) throw error;
      if (error.code !== "llm_tool_format" || retryToolFormat) throw error;
      retryToolFormat = true;
      // 纠正消息进入归档消息，重试前后的请求前缀保持一致。
      run.messages.push({ role: "user", content: "上条回复中的工具调用未被处理。请使用正式工具调用重试。" });
      continue;
    }
    retryToolFormat = false;
    const { message } = result;
    signal.throwIfAborted();
    run.messages.push(message);
    if (!message.tool_calls?.length) break;
    run.toolBatch = { modelId: result.id, results: [], index: 0 };
  }
  conversation.turns.push({ modelId: settings.id, messages: run.messages, historyIndex: conversation.history.length - 1,
    ...(run.canvasRevision !== undefined && { canvasRevision: run.canvasRevision }),
    ...(run.canvasTitle !== undefined && { canvasTitle: run.canvasTitle }) });
}
