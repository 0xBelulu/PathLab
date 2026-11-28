import type { ConversationDetail, ProbeEvent } from "@/lib/probe-events";

export class ApiRequestError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

type RequestOptions = { signal?: AbortSignal; timeoutMs?: number };
const probeIdleTimeoutMs = 60_000;

export function conversationPath(id: string) {
  return `/api/conversations?id=${encodeURIComponent(id)}`;
}

function forwardAbort(source: AbortSignal | undefined, target: AbortController) {
  const abort = () => target.abort(source?.reason);
  if (source?.aborted) abort();
  else source?.addEventListener("abort", abort, { once: true });
  return () => source?.removeEventListener("abort", abort);
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void promise.catch(() => {});
    return Promise.reject(signal.reason);
  }
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

export async function api<T>(path: string, body?: object, method = "GET", accountId?: string, options: RequestOptions = {}): Promise<T> {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(new ApiRequestError(408, "request_timeout", "请求超时，请重试。")), options.timeoutMs ?? 15_000);
  const detach = forwardAbort(options.signal, deadline);
  const signal = deadline.signal;
  try {
    const response = await abortable(fetch(path, {
      method,
      signal,
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        ...(accountId && { "X-PathLab-Account": accountId }),
        ...(body && { "Content-Type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
    }), signal);
    const data = await abortable(response.json().catch(() => null), signal);
    if (!response.ok || !data) {
      const message = response.ok ? "服务端响应不完整，请重新同步。" : `请求失败（HTTP ${response.status}），请稍后重试。`;
      throw new ApiRequestError(response.status, data?.error?.code ?? "request_failed", data?.error?.message || message);
    }
    return data as T;
  } finally {
    clearTimeout(timer);
    detach();
  }
}

export class ProbeRequestError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export function isRunTerminal(event: ProbeEvent) {
  return event.type === "run.end" || event.type === "run.error" || event.type === "run.stopped";
}

export function probeRecovery(error: unknown, started: boolean, resuming: boolean) {
  if (resuming && error instanceof ProbeRequestError &&
      ["conversation_busy", "resume_unavailable", "conversation_missing"].includes(error.code)) return "sync";
  if (started || !(error instanceof ProbeRequestError) || error.code === "internal_error" || error.code.startsWith("stream_") ||
      ["operation_duplicate", "session_required", "session_changed"].includes(error.code)) return "interrupted";
}

export type ProbeRecoveryPlan = {
  conversationId: string;
  operationId: string;
  runId?: string;
  remainingAttempts: number;
};

export function recoveryRunId(conversation: ConversationDetail, plan: ProbeRecoveryPlan) {
  if (conversation.id !== plan.conversationId || conversation.status !== "ready" || !conversation.resumableRunId) return;
  const events = conversation.turns.at(-1)?.events;
  if (events?.at(-1)?.type !== "run.stopped" && events?.some((event) => event.type === "run.start" &&
      ((plan.runId !== undefined && event.runId === plan.runId) || event.operationId === plan.operationId))) {
    return conversation.resumableRunId;
  }
}

export function shouldRecoverProbeError(code: string) {
  return ["run_interrupted", "save_failed", "upstream_timeout", "upstream_unreachable", "upstream_response"].includes(code);
}

export type ProbeInterruptInfo = {
  code: string;
  message: string;
  status?: number;
  rayId?: string;
  runId?: string;
  elapsedMs: number;
  sinceLastReceivedMs?: number;
};

export async function readProbe(
  body: object,
  signal: AbortSignal,
  onEvent: (event: ProbeEvent) => void,
  path = "/api/probe",
  accountId?: string,
  timeouts: { connect?: number; idle?: number; total?: number } = {},
  onInterrupt?: (info: ProbeInterruptInfo) => void,
) {
  const startedAt = performance.now();
  let lastReceivedAt: number | undefined;
  let runId: string | undefined;
  let response: Response | undefined;
  const deadline = new AbortController();
  const detach = forwardAbort(signal, deadline);
  const requestSignal = deadline.signal;
  const totalTimer = timeouts.total === undefined ? undefined
    : setTimeout(() => deadline.abort(new ProbeRequestError("stream_timeout", "本次连接等待超时，正在核对已保存的进度。")), timeouts.total);
  const connectTimer = setTimeout(() => deadline.abort(new ProbeRequestError("stream_connect_timeout", "提交尚未收到确认，正在核对是否已送达。")), timeouts.connect ?? probeIdleTimeoutMs);
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => deadline.abort(new ProbeRequestError("stream_idle_timeout", "连接长时间没有更新，正在核对已保存的进度。")), timeouts.idle ?? probeIdleTimeoutMs);
  };
  try {
    response = await abortable(fetch(path, {
      method: "POST",
      credentials: "same-origin",
      signal: requestSignal,
      headers: {
        "Content-Type": "application/json", Accept: "application/x-ndjson",
        ...(accountId && { "X-PathLab-Account": accountId }),
      },
      body: JSON.stringify(body),
    }), requestSignal);
    if (!response.ok || !response.body) {
      const data = await abortable(response.json().catch(() => null), requestSignal);
      if (!data?.error?.code && (response.status === 408 || response.status >= 500)) {
        throw new ProbeRequestError("stream_gateway_error", "连接暂时不可用，正在核对已保存的进度。");
      }
      throw new ProbeRequestError(data?.error?.code ?? "request_failed", data?.error?.message ?? `请求失败（HTTP ${response.status}），请稍后重试。`);
    }

    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    function emit(line: string) {
      // 空行是服务端保活帧，也证明连接健在，同样要清掉连接超时。
      if (!line.trim()) { clearTimeout(connectTimer); return; }
      const event = JSON.parse(line) as ProbeEvent;
      clearTimeout(connectTimer);
      if (event.type === "run.start") runId = event.runId;
      onEvent(event);
      if (event.type === "run.handoff" || isRunTerminal(event)) return event;
    }

    resetIdle();
    for (;;) {
      const { done, value } = await abortable(reader.read(), requestSignal);
      if (value?.length) lastReceivedAt = performance.now();
      resetIdle();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const terminal = emit(line);
        if (terminal) return terminal;
      }
      if (done) break;
    }
    const terminal = emit(buffer);
    if (terminal) return terminal;
    throw new ProbeRequestError("stream_closed", "连接已中断，已收到的记录仍然可见。");
  } catch (error) {
    if (!signal.aborted) {
      const now = performance.now();
      const code = error instanceof ProbeRequestError ? error.code : error instanceof Error ? error.name : "stream_failed";
      const message = error instanceof Error ? error.message : "连接中断";
      const rayId = response?.headers.get("cf-ray") ?? undefined;
      const elapsedMs = Math.round(now - startedAt);
      const sinceLastReceivedMs = lastReceivedAt === undefined ? undefined : Math.round(now - lastReceivedAt);
      console.warn("PathLab 探索流中断", { runId, status: response?.status, rayId, code, elapsedMs,
        ...(sinceLastReceivedMs !== undefined && { sinceLastReceivedMs }) });
      onInterrupt?.({ code, message, status: response?.status, rayId, runId, elapsedMs, sinceLastReceivedMs });
    }
    throw error;
  } finally {
    clearTimeout(totalTimer);
    clearTimeout(connectTimer);
    clearTimeout(idleTimer);
    detach();
    if (reader) {
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }
}

export async function readProbeTurn(
  initial: Record<string, unknown> & { conversationId?: string },
  signal: AbortSignal,
  onEvent: (event: ProbeEvent) => void,
  { accountId, shouldStop, onInterrupt }: {
    accountId?: string; shouldStop: () => boolean; onInterrupt?: (info: ProbeInterruptInfo) => void;
  },
) {
  let body = initial;
  let conversationId = initial.conversationId;
  for (;;) {
    const end = await readProbe(body, signal, (event) => {
      if (event.type === "run.start") conversationId = event.conversationId;
      onEvent(event);
    }, "/api/probe", accountId, undefined, onInterrupt);
    if (end.type !== "run.handoff" || shouldStop() || signal.aborted) return end;
    // 让已排队的停止操作先处理，再提交下一片。
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (shouldStop() || signal.aborted) return end;
    body = { conversationId, resume: { runId: end.runId }, operationId: crypto.randomUUID(), streamDetails: initial.streamDetails };
  }
}
