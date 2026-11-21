import { randomUUID } from "node:crypto";
import { runProbe } from "@/lib/server/agent/run";
import {
  assertIdle, createConversation, type ActiveRun,
} from "@/lib/server/agent/conversations";
import { ConversationStore } from "../agent/conversation-store";
import { recordProbe } from "../agent/probe-recording";
import { serverEnvironment } from "../environment";
import { validateQuestionAnswers } from "@/lib/server/agent/tools";
import { mainContext, snapshot } from "@/lib/server/agent/simulation";
import { experienceContext } from "@/lib/server/agent/experiences";
import { resolveCanvasAction } from "@/lib/server/agent/canvas-interactions";
import { retirePendingContinuation } from "@/lib/server/agent/continuations";
import { hasCanvasNode } from "@/lib/server/agent/canvas";
import { ApiError, errorResponse, json, ndjson, readJson, requiredText } from "@/lib/server/http";
import { limit } from "@/lib/server/rate-limit";
import { requireSession } from "@/lib/server/session";
import { llmSettings } from "@/lib/server/llm";
import { selectedReasoning } from "@/lib/server/llm-profiles";
import type { ProbeEvent } from "@/lib/probe-events";

const live = new Map<string, AbortController>();

async function prepareRun(session: string, store: ConversationStore, payload: Record<string, unknown>, operationId: string) {
  const { message, conversationId, modelId, reasoningLevel, questionId, answers, nodeId, mode, canvasAction } = payload;
  const existing = conversationId === undefined ? undefined : await store.load(conversationId);
  if (canvasAction !== undefined && [message, questionId, answers, nodeId].some((value) => value !== undefined)) {
    throw new ApiError(400, "invalid_canvas_action", "请单独提交画布上的回答、想法或实验结果。");
  }
  if (existing && canvasAction !== undefined) assertIdle(existing);
  const submission = canvasAction === undefined ? undefined : resolveCanvasAction(existing?.experiences, canvasAction);
  const questionSubmission = submission && "question" in submission && submission.question ? submission : undefined;
  const continuation = submission && "continuation" in submission ? submission.continuation : undefined;
  function recordSubmission() {
    if (!existing?.experiences) return;
    if (questionSubmission) {
      questionSubmission.question.answer = questionSubmission.answer;
      existing.experiences.revision += 1;
    } else if (submission && "thought" in submission) {
      submission.thought.response = submission.thoughtResponse;
      existing.experiences.revision += 1;
    } else if (continuation && submission) {
      continuation.response = submission.message;
      existing.experiences.revision += 1;
    }
  }
  if (questionId !== undefined || answers !== undefined || existing?.run?.waiting) {
    const conversation = existing ?? await store.load(conversationId);
    assertIdle(conversation);
    const run = conversation.run;
    const archive = conversation.history.at(-1);
    if (!run?.waiting || !archive || questionId !== undefined && questionId !== run.waiting.pending.id) {
      throw new ApiError(409, "question_stale", "这组问题已处理或失效，请重新打开研究记录。");
    }
    const pending = run.waiting.pending;
    // Resume canvas runs already saved by the earlier preview. New canvas questions finish as ordinary tool calls.
    if (submission && (!pending.canvasQuestionId || questionSubmission?.question.id !== pending.canvasQuestionId)) {
      throw new ApiError(409, "question_waiting", "请先回答或跳过当前等待的问题。");
    }
    const validated = questionSubmission ? { [questionSubmission.question.id]: questionSubmission.answer }
      : validateQuestionAnswers(answers ?? {}, pending.questions);
    if (pending.canvasQuestionId && !submission && Object.values(validated).some((answer) => answer !== null)) {
      throw new ApiError(400, "invalid_canvas_action", "请从画布提交这个问题的答案。");
    }
    const followup = message === undefined ? undefined : requiredText(message, 2_000, "补充消息");
    const settings = llmSettings(run.modelId);
    run.reasoning ??= selectedReasoning(settings.profile, undefined);
    conversation.modelSelection = { modelId: settings.id, reasoningLevel: run.reasoning?.id ?? null };
    recordSubmission();
    run.waiting.answers = validated;
    run.waiting.message = followup;
    run.focusNodeId = run.waiting.pending.nodeId ?? run.focusNodeId;
    return { conversation, run, settings, archive };
  }

  const input = submission?.message ?? requiredText(message, 2_000, "想法或追问");
  const settings = llmSettings(modelId);
  const reasoning = selectedReasoning(settings.profile, reasoningLevel);
  if (existing) assertIdle(existing);
  const validFocus = (id: string) => existing?.simulation ? existing.simulation.nodes.has(id) : existing && hasCanvasNode(existing, id);
  if (nodeId !== undefined && (typeof nodeId !== "string" || !validFocus(nodeId))) {
    throw new ApiError(400, "invalid_node", "找不到这条研究线索，请重新打开导图。");
  }
  limit(`probe:${session}`, 6, 60);
  const conversation = existing ?? createConversation(session, operationId, input,
    mode === "simulation" || mode === "experiences" ? mode : undefined);
  const focusId = typeof nodeId === "string" ? nodeId : undefined;
  recordSubmission();
  if (conversation.experiences) retirePendingContinuation(conversation.experiences);
  const context = conversation.experiences ? experienceContext(conversation.experiences)
    : conversation.simulation ? mainContext(conversation.simulation, focusId) : "";
  const origin = continuation && input !== continuation.request ? "\n\n发起这条补充的画布邀请\n" + continuation.invitation : "";
  const modelText = context ? input + origin + "\n\n本轮工作台状态\n" + context : input;
  const run: ActiveRun = {
    modelId: settings.id, reasoning, messages: [{ role: "user", content: modelText }], modelCalls: 0,
    focusNodeId: focusId, userTextLength: input.length,
  };
  const archive = { message: input, events: [] as ProbeEvent[] };
  conversation.history.push(archive);
  conversation.modelSelection = { modelId: settings.id, reasoningLevel: reasoning?.id ?? null };
  return { conversation, run, settings, archive, submittedMessage: submission?.message };
}

