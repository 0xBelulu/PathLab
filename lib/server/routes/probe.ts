import { randomUUID } from "node:crypto";
import { runProbe } from "@/lib/server/agent/run";
import {
  assertIdle, createConversation, type ActiveRun,
} from "@/lib/server/agent/conversations";
import { ConversationStore } from "../agent/conversation-store";
import { serverEnvironment } from "../environment";
import { validateQuestionAnswers } from "@/lib/server/agent/tools";
import { mainContext, snapshot } from "@/lib/server/agent/simulation";
import { hasCanvasNode } from "@/lib/server/agent/canvas";
import { ApiError, errorResponse, json, ndjson, readJson, requiredText } from "@/lib/server/http";
import { limit } from "@/lib/server/rate-limit";
import { requireSession } from "@/lib/server/session";
import { llmSettings } from "@/lib/server/llm";
import { selectedReasoning } from "@/lib/server/llm-profiles";
import type { ProbeEvent } from "@/lib/probe-events";

const live = new Map<string, AbortController>();

async function prepareRun(session: string, store: ConversationStore, payload: Record<string, unknown>, operationId: string) {
  const { message, conversationId, modelId, reasoningLevel, questionId, answers, nodeId, mode } = payload;
  if (questionId !== undefined || answers !== undefined) {
    const conversation = await store.load(conversationId);
    assertIdle(conversation);
    const run = conversation.run;
    const archive = conversation.history.at(-1);
    if (!run?.waiting || !archive || questionId !== run.waiting.pending.id) {
      throw new ApiError(409, "question_stale", "这组问题已处理或失效，请重新打开研究记录。");
    }
    const validated = validateQuestionAnswers(answers, run.waiting.pending.questions);
    const settings = llmSettings(run.modelId);
    const previousWaiting = structuredClone(run);
    run.reasoning ??= selectedReasoning(settings.profile, undefined);
    conversation.modelSelection = { modelId: settings.id, reasoningLevel: run.reasoning?.id ?? null };
    run.waiting.answers = validated;
    run.focusNodeId = run.waiting.pending.nodeId ?? run.focusNodeId;
    return { conversation, run, settings, archive, previousWaiting };
  }

  const input = requiredText(message, 2_000, "想法或追问");
  const settings = llmSettings(modelId);
  const reasoning = selectedReasoning(settings.profile, reasoningLevel);
  const existing = conversationId === undefined ? undefined : await store.load(conversationId);
  if (existing) {
    assertIdle(existing);
    if (existing.run?.waiting) throw new ApiError(409, "answers_required", "请先回答当前研究提问。");
  }
  const validFocus = (id: string) => existing?.simulation ? existing.simulation.nodes.has(id) : existing && hasCanvasNode(existing, id);
  if (nodeId !== undefined && (typeof nodeId !== "string" || !validFocus(nodeId))) {
    throw new ApiError(400, "invalid_node", "找不到这条研究线索，请重新打开导图。");
  }
  limit(`probe:${session}`, 6, 60);
  const conversation = existing ?? createConversation(session, operationId, input, mode === "simulation" ? mode : undefined);
  const focusId = typeof nodeId === "string" ? nodeId : undefined;
  const context = conversation.simulation ? mainContext(conversation.simulation, focusId) : "";
  const modelText = context ? input + "\n\n本轮工作台状态\n" + context : input;
  const run: ActiveRun = {
    modelId: settings.id, reasoning, messages: [{ role: "user", content: modelText }], modelCalls: 0,
    focusNodeId: focusId, userTextLength: input.length,
  };
  const archive = { message: input, events: [] as ProbeEvent[] };
  conversation.history.push(archive);
  conversation.modelSelection = { modelId: settings.id, reasoningLevel: reasoning?.id ?? null };
  return { conversation, run, settings, archive, previousWaiting: undefined };
}

