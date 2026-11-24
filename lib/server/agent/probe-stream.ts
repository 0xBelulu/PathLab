import type { ProbeEvent } from "@/lib/probe-events";
import { ApiError } from "../http";
import type { llmSettings } from "../llm";
import type { ConversationStore } from "./conversation-store";
import { summarize, type ActiveRun, type Conversation } from "./conversations";
import type { recordProbe } from "./probe-recording";
import { runProbe } from "./run";

const textCheckpointMs = 1_000;

function leaseLost(error: unknown) {
  return error instanceof ApiError && error.code === "operation_interrupted";
}

export function createProbeStream({
  store, conversation, run, settings, started, archive, recording, runId, order, stop, signal, requestSignal, streamDetails, live, waitUntil,
}: {
  store: ConversationStore;
  conversation: Conversation;
  run: ActiveRun;
  settings: ReturnType<typeof llmSettings>;
  started: ProbeEvent;
  archive: { message: string; events: ProbeEvent[] };
  recording: ReturnType<typeof recordProbe>;
  runId: string;
  order: number;
  stop: AbortController;
  signal: AbortSignal;
  requestSignal: AbortSignal;
  streamDetails: boolean;
  live: Map<string, AbortController>;
  waitUntil?: (task: Promise<void>) => void;
}) {
  const encoder = new TextEncoder();
  const keepalive = encoder.encode("\n");
  const openedAt = performance.now();
  let lastSentAt: number | undefined;
  let closed = false;
  let terminalSent = false;
  function disconnect() {
    if (closed) return;
    closed = true;
    if (terminalSent) return;
    const now = performance.now();
    console.warn("probe browser stream disconnected", { runId, elapsedMs: Math.round(now - openedAt),
      ...(lastSentAt !== undefined && { sinceLastSentMs: Math.round(now - lastSentAt) }) });
  }
  return new ReadableStream<Uint8Array>({
    start(controller) {
      requestSignal.addEventListener("abort", disconnect, { once: true });
      const work = async () => {
        const startedAt = performance.now();
        const elapsed = () => (run.elapsedMs ?? 0) + Math.round(performance.now() - startedAt);
        const write = (chunk: Uint8Array) => {
          if (closed || requestSignal.aborted) return;
          try {
            controller.enqueue(chunk);
            lastSentAt = performance.now();
          } catch { disconnect(); }
        };
        const capture = (event: ProbeEvent) => {
          const serialized = JSON.stringify(event);
          recording.event(serialized);
          return encoder.encode(serialized + "\n");
        };
        const send = (event: ProbeEvent) => write(capture(event));
        let saves = Promise.resolve();
        const pending: ProbeEvent[] = [];
        let lastFlush = 0;
        let lastTextId: string | undefined;
        const flush = () => {
          const saved = saves.then(async () => {
            const count = pending.length;
            if (!count) return;
            try {
              await store.save(conversation, false);
            } catch (error) {
              if (leaseLost(error)) throw error;
              console.error("probe state save failed", { runId }, error);
              throw new ApiError(503, "save_failed", "保存进度时遇到问题，请同步后继续本轮。");
            }
            for (const event of pending.splice(0, count)) send(event);
            lastFlush = performance.now();
          });
          saves = saved.catch(() => {});
          return saved;
        };
        const emit = async (event: ProbeEvent, defer?: true) => {
          if (event.type === "experiences.update") {
            // tool.finish has already committed this canvas and its matching tool result.
            send(event);
            return;
          }
          const last = archive.events.at(-1);
          if (event.type === "assistant.delta" && last?.type === "assistant.delta" && last.id === event.id) {
            archive.events[archive.events.length - 1] = { ...last, text: last.text + event.text };
          } else {
            archive.events.push({ ...event });
          }
          pending.push(event);
          // Persist small text batches before publishing them to the browser.
          if (!defer && (event.type !== "assistant.delta" || event.id !== lastTextId || performance.now() - lastFlush >= textCheckpointMs)) {
            await flush();
          }
          if (event.type === "assistant.delta") lastTextId = event.id;
        };
        let terminal: ProbeEvent;
        let checking = false;
        // Poll D1 for cross-isolate stops and lease renewal, independently of the response heartbeat.
        const leaseHeartbeat = setInterval(() => {
          if (checking) return;
          checking = true;
          void store.active(conversation.id, true).catch((error) => {
            // 只有确认停机（人工停止或租约失效）才中止；D1 瞬时错误跳过本次心跳。
            if (leaseLost(error)) stop.abort();
            else console.error("probe lease heartbeat failed", { runId }, error);
          }).finally(() => { checking = false; });
        }, 5_000);
        // Keep the browser connection alive even when the upstream has no output.
        const connectionHeartbeat = setInterval(() => write(keepalive), 15_000);
        try {
          send(started);
          // The starting canvas was already saved by POST before opening the stream.
          send({ type: "experiences.update", experiences: conversation.experiences, conversation: summarize(conversation) });
          await runProbe(conversation, run, settings, emit, signal,
            () => store.active(conversation.id), streamDetails ? send : undefined);
          signal.throwIfAborted();
          conversation.run = undefined;
          terminal = { type: "run.end", elapsedMs: elapsed() };
        } catch (error) {
          if (signal.aborted || leaseLost(error)) {
            terminal = { type: "run.stopped", elapsedMs: elapsed() };
          } else {
            const detail = error instanceof ApiError ? { code: error.code, message: error.message }
              : { code: "probe_failed", message: "本次运行中断，请在 Agent 状态中查看调用轨迹。" };
            terminal = { type: "run.error", error: detail, elapsedMs: elapsed() };
          }
        }
        clearInterval(leaseHeartbeat);
        try {
          await saves;
          archive.events.push(terminal);
          try {
            await store.save(conversation, true);
          } catch (error) {
            if (leaseLost(error)) throw error;
            await store.save(conversation, true);
          }
          for (const event of pending) send(event);
        } catch (error) {
          if (!leaseLost(error)) console.error("probe terminal save failed", { runId }, error);
          terminal = leaseLost(error)
            ? { type: "run.stopped", elapsedMs: elapsed() }
            : { type: "run.error", error: { code: "save_failed", message: "保存进度时遇到问题，请同步后继续本轮。" } };
        }
        try {
          if (terminal.type === "run.error") console.warn("probe run failed", { runId, code: terminal.error.code, elapsedMs: elapsed() });
          const chunk = capture(terminal);
          const tape = recording.finish();
          if (tape) await store.saveReplay(conversation.id, runId, order, tape).catch(() => {});
          write(chunk);
          terminalSent = true;
        } finally {
          requestSignal.removeEventListener("abort", disconnect);
          clearInterval(connectionHeartbeat);
          live.delete(runId);
          if (!closed && !requestSignal.aborted) controller.close();
        }
      };
      const task = work();
      waitUntil?.(task);
      return task;
    },
    cancel: disconnect,
  });
}
