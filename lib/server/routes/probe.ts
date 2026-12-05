import { randomUUID } from "node:crypto";
import { assertIdle, createConversation, resumableRunId, type ActiveRun, type TurnSnapshot } from "@/lib/server/agent/conversations";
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
import { requireAccount, requireSession } from "@/lib/server/session";
import { llmSettings } from "@/lib/server/llm";
import { selectedReasoning } from "@/lib/server/llm-profiles";
import type { ProbeEvent } from "@/lib/probe-events";
import type { CanvasActionRequest } from "@/lib/canvas-interactions";
import { isDeepSeekFlash } from "@/lib/model-usage";
import { quotedMessage } from "@/lib/message-quotes";
import { readMessageQuotes } from "../message-quotes";

const live = new Map<string, AbortController>();

function readEdit(edit: unknown, conversationId: unknown, canvasAction: unknown) {
  if (edit === undefined) return;
  const editTarget = asRecord(edit);
  const turnIndex = editTarget?.turnIndex;
  const revision = editTarget?.revision;
  if (conversationId === undefined || canvasAction !== undefined ||
      typeof turnIndex !== "number" || !Number.isSafeInteger(turnIndex) || turnIndex < 0 ||
      typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
    throw new ApiError(400, "invalid_edit", "请提供要编辑的消息轮次和当前探索版本。");
  }
  return { turnIndex, revision };
}

async function prepareRun(session: string, store: ConversationStore, payload: Record<string, unknown>, operationId: string) {
  const { message, conversationId, modelId, reasoningLevel, canvasAction, branchId } = payload;
  const edit = readEdit(payload.edit, conversationId, canvasAction);
  const existing = conversationId === undefined ? undefined : await store.load(conversationId, false, edit?.turnIndex);
  if (existing && branchId !== undefined && branchId !== existing.branchId) {
    throw new ApiError(409, "conversation_changed", "当前分支已变化，请同步后再发送。");
  }
  if (canvasAction !== undefined && message !== undefined) {
    throw new ApiError(400, "invalid_canvas_action", "请单独提交画布上的回答、想法或实验结果。");
  }
  if (existing && canvasAction !== undefined) assertIdle(existing);
  const submission = canvasAction === undefined ? undefined : resolveCanvasAction(existing?.experiences, canvasAction);
  const submittedQuotes = readMessageQuotes(payload.quotes);
  if (submittedQuotes && (!existing || edit)) throw new ApiError(400, "invalid_input", "请在当前探索中提交新的引用。");

  const input = submission?.message ?? (submittedQuotes && (message === undefined || typeof message === "string" && !message.trim())
    ? "" : requiredText(message, 2_000, "想法或追问"));
  const settings = llmSettings(modelId);
  const reasoning = selectedReasoning(settings.profile, reasoningLevel);
  if (existing) assertIdle(existing);
  const conversation = existing ?? createConversation(session, operationId, "");
  const fork = edit && { branchId: randomUUID(), turnIndex: edit.turnIndex };
  const quotes = edit && fork ? store.forkAt(conversation, edit.turnIndex, edit.revision, fork.branchId, input) : submittedQuotes;
  const { title, experiences, revision } = conversation;
  const snapshot: TurnSnapshot = { title, experiences, revision,
    input: { ...(submission ? { canvasAction: canvasAction as CanvasActionRequest } : { message: typeof message === "string" ? message : input }),
      ...(quotes && { quotes }) } };
  const snapshotBody = JSON.stringify(snapshot);
  if (conversation.history.length === 0) experiences.query = input;
  const archive = { message: input, events: [] as ProbeEvent[] };
  conversation.history.push(archive);
  // 最近一个已完成轮次已经覆盖的画布版本。中断轮次没有记录，会按旧值重新注入。
  const covered = conversationHistory(conversation).reduce((state, turn) => turn.canvasRevision === undefined ? state
    : { revision: turn.canvasRevision, title: turn.canvasTitle ?? "" }, { revision: -1, title: "" });
  if (submission?.apply) {
    submission.apply();
    conversation.experiences.revision += 1;
  }
  // 画布索引只在版本前进时并入本轮用户消息；之后整轮不再改写，保证前缀稳定。
  const checkpoint = conversation.experiences.revision !== covered.revision || conversation.title !== covered.title
    ? "\n\n" + canvasCheckpoint(conversation.experiences, conversation.title) : "";
  const userContent = quotedMessage(input, quotes);
  const run: ActiveRun = {
    modelId: settings.id, reasoning, messages: [{ role: "user", content: userContent + (submission?.origin ?? "") + checkpoint }], modelCalls: 0,
    userTextLength: userContent.length, canvasRevision: conversation.experiences.revision, canvasTitle: conversation.title,
    resumeModel: { model: settings.model, endpoint: settings.endpoint.href, profileId: settings.profileId },
  };
  conversation.modelSelection = { modelId: settings.id, reasoningLevel: reasoning?.id ?? null };
  const startDetails = { operationId, turnRevision: revision + 1, ...(fork && { fork }),
    ...((submission || quotes) && { message: input }), ...(submission && { canvasSubmission: submission.canvasSubmission }),
    ...(quotes && { quotes }) };
  return { conversation, run, settings, archive, startDetails, snapshotBody, newTurn: true };
}

