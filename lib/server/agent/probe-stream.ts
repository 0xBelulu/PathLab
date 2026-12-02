import type { ProbeEvent } from "@/lib/probe-events";
import { recordDiagnostic } from "../diagnostics";
import { ApiError } from "../http";
import type { llmSettings } from "../llm";
import type { ConversationStore } from "./conversation-store";
import { summarize, type ActiveRun, type Conversation } from "./conversations";
import type { recordProbe } from "./probe-recording";
import { runProbe } from "./run";

const leaseVerifySkipMs = 6_000;
const leaseHeartbeatMs = 8_000;
const connectionHeartbeatMs = 10_000;
const disconnectStopMs = 24_000;

function leaseLost(error: unknown) {
  return error instanceof ApiError && error.code === "operation_interrupted";
}

function describeSaveError(error: unknown) {
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return `保存进度失败（${detail}）`;
}

export function createProbeStream({
  store, conversation, run, settings, started, archive, recording, runId, order,
  stop, signal, requestSignal, streamDetails, live, waitUntil, baseD1Queries = 0, rayId,
}: {
  store: ConversationStore;
  conversation: Conversation;
  run: ActiveRun;
  settings: ReturnType<typeof llmSettings>;
  started: Extract<ProbeEvent, { type: "run.start" }>;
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
  baseD1Queries?: number;
  rayId?: string;
}) {
  const encoder = new TextEncoder();
  const keepalive = encoder.encode("\n");
  const openedAt = performance.now();
  let lastSentAt: number | undefined;
  let closed = false;
  let terminalSent = false;
  let disconnectTimedOut = false;
  let disconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let modelD1Queries = 0;
  function disconnect() {
    if (closed) return;
    closed = true;
    if (terminalSent) return;
    const now = performance.now();
    console.warn("probe browser stream disconnected", { runId, elapsedMs: Math.round(now - openedAt),
      ...(lastSentAt !== undefined && { sinceLastSentMs: Math.round(now - lastSentAt) }) });
    // Avoid waiting for Cloudflare's 30s post-disconnect hard kill, which leaves a stale lock.
    disconnectTimer ??= setTimeout(() => {
      if (terminalSent || signal.aborted) return;
      disconnectTimedOut = true;
      stop.abort();
    }, disconnectStopMs);
  }
  return new ReadableStream<Uint8Array>({
    start(controller) {
      requestSignal.addEventListener("abort", disconnect, { once: true });
      const work = async () => {
        const startedAt = performance.now();
        const previousElapsedMs = run.elapsedMs ?? 0;
        const sliceElapsedMs = () => Math.round(performance.now() - startedAt);
        const elapsed = () => previousElapsedMs + sliceElapsedMs();
        const totalD1Queries = () => baseD1Queries + store.queries + modelD1Queries;
        const write = (chunk: Uint8Array) => {
          if (closed || requestSignal.aborted) return;
          try {
            controller.enqueue(chunk);
            lastSentAt = performance.now();
          } catch { disconnect(); }
        };
        const capture = (event: ProbeEvent) => {
          // 归档事件由 ConversationStore 统一缓存序列化文本，避免大模型请求与回执重复 stringify。
          const serialized = event.type === "experiences.update" ? JSON.stringify(event) : store.serializeEvent(event);
          recording.event(serialized);
          return encoder.encode(serialized + "\n");
        };
        const send = (event: ProbeEvent) => write(capture(event));
        let saves = Promise.resolve();
        let saveErrored = false;
        let saveErrorDetail: string | undefined;
        const pending: ProbeEvent[] = [];
        const flush = () => {
          const saved = saves.then(async () => {
            const count = pending.length;
            if (!count) return;
            try {
              await store.save(conversation, false);
            } catch (error) {
              if (leaseLost(error)) throw error;
              saveErrored = true;
              saveErrorDetail ??= describeSaveError(error);
              console.error("probe state save failed", { runId }, error);
              throw new ApiError(503, "save_failed", "保存进度时遇到问题，请同步后继续本轮。");
            }
            for (const event of pending.splice(0, count)) send(event);
          });
          saves = saved.catch(() => {});
          return saved;
        };
        const emit = async (event: ProbeEvent, mode?: true | "stream") => {
          if (event.type === "experiences.update") {
            // tool.finish has already committed this canvas and its matching tool result.
            send(event);
            return;
          }
          const last = archive.events.at(-1);
          if (event.type === "assistant.delta" && last?.type === "assistant.delta" && last.id === event.id) {
            archive.events[archive.events.length - 1] = { ...last, text: last.text + event.text };
          } else {
            // 仅对会合并的文本增量保留拷贝，其余事件直接复用引用以命中 store.serializeEvent 缓存。
            archive.events.push(event.type === "assistant.delta" ? { ...event } : event);
          }
          if (mode === "stream" || (event.type === "assistant.delta" && mode !== true)) {
            // Stream text and intermediate parallel search results immediately; the batch/step flush persists them.
            send(event);
            return;
          }
          pending.push(event);
          if (mode !== true) await flush();
        };
        let terminal: ProbeEvent;
        let checking = false;
        const verifyActive = () => Date.now() - store.lastVerifiedAt < leaseVerifySkipMs
          ? Promise.resolve() : store.active(conversation.id);
        // Poll D1 for cross-isolate stops and lease renewal, skipping redundant reads right after a save.
        const leaseHeartbeat = setInterval(() => {
          if (checking || Date.now() - store.lastVerifiedAt < leaseVerifySkipMs) return;
          checking = true;
          void store.active(conversation.id, true).catch((error) => {
            // 只有确认停机（人工停止或租约失效）才中止；D1 瞬时错误跳过本次心跳。
            if (leaseLost(error)) stop.abort();
            else console.error("probe lease heartbeat failed", { runId }, error);
          }).finally(() => { checking = false; });
        }, leaseHeartbeatMs);
        // Keep the browser connection alive even when the upstream has no output.
        const connectionHeartbeat = setInterval(() => write(keepalive), connectionHeartbeatMs);
        try {
          send(started);
          // 自动接力沿用上一片已推送的画布，省去再次序列化整份快照。
          if (!started.resume?.handoff) {
            send({ type: "experiences.update", experiences: conversation.experiences, conversation: summarize(conversation) });
          }
          const outcome = await runProbe(conversation, run, settings, emit, signal,
            verifyActive, streamDetails ? send : undefined, (count) => { modelD1Queries += count; });
          signal.throwIfAborted();
          if (outcome === "handoff") {
            run.handoffs = (run.handoffs ?? 0) + 1;
            terminal = { type: "run.handoff", runId, elapsedMs: elapsed() };
          } else {
            conversation.run = undefined;
            terminal = { type: "run.end", elapsedMs: elapsed() };
          }
        } catch (error) {
          if (disconnectTimedOut) {
            terminal = { type: "run.error", error: { code: "run_interrupted", message: "连接已中断，已保存进度，可点击继续。" }, elapsedMs: elapsed() };
          } else if (signal.aborted || leaseLost(error)) {
            terminal = { type: "run.stopped", elapsedMs: elapsed() };
          } else {
            const detail = error instanceof ApiError ? { code: error.code, message: error.message }
              : { code: "probe_failed", message: "本次运行中断，请在 Agent 状态中查看调用轨迹。" };
            terminal = { type: "run.error", error: detail, elapsedMs: elapsed() };
          }
        }
        clearInterval(leaseHeartbeat);
        clearTimeout(disconnectTimer);
        try {
          await saves;
          if (conversation.run) run.elapsedMs = terminal.elapsedMs;
          archive.events.push(terminal);
          try {
            await store.save(conversation, true);
          } catch (error) {
            if (leaseLost(error) || saveErrored) throw error;
            await store.save(conversation, true);
          }
          for (const event of pending) send(event);
        } catch (error) {
          if (leaseLost(error)) {
            terminal = { type: "run.stopped", elapsedMs: elapsed() };
          } else {
            saveErrorDetail ??= describeSaveError(error);
            console.error("probe terminal save failed", { runId }, error);
            await store.interrupt?.(conversation.id, runId).catch(() => {});
            terminal = { type: "run.error", error: { code: "save_failed", message: "保存进度时遇到问题，请同步后继续本轮。" }, elapsedMs: elapsed() };
          }
          archive.events[archive.events.length - 1] = terminal;
        }
        try {
          const failureElapsedMs = sliceElapsedMs();
          const sinceLastMs = lastSentAt === undefined ? undefined : performance.now() - lastSentAt;
          if (terminal.type === "run.error") {
            console.warn("probe run failed", { runId, code: terminal.error.code, elapsedMs: failureElapsedMs, turnElapsedMs: elapsed() });
          }
          const chunk = capture(terminal);
          const handoff = terminal.type === "run.handoff";
          if (handoff) {
            // 断点和租约已提交，浏览器可以接力，录制由 waitUntil 保留的任务写入。
            terminalSent = true;
            write(chunk);
            clearInterval(connectionHeartbeat);
          }
          const tape = recording.finish();
          if (tape) await store.saveReplay(conversation.id, runId, order, tape, conversation.history.length - 1).catch(() => {});
          if (!handoff) {
            terminalSent = true;
            write(chunk);
          }
          if (terminal.type === "run.error") {
            await recordDiagnostic({
              source: "server",
              code: terminal.error.code,
              message: terminal.error.code === "save_failed" ? (saveErrorDetail ?? terminal.error.message) : terminal.error.message,
              owner: conversation.session,
              conversationId: conversation.id,
              runId,
              elapsedMs: failureElapsedMs,
              sinceLastMs,
              d1Queries: totalD1Queries(),
              rayId,
            });
          }
        } finally {
          requestSignal.removeEventListener("abort", disconnect);
          clearInterval(connectionHeartbeat);
          clearTimeout(disconnectTimer);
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
