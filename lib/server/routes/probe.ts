import { randomUUID } from "node:crypto";
import { assertIdle, createConversation, type ActiveRun } from "@/lib/server/agent/conversations";
import { canvasCheckpoint } from "@/lib/server/agent/experiences";
import { conversationHistory } from "@/lib/server/agent/conversation-history";
import { ConversationStore } from "../agent/conversation-store";
import { createProbeStream } from "../agent/probe-stream";
import { recordProbe } from "../agent/probe-recording";
import { serverEnvironment } from "../environment";
import { resolveCanvasAction } from "@/lib/server/agent/canvas-interactions";
import { ApiError, guard, json, ndjson, readJson, requiredText } from "@/lib/server/http";
import { limit } from "@/lib/server/rate-limit";
import { requireSession } from "@/lib/server/session";
import { llmSettings } from "@/lib/server/llm";
import { selectedReasoning } from "@/lib/server/llm-profiles";
import type { ProbeEvent } from "@/lib/probe-events";

const live = new Map<string, AbortController>();

async function prepareRun(session: string, store: ConversationStore, payload: Record<string, unknown>, operationId: string) {
  const { message, conversationId, modelId, reasoningLevel, canvasAction } = payload;
  const existing = conversationId === undefined ? undefined : await store.load(conversationId);
  if (canvasAction !== undefined && message !== undefined) {
    throw new ApiError(400, "invalid_canvas_action", "请单独提交画布上的回答、想法或实验结果。");
  }
  if (existing && canvasAction !== undefined) assertIdle(existing);
  const submission = canvasAction === undefined ? undefined : resolveCanvasAction(existing?.experiences, canvasAction);
  const continuation = submission && "continuation" in submission ? submission.continuation : undefined;
  function recordSubmission() {
    if (!existing) return;
    if (submission && "question" in submission && submission.question) {
      submission.question.answer = submission.answer;
      existing.experiences.revision += 1;
    } else if (submission && "thought" in submission) {
      submission.thought.response = submission.thoughtResponse;
      existing.experiences.revision += 1;
    } else if (continuation && submission) {
      continuation.response = submission.message;
      existing.experiences.revision += 1;
    }
  }

  const input = submission?.message ?? requiredText(message, 2_000, "想法或追问");
  const settings = llmSettings(modelId);
  const reasoning = selectedReasoning(settings.profile, reasoningLevel);
  if (existing) assertIdle(existing);
  limit(`probe:${session}`, 6, 60);
  const conversation = existing ?? createConversation(session, operationId, input);
  const archive = { message: input, events: [] as ProbeEvent[] };
  conversation.history.push(archive);
  // 最近一个已完成轮次已经覆盖的画布版本。中断轮次没有记录，会按旧值重新注入。
  const covered = conversationHistory(conversation).reduce((state, turn) => turn.canvasRevision === undefined ? state
    : { revision: turn.canvasRevision, title: turn.canvasTitle ?? "" }, { revision: -1, title: "" });
  recordSubmission();
  const origin = continuation && input !== continuation.request ? "\n\n发起这条补充的画布邀请\n" + continuation.invitation : "";
  // 画布索引只在版本前进时并入本轮用户消息；之后整轮不再改写，保证前缀稳定。
  const checkpoint = conversation.experiences.revision !== covered.revision || conversation.title !== covered.title
    ? "\n\n" + canvasCheckpoint(conversation.experiences, conversation.title) : "";
  const run: ActiveRun = {
    modelId: settings.id, reasoning, messages: [{ role: "user", content: input + origin + checkpoint }], modelCalls: 0,
    userTextLength: input.length, canvasRevision: conversation.experiences.revision, canvasTitle: conversation.title,
  };
  conversation.modelSelection = { modelId: settings.id, reasoningLevel: reasoning?.id ?? null };
  const submitted = submission && { message: submission.message, canvasSubmission: submission.canvasSubmission };
  return { conversation, run, settings, archive, submitted, newTurn: true };
}

export function POST(request: Request, waitUntil?: (task: Promise<void>) => void) {
  const requestedAt = Date.now();
  return guard(async () => {
    const session = await requireSession(request);
    const payload = await readJson(request);
    request.signal.throwIfAborted();
    const operationId = payload.operationId === undefined ? randomUUID() : requiredText(payload.operationId, 64, "操作 ID");
    const store = new ConversationStore(serverEnvironment().DB, session);
    const { conversation, run, settings, archive, submitted, newTurn } = await prepareRun(session, store, payload, operationId);
    const runId = await store.claim(conversation, operationId, newTurn);
    conversation.run = run;
    const stop = new AbortController();
    live.set(runId, stop);
    const signal = stop.signal;
    const started: ProbeEvent = { type: "run.start", conversationId: conversation.id, runId, ...submitted };
    archive.events.push(started);
    try {
      await store.save(conversation, false);
    } catch (error) {
      live.delete(runId);
      throw error;
    }
    const order = conversation.revision;
    const recording = recordProbe({
      runId, startedAt: requestedAt, turnIndex: conversation.history.length - 1, message: archive.message,
    }, payload, operationId);
    return ndjson(createProbeStream({
      store, conversation, run, settings, started, archive, recording, runId, order,
      stop, signal, requestSignal: request.signal, streamDetails: payload.streamDetails === true, live, waitUntil,
    }));
  });
}

export function DELETE(request: Request) {
  return guard(async () => {
    const session = await requireSession(request);
    const { conversationId, runId } = await readJson(request);
    const id = requiredText(runId, 64, "运行 ID");
    const store = new ConversationStore(serverEnvironment().DB, session);
    await store.load(conversationId);
    if (await store.stop(conversationId, id, true)) live.get(id)?.abort();
    return json({ ok: true });
  });
}