async function prepareResume(store: ConversationStore, payload: Record<string, unknown>) {
  const { conversationId, resume, message, canvasAction, modelId, reasoningLevel, mode, edit } = payload;
  const resumeOptions = asRecord(resume);
  const runId = requiredText(resumeOptions?.runId, 64, "原运行 ID");
  const retry = resumeOptions?.retry;
  if ((retry !== undefined && typeof retry !== "boolean") ||
      [message, canvasAction, modelId, reasoningLevel, mode, edit].some((value) => value !== undefined)) {
    throw new ApiError(400, "invalid_resume", "请单独继续本轮探索，继续时使用原模型和思考档位。");
  }
  const conversation = await store.load(conversationId);
  const replacingRun = retry && conversation.busy ? runId : undefined;
  if (!replacingRun) assertIdle(conversation);
  const archive = conversation.history.at(-1);
  const checkpointId = replacingRun ? archive?.events.findLast((event) => event.type === "run.start")?.runId
    : resumableRunId(conversation);
  const run = conversation.run;
  const original = run?.resumeModel;
  if (!archive || !run || !original || runId !== checkpointId) {
    throw new ApiError(409, "resume_unavailable", "本轮的状态已变化，请同步进度。");
  }
  const settings = llmSettings(run.modelId);
  if (settings.model !== original.model || settings.endpoint.href !== original.endpoint || settings.profileId !== original.profileId) {
    throw new ApiError(409, "resume_model_changed", "原模型的配置已变化，请恢复原模型配置后继续本轮。");
  }
  return { conversation, run, settings, archive, snapshotBody: undefined, newTurn: false, replacingRun,
    startDetails: { resume: { runId, discardedModelId: run.pendingModelId,
      ...(!retry && archive.events.at(-1)?.type === "run.handoff" && { handoff: true as const }) } } };
}

export function POST(request: Request, waitUntil?: (task: Promise<void>) => void) {
  const requestedAt = Date.now();
  return guard(async () => {
    const { id: session, publicExperience } = await requireAccount(request);
    const payload = await readJson(request, 32_768);
    request.signal.throwIfAborted();
    const operationId = payload.operationId === undefined ? randomUUID() : requiredText(payload.operationId, 64, "操作 ID");
    const store = new ConversationStore(serverEnvironment().DB, session);
    const prepared = payload.resume === undefined
      ? await prepareRun(session, store, payload, operationId) : await prepareResume(store, payload);
    const { conversation, run, settings, archive, startDetails, snapshotBody, newTurn } = prepared;
    const replacingRun = "replacingRun" in prepared ? prepared.replacingRun : undefined;
    if (isDeepSeekFlash(settings.model)) await requireDailyBudget(session, newTurn);
    if (newTurn) limit(`probe:${session}`, 6, 60);
    else limit(`probe-resume:${session}`, 40, 60);
    request.signal.throwIfAborted();
    const runId = await store.claim(conversation, operationId, newTurn, replacingRun);
    if (replacingRun) {
      live.get(replacingRun)?.abort();
      archive.events.push({ type: "run.stopped" });
    }
    conversation.run = run;
    const stop = new AbortController();
    live.set(runId, stop);
    const signal = stop.signal;
    const started: ProbeEvent = { type: "run.start", conversationId: conversation.id, runId, ...startDetails };
    archive.events.push(started);
    try {
      await store.save(conversation, false, snapshotBody);
    } catch (error) {
      live.delete(runId);
      await store.interrupt(conversation.id, runId).catch(() => {});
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
      live, waitUntil, baseD1Queries, publicExperience, rayId: request.headers.get("cf-ray") ?? undefined,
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
