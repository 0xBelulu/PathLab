import { archivedContinuationTool, recordedToolName, toolNames } from "@/lib/tool-names";
import type { ContextBytes, ProbeEvent } from "@/lib/probe-events";
import { ApiError, asRecord, requiredText } from "../http";
import type { llmSettings } from "../llm";
import { search } from "../zhihu";
import { summarize, type ActiveRun, type Conversation, type ModelMessage, type ToolCall } from "./conversations";
import { conversationHistory } from "./conversation-history";
import {
  agentModelInput, executeAgentModel, executeAgentTool, prepareAgentTool, registerAgentTools, runAgentSteps, toolFormatCorrection,
  type AssistantMessage,
} from "./agent-runtime";
import type { PublishModelStream } from "./model-stream";
import { registerSources } from "./sources";
import { callExperienceTool, canvasCheckpoint, experiencesPrompt, experienceTools, isCanvasCheckpoint, restoreCanvasTool } from "./experiences";

const modelBudget = 20;
const maxHandoffs = 40;
const sliceLimits = { modelCalls: 2, chars: 12_000, contextBytes: 96 * 1024 };

type Emit = (event: ProbeEvent, mode?: true | "stream") => void | Promise<void>;
type ModelStart = Extract<ProbeEvent, { type: "model.start" }>;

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
  const { reasoning } = run;
  const fresh = retry ? undefined : agentModelInput(settings, messages.map(normalizeToolCalls), {
    stream: settings.profile.streamProbe ?? false,
    reasoning,
    tools: experienceTools,
    toolChoice: run.modelCalls < modelBudget ? "auto" : "none",
  });
  const input = fresh ?? asRecord(retry?.input);
  if (!input) throw new ApiError(500, "invalid_run", "已保存的模型请求不完整。");
  const contextBytes = fresh && historyLength !== undefined ? measureContext(fresh, historyLength, run.userTextLength) : retry?.contextBytes;
  return executeAgentModel(settings, input, emit, signal, {
    owner, reasoning, contextBytes, historyLength: retry?.historyLength ?? historyLength, archivedTools, canvasDrafts: true,
    onStart, onComplete, publishStream, onD1Queries,
  });
}

function searchScope(name: string) {
  if (name === toolNames.searchZhihu) return "zhihu";
  if (name === toolNames.searchWeb) return "web";
}

async function runSearch(scope: NonNullable<ReturnType<typeof searchScope>>, fields: Record<string, unknown>,
  conversation: Conversation, signal: AbortSignal, recordDispatch?: () => Promise<void>) {
  const query = requiredText(fields.query, 200, "查询词");
  const results = await search(scope, query, 8, { signal, recordDispatch });
  signal.throwIfAborted();
  return registerSources(conversation.sources, results);
}

function canvasToolRegistry(conversation: Conversation, run: ActiveRun, version: NonNullable<ActiveRun["toolBatch"]>["canvasToolVersion"],
  recordDispatch?: () => Promise<void>) {
  return registerAgentTools(experienceTools.map((definition) => {
    const name = definition.function.name;
    const scope = searchScope(name);
    return {
      definition,
      execute: (fields, { signal }) => scope ? runSearch(scope, fields, conversation, signal, recordDispatch)
        : callExperienceTool(name, conversation, fields, run, false, version),
    };
  }), "模型请求了未注册的画布工具。");
}

type CanvasToolRegistry = ReturnType<typeof canvasToolRegistry>;

async function callTool(call: ToolCall, batch: NonNullable<ActiveRun["toolBatch"]>, conversation: Conversation, run: ActiveRun,
  registry: CanvasToolRegistry, emit: Emit, signal: AbortSignal) {
  signal.throwIfAborted();
  const tool = prepareAgentTool(call, batch.modelId);
  const startedAt = Date.now();
  await emit(tool.start);
  const execute = batch.canvasToolVersion === undefined
    ? (fields: Record<string, unknown>) => restoreCanvasTool(tool.start.name, conversation, fields, run)
    : registry.execute;
  const { result, finish } = await executeAgentTool(tool, signal, execute, startedAt);
  // 工具结果、执行回执及画布变更在同一次 D1 保存中提交。
  batch.results.push(result);
  await emit(finish);
}

