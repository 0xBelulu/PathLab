import type { ProbeEvent } from "@/lib/probe-events";

export class ApiRequestError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, body?: object, method = "GET", accountId?: string): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      ...(accountId && { "X-PathLab-Account": accountId }),
      ...(body && { "Content-Type": "application/json" }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new ApiRequestError(response.status, data?.error?.code, data?.error?.message || "请求失败，请稍后重试。");
  }
  return data as T;
}

export class ProbeRequestError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export function isRunTerminal(event: ProbeEvent) {
  return event.type === "run.end" || event.type === "run.error" || event.type === "run.waiting" || event.type === "run.stopped";
}

export async function readProbe(
  body: object,
  signal: AbortSignal,
  onEvent: (event: ProbeEvent) => void,
  path = "/api/probe",
  accountId?: string,
) {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    signal,
    headers: {
      "Content-Type": "application/json", Accept: "application/x-ndjson",
      ...(accountId && { "X-PathLab-Account": accountId }),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => null);
    throw new ProbeRequestError(data?.error?.code ?? "request_failed", data?.error?.message ?? "请求失败，请稍后重试。");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let settled = false;

  function emit(line: string) {
    if (!line.trim()) return;
    const event = JSON.parse(line) as ProbeEvent;
    if (isRunTerminal(event)) settled = true;
    onEvent(event);
  }

  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) emit(line);
      if (done) break;
    }
    emit(buffer);
    if (!settled) {
      throw new ProbeRequestError("stream_closed", "连接已中断，已收到的记录仍然可见。");
    }
  } finally {
    reader.releaseLock();
  }
}
