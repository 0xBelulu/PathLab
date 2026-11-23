import type { ProbeEvent } from "@/lib/probe-events";
import { ApiError } from "../http";
import type { llmSettings } from "../llm";
import type { ConversationStore } from "./conversation-store";
import { summarize, type ActiveRun, type Conversation } from "./conversations";
import type { recordProbe } from "./probe-recording";
import { runProbe } from "./run";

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
  let closed = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const work = async () => {
        const startedAt = performance.now();
        const elapsed = () => (run.elapsedMs ?? 0) + Math.round(performance.now() - startedAt);
        const write = (chunk: Uint8Array) => {
          if (closed || requestSignal.aborted) return;
          try { controller.enqueue(chunk); }
          catch { closed = true; }
        };
        const capture = (event: ProbeEvent) => {
          const serialized = JSON.stringify(event);
          recording.event(serialized);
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
              await store.save(conversation, false);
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
          } else if (event.type !== "experiences.update") {
            archive.events.push({ ...event });
          }
          pending.push(event);
          // Persist small text batches before publishing them to the browser.
          if (event.type !== "assistant.delta" || event.id !== lastTextId || performance.now() - lastFlush >= 100) await flush();
          if (event.type === "assistant.delta") lastTextId = event.id;
        };
        let terminal: ProbeEvent;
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
          await emit({ type: "experiences.update", experiences: conversation.experiences, conversation: summarize(conversation) });
          await runProbe(conversation, run, settings, emit, signal,
            flush, () => store.active(conversation.id), emit, streamDetails ? send : undefined);
          signal.throwIfAborted();
          terminal = { type: "run.end", elapsedMs: elapsed() };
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
          await store.save(conversation, true);
          for (const event of pending) send(event);
        } catch (error) {
          terminal = error instanceof ApiError && error.code === "operation_interrupted"
            ? { type: "run.stopped", elapsedMs: elapsed() }
            : { type: "run.error", error: { code: "save_failed", message: "保存未完成，请刷新探索记录后重试。" } };
          // 首次终态保存失败时再试一次，避免历史缺少终帧。
          try { await store.save(conversation, true); } catch { /* 保持原兜底语义 */ }
        }
        try {
          const chunk = capture(terminal);
          const tape = recording.finish();
          if (tape) await store.saveReplay(conversation.id, runId, order, tape).catch(() => {});
          write(chunk);
        } finally {
          clearInterval(heartbeat);
          clearInterval(connectionHeartbeat);
          live.delete(runId);
          if (!closed && !requestSignal.aborted) controller.close();
        }
      };
      const task = work();
      waitUntil?.(task);
      return task;
    },
    cancel() { closed = true; },
  });
}
