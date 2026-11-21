import { ConversationStore } from "../agent/conversation-store";
import { serverEnvironment } from "../environment";
import { snapshot } from "@/lib/server/agent/simulation";
import { expandChoice, requireSimulation, retrySearch } from "@/lib/server/agent/simulation-jobs";
import { ApiError, errorResponse, ndjson, readJson, requiredText } from "@/lib/server/http";
import { llmSettings } from "@/lib/server/llm";
import { selectedReasoning } from "@/lib/server/llm-profiles";
import { requireSession } from "@/lib/server/session";
import type { ProbeEvent } from "@/lib/probe-events";

export async function POST(request: Request, waitUntil?: (task: Promise<void>) => void) {
  try {
    const session = await requireSession(request);
    const input = await readJson(request);
    const store = new ConversationStore(serverEnvironment().DB, session);
    const conversation = await store.load(input.conversationId);
    const simulation = requireSimulation(conversation);
    const retry = input.action === "search";
    const nodeId = requiredText(input.nodeId, 64, "节点 ID");
    request.signal.throwIfAborted();
    const operationId = input.operationId === undefined ? crypto.randomUUID() : requiredText(input.operationId, 64, "操作 ID");
    await store.claim(conversation, operationId);
    const createJob = () => {
      if (retry) return { scene: Promise.resolve(), done: retrySearch(conversation, nodeId) };
      const settings = llmSettings(input.modelId ?? conversation.modelSelection?.modelId);
      return expandChoice(conversation, nodeId, requiredText(input.choiceId, 64, "选择 ID"),
        settings, selectedReasoning(settings.profile, input.reasoningLevel), () => store.active(conversation.id, true));
    };
    let job;
    try {
      job = createJob();
    } catch (error) {
      await store.save(conversation, conversation.run, true);
      throw error;
    }
    let closed = false;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: ProbeEvent) => {
          if (!closed && !request.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        };
        const work = async () => {
          try {
            send({ type: "simulation.update", simulation: snapshot(simulation) });
            await job.scene;
            await store.save(conversation, conversation.run, false);
            send({ type: "simulation.update", simulation: snapshot(simulation) });
            await job.done;
            await store.save(conversation, conversation.run, true);
            send({ type: "simulation.update", simulation: snapshot(simulation) });
            send({ type: "run.end" });
          } catch (error) {
            const saved = await store.save(conversation, conversation.run, true).then(() => true, () => false);
            if (saved) send({ type: "simulation.update", simulation: snapshot(simulation) });
            send({ type: "run.error", error: error instanceof ApiError
              ? { code: error.code, message: error.message }
              : { code: "expand_failed", message: "展开尚未完成，请重试。" } });
          } finally {
            if (!closed) controller.close();
          }
        };
        const task = work();
        // 客户端断开后也要保证保存完成，否则展开结果会随租约过期丢弃。
        waitUntil?.(task.catch(() => {}));
        return task;
      },
      cancel() { closed = true; },
    });
    return ndjson(stream);
  } catch (error) {
    return errorResponse(error);
  }
}
