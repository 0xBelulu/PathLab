import { ApiError } from "./http";

// 读取上游错误响应的第一段内容，提取简短描述进日志。用户文案保持稳定，不拼接上游原文。
export async function upstreamDetail(response: Response) {
  try {
    const reader = response.body?.getReader();
    if (!reader) return "";
    const { value } = await reader.read();
    await reader.cancel().catch(() => {});
    if (!value?.length) return "";
    const text = new TextDecoder().decode(value.slice(0, 600)).trim();
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const message = (parsed.error && typeof parsed.error === "object" && (parsed.error as Record<string, unknown>).message)
      ?? parsed.message;
    return (typeof message === "string" && message ? message : text).slice(0, 200);
  } catch {
    return "";
  }
}

export function upstreamStatus(provider: string, status: number) {
  if (status === 401 || status === 403) {
    return new ApiError(502, "upstream_auth", `${provider}拒绝了请求，请检查服务端凭证和接口权限。`);
  }
  if (status === 402 || status === 429) {
    return new ApiError(429, "upstream_quota", `${provider}额度或调用频率受限，请检查用量后重试。`);
  }
  if (status === 400 || status === 404 || status === 422) {
    return new ApiError(502, "upstream_request", `${provider}未接受请求，请检查接入地址、模型名或接口参数。`);
  }
  return new ApiError(502, "upstream_error", `${provider}返回错误，请稍后重试。`);
}

export function invalidUpstream(provider: string) {
  return new ApiError(502, "upstream_response", `${provider}返回了无法读取的响应。`);
}

export async function readUpstream<T>(provider: string, url: URL, init: RequestInit, timeoutMs: number,
  read: (response: Response) => Promise<T>, acceptedErrorStatus?: number) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  try {
    const response = await fetch(url, { ...init, cache: "no-store", redirect: "manual", signal });
    if (!response.ok && response.status !== acceptedErrorStatus) {
      const detail = await upstreamDetail(response);
      if (detail) console.error(`${provider} responded ${response.status}: ${detail}`);
      throw upstreamStatus(provider, response.status);
    }
    const data = await read(response);
    signal.throwIfAborted();
    return data;
  } catch (error) {
    init.signal?.throwIfAborted();
    if (error instanceof ApiError) throw error;
    if (signal.aborted) throw new ApiError(504, "upstream_timeout", `${provider}响应超时，请稍后重试。`);
    if (error instanceof SyntaxError) throw invalidUpstream(provider);
    throw new ApiError(502, "upstream_unreachable", `服务端无法连接${provider}，请检查接入地址和网络。`);
  }
}

export function upstreamJson(provider: string, url: URL, init: RequestInit, timeoutMs: number) {
  return readUpstream(provider, url, init, timeoutMs, async (response) => await response.json() as unknown);
}
