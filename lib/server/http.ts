import { asRecord } from "@/lib/json";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export function json(data: unknown, status = 200, headers?: HeadersInit) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "no-store");
  return Response.json(data, { status, headers: responseHeaders });
}

export function ndjson(body: ReadableStream<Uint8Array> | string) {
  return new Response(body, { headers: {
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  } });
}

export function errorResponse(error: unknown) {
  if (error instanceof ApiError) {
    const headers = error.retryAfter ? { "Retry-After": String(error.retryAfter) } : undefined;
    return json({ error: { code: error.code, message: error.message } }, error.status, headers);
  }
  // 未预期的错误只给用户笼统文案，完整堆栈进 Workers 日志便于排障。
  console.error("unhandled api error", error);
  return json({ error: { code: "internal_error", message: "服务暂时不可用，请稍后重试。" } }, 500);
}

export async function guard(handler: () => Promise<Response>) {
  try {
    return await handler();
  } catch (error) {
    return errorResponse(error);
  }
}

export { asRecord };

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    return Boolean(host) && new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function readJson(request: Request, maxBytes = 12_288) {
  const fetchSite = request.headers.get("sec-fetch-site");
  // 部分客户端不发送 sec-fetch-site，此时用 Origin 与 Host 兜底校验跨站请求。
  if (fetchSite ? fetchSite !== "same-origin" && fetchSite !== "none" : !sameOrigin(request)) {
    throw new ApiError(403, "cross_origin", "请从本站页面发起请求。");
  }
  const mediaType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    throw new ApiError(415, "unsupported_media_type", "请发送 JSON 请求。");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "invalid_json", "请求内容不完整。");

  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ApiError(413, "body_too_large", "请求内容太长。");
      }
      body += decoder.decode(value, { stream: true });
    }
    const record = asRecord(JSON.parse(body + decoder.decode()));
    if (record) return record;
  } catch (error) {
    if (error instanceof ApiError) throw error;
  } finally {
    reader.releaseLock();
  }
  throw new ApiError(400, "invalid_json", "请发送有效的 JSON 对象。");
}

export function requiredText(input: unknown, maxLength: number, label: string) {
  const value = typeof input === "string" ? input.trim() : "";
  if (!value || value.length > maxLength) {
    throw new ApiError(400, "invalid_input", `${label}需填写 1–${maxLength} 个字符。`);
  }
  return value;
}
