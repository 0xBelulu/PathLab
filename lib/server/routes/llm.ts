import { ApiError, guard, json, ndjson, readJson, requiredText } from "@/lib/server/http";
import { isDeepSeekFlash } from "@/lib/model-usage";
import { requireDailyBudget } from "@/lib/server/daily-budget";
import { complete, llmSettings } from "@/lib/server/llm";
import { limit } from "@/lib/server/rate-limit";
import { requireSession } from "@/lib/server/session";

export function POST(request: Request) {
  return guard(async () => {
    const session = await requireSession(request);
    const { prompt, modelId, stream } = await readJson(request);
    const content = requiredText(prompt, 1500, "提示词");
    limit(`llm:${session}`, 8, 60);
    limit("llm:all", 120, 3600);
    const settings = llmSettings(modelId);
    const messages = [{ role: "user" as const, content }];
    if (stream !== true) return json(await complete(messages, settings, undefined, session));
    if (isDeepSeekFlash(settings.model)) await requireDailyBudget(session);

    const disconnected = new AbortController();
    const signal = AbortSignal.any([request.signal, disconnected.signal]);
    signal.throwIfAborted();
    const encoder = new TextEncoder();
    return ndjson(new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (event: object) => {
          if (!signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        };
        try {
          const { model } = await complete(messages, settings, {
            signal, onText: (text) => emit({ type: "assistant.delta", text }),
          }, session);
          emit({ type: "llm.end", model });
        } catch (error) {
          const detail = error instanceof ApiError ? { code: error.code, message: error.message }
            : { code: "internal_error", message: "服务暂时不可用，请稍后重试。" };
          emit({ type: "llm.error", error: detail });
        } finally {
          if (!disconnected.signal.aborted) controller.close();
        }
      },
      cancel() { disconnected.abort(); },
    }));
  });
}
