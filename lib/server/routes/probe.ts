import { randomUUID } from "node:crypto";
import { assertIdle, createConversation, resumableRunId, type ActiveRun } from "@/lib/server/agent/conversations";
import { canvasCheckpoint } from "@/lib/server/agent/experiences";
import { conversationHistory } from "@/lib/server/agent/conversation-history";
import { ConversationStore } from "../agent/conversation-store";
import { createProbeStream } from "../agent/probe-stream";
import { recordProbe } from "../agent/probe-recording";
import { serverEnvironment } from "../environment";
import { requireDailyBudget } from "../daily-budget";
import { resolveCanvasAction } from "@/lib/server/agent/canvas-interactions";
import { ApiError, asRecord, guard, json, ndjson, readJson, requiredText } from "@/lib/server/http";
import { limit } from "@/lib/server/rate-limit";
import { requireSession } from "@/lib/server/session";
import { llmSettings } from "@/lib/server/llm";
import { selectedReasoning } from "@/lib/server/llm-profiles";
import type { ProbeEvent } from "@/lib/probe-events";
import { isDeepSeekFlash } from "@/lib/model-usage";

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
    resumeModel: { model: settings.model, endpoint: settings.endpoint.href, profileId: settings.profileId },
  };
  conversation.modelSelection = { modelId: settings.id, reasoningLevel: reasoning?.id ?? null };
  const startDetails = submission && { message: submission.message, canvasSubmission: submission.canvasSubmission };
  return { conversation, run, settings, archive, startDetails, newTurn: true };
}

async function prepareResume(store: ConversationStore, payload: Record<string, unknown>) {
  const { conversationId, resume, message, canvasAction, modelId, reasoningLevel, mode } = payload;
  const runId = requiredText(asRecord(resume)?.runId, 64, "原运行 ID");
  if ([message, canvasAction, modelId, reasoningLevel, mode].some((value) => value !== undefined)) {
    throw new ApiError(400, "invalid_resume", "请单独继续本轮探索，继续时使用原模型和思考档位。");
  }
  const conversation = await store.load(conversationId);
  assertIdle(conversation);
  const archive = conversation.history.at(-1);
  const run = conversation.run;
  const original = run?.resumeModel;
  if (!archive || !run || !original || runId !== resumableRunId(conversation)) {
    throw new ApiError(409, "resume_unavailable", "本轮的状态已变化，请同步进度。");
  }
  const settings = llmSettings(run.modelId);
  if (settings.model !== original.model || settings.endpoint.href !== original.endpoint || settings.profileId !== original.profileId) {
    throw new ApiError(409, "resume_model_changed", "原模型的配置已变化，请恢复原模型配置后继续本轮。");
  }
  return { conversation, run, settings, archive, newTurn: false,
    startDetails: { resume: { runId, discardedModelId: run.pendingModelId,
      ...(archive.events.at(-1)?.type === "run.handoff" && { handoff: true as const }) } } };
}

export function POST(request: Request, waitUntil?: (task: Promise<void>) => void) {
  const requestedAt = Date.now();
  return guard(async () => {
    const session = await requireSession(request);
    const payload = await readJson(request);
    request.signal.throwIfAborted();
    const operationId = payload.operationId === undefined ? randomUUID() : requiredText(payload.operationId, 64, "操作 ID");
    const store = new ConversationStore(serverEnvironment().DB, session);
    const { conversation, run, settings, archive, startDetails, newTurn } = payload.resume === undefined
      ? await prepareRun(session, store, payload, operationId) : await prepareResume(store, payload);
    if (isDeepSeekFlash(settings.model)) await requireDailyBudget();
    if (newTurn) limit(`probe:${session}`, 6, 60);
    else limit(`probe-resume:${session}`, 40, 60);
    request.signal.throwIfAborted();
    const runId = await store.claim(conversation, operationId, newTurn);
    conversation.run = run;
    const stop = new AbortController();
    live.set(runId, stop);
    const signal = stop.signal;
    const started: ProbeEvent = { type: "run.start", conversationId: conversation.id, runId, ...startDetails };
    archive.events.push(started);
    try {
      await store.save(conversation, false);
    } catch (error) {
      live.delete(runId);
      await store.stop(conversation.id, runId).catch(() => {});
      throw error;
    }
    const order = conversation.revision;
    const recording = recordProbe({
      runId, startedAt: requestedAt, turnIndex: conversation.history.length - 1, message: archive.message,
    }, payload, operationId);
    const baseD1Queries = isDeepSeekFlash(settings.model) ? 2 : 1; // requireSession + optional requireDailyBudget
    return ndjson(createProbeStream({
      store, conversation, run, settings, started, archive, recording, runId, order,
      stop, signal, requestSignal: request.signal, streamDetails: payload.streamDetails === true,
      live, waitUntil, baseD1Queries, rayId: request.headers.get("cf-ray") ?? undefined,
    }));
  });
}

export function DELETE(request: Request) {
  return guard(async () => {
    const session = await requireSession(request);
    const { conversationId, runId } = await readJson(request);
    const id = requiredText(runId, 64, "运行 ID");
    const store = new ConversationStore(serverEnvironment().DB, session);
    if (await store.stop(conversationId, id, true)) live.get(id)?.abort();
    else await store.stopHandoff(await store.load(conversationId), id);
    return json({ ok: true });
  });
}
