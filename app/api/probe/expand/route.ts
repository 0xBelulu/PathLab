import { findConversation } from "@/lib/server/agent/conversations";
import { snapshot } from "@/lib/server/agent/simulation";
import { expandChoice, requireSimulation, retrySearch } from "@/lib/server/agent/simulation-jobs";
import { ApiError, errorResponse, ndjson, readJson, requiredText } from "@/lib/server/http";
import { llmSettings } from "@/lib/server/llm";
import { selectedReasoning } from "@/lib/server/llm-profiles";
import { requireSession } from "@/lib/server/session";
import type { ProbeEvent } from "@/lib/probe-events";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const input = await readJson(request);
    const conversation = findConversation(session, input.conversationId);
    const simulation = requireSimulation(conversation);
    const retry = input.action === "search";
    const nodeId = requiredText(input.nodeId, 64, "节点 ID");
    request.signal.throwIfAborted();
    const job = retry ? { scene: Promise.resolve(), done: retrySearch(conversation, nodeId) } : (() => {
      const settings = llmSettings(input.modelId ?? conversation.modelSelection?.modelId);
      return expandChoice(conversation, nodeId, requiredText(input.choiceId, 64, "选择 ID"),
        settings, selectedReasoning(settings.profile, input.reasoningLevel));
    })();
    let closed = false;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: ProbeEvent) => {
          if (!closed && !request.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        };
        try {
          send({ type: "simulation.update", simulation: snapshot(simulation) });
          await job.scene;
          send({ type: "simulation.update", simulation: snapshot(simulation) });
          await job.done;
          send({ type: "simulation.update", simulation: snapshot(simulation) });
          send({ type: "run.end" });
        } catch (error) {
          send({ type: "simulation.update", simulation: snapshot(simulation) });
          send({ type: "run.error", error: error instanceof ApiError
            ? { code: error.code, message: error.message }
            : { code: "expand_failed", message: "展开尚未完成，请重试。" } });
        } finally {
          if (!closed) controller.close();
        }
      },
      cancel() { closed = true; },
    });
    return ndjson(stream);
  } catch (error) {
    return errorResponse(error);
  }
}
