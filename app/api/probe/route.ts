import { runProbe } from "@/lib/server/agent/run";
import {
  assertIdle, createConversation, findConversation, type ActiveRun,
} from "@/lib/server/agent/conversations";
import { validateQuestionAnswers } from "@/lib/server/agent/tools";
import { hasCanvasNode } from "@/lib/server/agent/canvas";
import { ApiError, errorResponse, readJson, requiredText } from "@/lib/server/http";
import { limit } from "@/lib/server/rate-limit";
import { requireSession } from "@/lib/server/session";
import { llmSettings } from "@/lib/server/llm";
import { selectedReasoning } from "@/lib/server/llm-profiles";
import type { ProbeEvent } from "@/lib/probe-events";

export const runtime = "nodejs";

function prepareRun(session: string, payload: Record<string, unknown>) {
  const { message, conversationId, modelId, reasoningLevel, questionId, answers, nodeId } = payload;
  if (questionId !== undefined || answers !== undefined) {
    const conversation = findConversation(session, conversationId);
    assertIdle(conversation);
    const run = conversation.run;
    const archive = conversation.history.at(-1);
    if (!run?.waiting || !archive || questionId !== run.waiting.pending.id) {
      throw new ApiError(409, "question_stale", "这组问题已处理或失效，请重新打开研究记录。");
    }
    const validated = validateQuestionAnswers(answers, run.waiting.pending.questions);
    const settings = llmSettings(run.modelId);
    run.waiting.answers = validated;
    run.focusNodeId = run.waiting.pending.nodeId ?? run.focusNodeId;
    return { conversation, run, settings, archive };
  }

  const input = requiredText(message, 2_000, "想法或追问");
  const settings = llmSettings(modelId);
  const reasoning = selectedReasoning(settings.profile, reasoningLevel);
  const existing = conversationId === undefined ? undefined : findConversation(session, conversationId);
  if (existing) {
    assertIdle(existing);
    if (existing.run?.waiting) throw new ApiError(409, "answers_required", "请先回答当前研究提问。");
  }
  if (nodeId !== undefined && (!existing || typeof nodeId !== "string" || !hasCanvasNode(existing, nodeId))) {
    throw new ApiError(400, "invalid_node", "找不到这条研究线索，请重新打开导图。");
  }
  limit(`probe:${session}`, 6, 60);
  const conversation = existing ?? createConversation(session, input);
  const run: ActiveRun = {
    modelId: settings.id, reasoning, messages: [{ role: "user", content: input }], searchCalls: 0, modelCalls: 0,
    focusNodeId: typeof nodeId === "string" ? nodeId : undefined,
  };
  const archive = { message: input, events: [] as ProbeEvent[] };
  conversation.history.push(archive);
  conversation.modelSelection = { modelId: settings.id, reasoningLevel: reasoning?.id ?? null };
  return { conversation, run, settings, archive };
}

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const { conversation, run, settings, archive } = prepareRun(session, await readJson(request));
    conversation.busy = true;
    conversation.updatedAt = Date.now();
    conversation.run = run;
    const abort = new AbortController();
    const signal = AbortSignal.any([request.signal, abort.signal, AbortSignal.timeout(settings.profile.runTimeoutMs)]);
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const startedAt = performance.now();
        const elapsed = () => (run.elapsedMs ?? 0) + Math.round(performance.now() - startedAt);
        const emit = (event: ProbeEvent) => {
          // The current canvas is stored separately from the replayable transcript.
          if (event.type !== "canvas.update") archive.events.push(event);
          if (!abort.signal.aborted && !request.signal.aborted) {
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          }
        };
        try {
          emit({ type: "run.start", conversationId: conversation.id });
          const status = await runProbe(conversation, run, settings, emit, signal);
          const elapsedMs = elapsed();
          if (status === "waiting" && run.waiting) {
            run.elapsedMs = elapsedMs;
            emit({ type: "run.waiting", ...run.waiting.pending, elapsedMs });
          } else {
            delete conversation.run;
            emit({ type: "run.end", elapsedMs });
          }
        } catch (error) {
          delete conversation.run;
          const detail = error instanceof ApiError ? { code: error.code, message: error.message }
            : { code: "probe_failed", message: "本次运行中断，请查看调用轨迹。" };
          emit({ type: "run.error", error: detail, elapsedMs: elapsed() });
        } finally {
          conversation.busy = false;
          conversation.updatedAt = Date.now();
          if (!abort.signal.aborted) controller.close();
        }
      },
      cancel() { abort.abort(); },
    });
    return new Response(body, { headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    } });
  } catch (error) {
    return errorResponse(error);
  }
}