export async function POST(request: Request) {
  try {
    const session = await requireSession(request);
    const payload = await readJson(request);
    request.signal.throwIfAborted();
    const operationId = payload.operationId === undefined ? randomUUID() : requiredText(payload.operationId, 64, "操作 ID");
    const store = new ConversationStore(serverEnvironment().DB, session);
    const { conversation, run, settings, archive, previousWaiting } = await prepareRun(session, store, payload, operationId);
    const runId = await store.claim(conversation, operationId);
    conversation.run = run;
    const stop = new AbortController();
    live.set(runId, stop);
    const disconnected = new AbortController();
    const signal = AbortSignal.any([request.signal, disconnected.signal, stop.signal, AbortSignal.timeout(settings.profile.runTimeoutMs)]);
    const encoder = new TextEncoder();
    const started: ProbeEvent = { type: "run.start", conversationId: conversation.id, runId };
    archive.events.push(started);
    try {
      await store.save(conversation, previousWaiting, false);
    } catch (error) {
      live.delete(runId);
      throw error;
    }
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const startedAt = performance.now();
        const elapsed = () => (run.elapsedMs ?? 0) + Math.round(performance.now() - startedAt);
        const send = (event: ProbeEvent) => {
          if (!disconnected.signal.aborted && !request.signal.aborted) {
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          }
        };
        const emit = (event: ProbeEvent) => {
          // The current canvas is stored separately from the replayable transcript.
          const last = archive.events.at(-1);
          if (event.type === "assistant.delta" && last?.type === "assistant.delta" && last.id === event.id) {
            archive.events[archive.events.length - 1] = { ...last, text: last.text + event.text };
          } else if (event.type !== "canvas.update" && event.type !== "simulation.update") {
            archive.events.push({ ...event });
          }
          send(event);
        };
        let terminal: ProbeEvent;
        let waiting = previousWaiting;
        try {
          send(started);
          if (conversation.simulation) emit({ type: "simulation.update", simulation: snapshot(conversation.simulation) });
          const status = await runProbe(conversation, run, settings, emit, signal,
            () => store.save(conversation, previousWaiting, false), () => store.active(conversation.id), async (event) => {
              archive.events.push(event);
              await store.save(conversation, previousWaiting, false);
              send(event);
            });
          const elapsedMs = elapsed();
          if (status === "waiting" && run.waiting) {
            run.elapsedMs = elapsedMs;
            waiting = run;
            terminal = { type: "run.waiting", ...run.waiting.pending, elapsedMs };
          } else {
            waiting = undefined;
            terminal = { type: "run.end", elapsedMs };
          }
        } catch (error) {
          if (stop.signal.aborted || request.signal.aborted || disconnected.signal.aborted ||
            (error instanceof ApiError && error.code === "operation_interrupted")) {
            terminal = { type: "run.stopped", elapsedMs: elapsed() };
          } else {
            const detail = error instanceof ApiError ? { code: error.code, message: error.message }
              : signal.aborted ? { code: "probe_timeout", message: "本轮运行已超时。" }
              : { code: "probe_failed", message: "本次运行中断，请在 Agent 状态中查看调用轨迹。" };
            terminal = { type: "run.error", error: detail, elapsedMs: elapsed() };
          }
          if (waiting?.waiting) archive.events.push(terminal);
          if (waiting?.waiting) terminal = { type: "run.waiting", ...waiting.waiting.pending, elapsedMs: elapsed() };
        }
        try {
          archive.events.push(terminal);
          await store.save(conversation, waiting, true);
          send(terminal);
        } catch (error) {
          send(error instanceof ApiError && error.code === "operation_interrupted"
            ? { type: "run.stopped", elapsedMs: elapsed() }
            : { type: "run.error", error: { code: "save_failed", message: "保存未完成，请刷新研究历史后重试。" } });
        } finally {
          live.delete(runId);
          if (!disconnected.signal.aborted) controller.close();
        }
      },
      cancel() { disconnected.abort(); },
    });
    return ndjson(body);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await requireSession(request);
    const { conversationId, runId } = await readJson(request);
    const id = requiredText(runId, 64, "运行 ID");
    const store = new ConversationStore(serverEnvironment().DB, session);
    await store.load(conversationId);
    if (await store.stop(conversationId, id)) live.get(id)?.abort();
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