async function runSearchBatch(calls: ToolCall[], batch: NonNullable<ActiveRun["toolBatch"]>, registry: CanvasToolRegistry,
  emit: Emit, signal: AbortSignal) {
  signal.throwIfAborted();
  const prepared = calls.map((call) => prepareAgentTool(call, batch.modelId));
  for (let index = 0; index < prepared.length; index++) {
    await emit(prepared[index].start, index < prepared.length - 1 ? true : undefined);
  }
  let remaining = prepared.length;
  const searches = await Promise.allSettled(prepared.map(async (tool) => {
    const { result, finish } = await executeAgentTool(tool, signal, registry.execute);
    batch.results.push(result);
    const last = --remaining === 0;
    await emit(finish, last ? undefined : "stream");
  }));
  for (const result of searches) if (result.status === "rejected") throw result.reason;
}

async function runToolBatch(calls: ToolCall[], batch: NonNullable<ActiveRun["toolBatch"]>, conversation: Conversation,
  run: ActiveRun, emit: Emit, signal: AbortSignal, recordDispatch?: () => Promise<void>) {
  const registry = canvasToolRegistry(conversation, run, batch.canvasToolVersion, recordDispatch);
  const completed = new Set(batch.results.map((result) => result.tool_call_id));
  for (let index = 0; index < calls.length;) {
    const call = calls[index++];
    if (searchScope(call.function.name)) {
      // Keep parallel searches ordered around canvas writes, batching start/end saves while streaming each completion.
      const start = index - 1;
      while (index < calls.length && searchScope(calls[index].function.name)) index += 1;
      const pendingCalls = calls.slice(start, index).filter(({ id }) => !completed.has(id));
      if (pendingCalls.length) await runSearchBatch(pendingCalls, batch, registry, emit, signal);
      continue;
    }
    if (completed.has(call.id)) continue;
    const revision = conversation.experiences.revision;
    await callTool(call, batch, conversation, run, registry, emit, signal);
    if (conversation.experiences.revision !== revision) {
      await emit({ type: "experiences.update", experiences: conversation.experiences, conversation: summarize(conversation) });
    }
  }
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
  onD1Queries?: (count: number) => void, limits = sliceLimits, recordDispatch?: () => Promise<void>): Promise<"handoff" | void> {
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
  const outcome = await runAgentSteps<NonNullable<ActiveRun["toolBatch"]>, "handoff">(run, signal, {
    beforeStep: active,
    async toolStep(latest, batch) {
      await runToolBatch(latest.tool_calls, batch, conversation, run, emit, signal, recordDispatch);
      return undefined;
    },
    afterTools(latest, batch) {
      // 工具结果将进入下一次模型请求，先计入本片的载荷，再决定是否接力。
      for (const result of batch.results) contextBytes += Buffer.byteLength(result.content, "utf8");
      // 若本片从工具批次开始，将恢复的工具参数计入工作量。
      if (!modelCalls) {
        for (const { function: call } of latest.tool_calls) chars += call.arguments.length;
      }
      // 画布写入和下一次完整模型请求各用一片，避免同一次调用同时承担两份序列化开销。
      if (modelCalls >= limits.modelCalls || largeSlice() || writesCanvas(latest, batch.canvasToolVersion === undefined)) return handoff();
    },
    async modelStep() {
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
        run.messages.push({ role: "user", content: toolFormatCorrection });
      }
      return undefined;
    },
  });
  if ("outcome" in outcome) return outcome.outcome;
  conversation.turns.push({ modelId: settings.id, messages: run.messages, historyIndex: conversation.history.length - 1,
    ...(run.canvasRevision !== undefined && { canvasRevision: run.canvasRevision }),
    ...(run.canvasTitle !== undefined && { canvasTitle: run.canvasTitle }) });
}