export async function POST(request: Request, waitUntil?: (task: Promise<void>) => void) {
  const requestedAt = Date.now();
  try {
    const session = await requireSession(request);
    const payload = await readJson(request);
    request.signal.throwIfAborted();
    const operationId = payload.operationId === undefined ? randomUUID() : requiredText(payload.operationId, 64, "操作 ID");
    const store = new ConversationStore(serverEnvironment().DB, session);
    const { conversation, run, settings, archive, submittedMessage } = await prepareRun(session, store, payload, operationId);
    const runId = await store.claim(conversation, operationId);
    conversation.run = run;
    const stop = new AbortController();
    live.set(runId, stop);
    const signal = stop.signal;
    const encoder = new TextEncoder();
    const keepalive = encoder.encode("\n");
    const started: ProbeEvent = { type: "run.start", conversationId: conversation.id, runId,
      ...(submittedMessage && { message: submittedMessage }) };
    archive.events.push(started);
    try {
      await store.save(conversation, run, false);
    } catch (error) {
      live.delete(runId);
      throw error;
    }
    const order = conversation.revision;
    const recording = conversation.experiences && recordProbe({
      runId, startedAt: requestedAt, turnIndex: conversation.history.length - 1, message: archive.message,
    }, payload, operationId);
    let closed = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const work = async () => {
          const startedAt = performance.now();
          const elapsed = () => (run.elapsedMs ?? 0) + Math.round(performance.now() - startedAt);
          const write = (chunk: Uint8Array) => {
            if (closed || request.signal.aborted) return;
            try { controller.enqueue(chunk); }
            catch { closed = true; }
          };
          const capture = (event: ProbeEvent) => {
            const serialized = JSON.stringify(event);
            recording?.event(serialized);
            return encoder.encode(serialized + "\n");
          };
          const send = (event: ProbeEvent) => write(capture(event));
          let saves = Promise.resolve();
          let pending: ProbeEvent[] = [];
          let lastFlush = 0;
          let lastTextId: string | undefined;
          const flush = () => {
            const batch = pending;
            pending = [];
            const saved = saves.then(async () => {
              try {
                await store.save(conversation, run, false);
              } catch (error) {
                // 保存失败不阻塞直播：事件照常下发，归档由下一轮 flush 或末尾保存兜底。
                console.error("probe state save failed", error);
              }
              for (const event of batch) send(event);
              lastFlush = performance.now();
            });
            saves = saved.catch(() => {});
            return saved;
          };
          const emit = async (event: ProbeEvent) => {
            // The current canvas and raw replay frames are stored separately from the transcript.
            const last = archive.events.at(-1);
            if (event.type === "assistant.delta" && last?.type === "assistant.delta" && last.id === event.id) {
              archive.events[archive.events.length - 1] = { ...last, text: last.text + event.text };
            } else if (event.type !== "canvas.update" && event.type !== "simulation.update" && event.type !== "experiences.update") {
              archive.events.push({ ...event });
            }
            pending.push(event);
            // Persist small text batches before publishing them to the browser.
            if (event.type !== "assistant.delta" || event.id !== lastTextId || performance.now() - lastFlush >= 100) await flush();
            if (event.type === "assistant.delta") lastTextId = event.id;
          };
          let terminal: ProbeEvent;
          let waiting: ActiveRun | undefined;
          let checking = false;
          const heartbeat = setInterval(() => {
            if (checking) return;
            checking = true;
            void store.active(conversation.id, true).catch((error) => {
              // 只有确认停机（人工停止或租约失效）才中止；D1 瞬时错误跳过本次心跳。
              if (error instanceof ApiError && error.code === "operation_interrupted") stop.abort();
              else console.error("probe heartbeat failed", error);
            }).finally(() => { checking = false; });
          }, 1000);
          // Keep the browser connection alive even when the upstream has no output.
          const connectionHeartbeat = setInterval(() => write(keepalive), 15_000);
          try {
            send(started);
            if (conversation.simulation) await emit({ type: "simulation.update", simulation: snapshot(conversation.simulation) });
            if (conversation.experiences) await emit({ type: "experiences.update", experiences: conversation.experiences });
            const status = await runProbe(conversation, run, settings, emit, signal,
              flush, () => store.active(conversation.id), emit, payload.streamDetails === true ? send : undefined);
            signal.throwIfAborted();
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
            if (signal.aborted ||
              (error instanceof ApiError && error.code === "operation_interrupted")) {
              terminal = { type: "run.stopped", elapsedMs: elapsed() };
            } else {
              const detail = error instanceof ApiError ? { code: error.code, message: error.message }
                : { code: "probe_failed", message: "本次运行中断，请在 Agent 状态中查看调用轨迹。" };
              terminal = { type: "run.error", error: detail, elapsedMs: elapsed() };
            }
          }
          try {
            await saves;
            archive.events.push(terminal);
            await store.save(conversation, waiting, true);
            for (const event of pending) send(event);
          } catch (error) {
            terminal = error instanceof ApiError && error.code === "operation_interrupted"
              ? { type: "run.stopped", elapsedMs: elapsed() }
              : { type: "run.error", error: { code: "save_failed", message: "保存未完成，请刷新探索记录后重试。" } };
          }
          try {
            const chunk = capture(terminal);
            const tape = recording?.finish();
            if (tape) await store.saveReplay(conversation.id, runId, order, tape).catch(() => {});
            write(chunk);
          } finally {
            clearInterval(heartbeat);
            clearInterval(connectionHeartbeat);
            live.delete(runId);
            if (!closed && !request.signal.aborted) controller.close();
          }
        };
        const task = work();
        waitUntil?.(task);
        return task;
      },
      cancel() { closed = true; },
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
    const conversation = await store.load(conversationId);
    if (await store.stop(conversationId, id, Boolean(conversation.experiences))) live.get(id)?.abort();
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
