import { randomUUID } from "node:crypto";
import { readModelUsage } from "@/lib/model-usage";
import { ApiError, asRecord } from "./http";
import { invalidUpstream, readUpstream, upstreamStatus } from "./upstream";
import { configuredProfile } from "./llm-profiles";
import { isEventStream, readChatStream } from "./llm-stream";
import type { ModelCatalog } from "@/lib/model-options";
import { serverEnvironment, setting } from "./environment";
import { flashModelCost, modelUsageTime } from "./agent/model-cost";
import { recordModelUsage } from "./usage";

type Message = { role: "system" | "user" | "assistant"; content: string };

function configuredEndpoint(base: string) {
  try {
    const url = new URL(base);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    const supportedProtocol = url.protocol === "https:" || (loopback && url.protocol === "http:");
    if (!supportedProtocol || url.username || url.password || url.search || url.hash) throw new Error();
    const basePath = url.pathname.replace(/\/+$/, "");
    url.pathname = basePath.endsWith("/chat/completions") ? basePath : `${basePath}/chat/completions`;
    return url;
  } catch {
    throw new ApiError(503, "llm_config", "LLM_BASE_URL 无效，请填写供应商的兼容 API 根地址。");
  }
}

function readModel(id: string, prefix: string) {
  const env = serverEnvironment();
  const value = (field: string) => setting(env, prefix + field);
  const key = value("API_KEY");
  const model = value("MODEL");
  if (!key || !model) {
    throw new ApiError(503, "llm_not_configured", `请在服务端填写 ${prefix}API_KEY 和 ${prefix}MODEL。`);
  }
  const profile = configuredProfile(value("PROFILE"), value("REASONING_LEVELS"));
  const tokenField = value("TOKEN_LIMIT_FIELD") || profile.tokenField;
  if (tokenField !== "max_tokens" && tokenField !== "max_completion_tokens") {
    throw new ApiError(503, "llm_config", `${prefix}TOKEN_LIMIT_FIELD 应为 max_completion_tokens 或 max_tokens。`);
  }
  return { id, name: value("NAME") || model, key, model, profile, tokenField,
    endpoint: configuredEndpoint(value("BASE_URL") || profile.baseUrl) };
}

function configuredModels() {
  const env = serverEnvironment();
  const list = setting(env, "LLM_MODELS");
  if (!list) {
    if (!setting(env, "LLM_API_KEY") && !setting(env, "LLM_MODEL")) {
      return { models: [], defaultId: undefined };
    }
    return { models: [readModel("legacy", "LLM_")], defaultId: "legacy" };
  }
  const ids = [...new Set(list.split(",").map((id) => id.trim()).filter(Boolean))];
  const models: ReturnType<typeof readModel>[] = [];
  const errors = new Map<string, ApiError>();
  for (const id of ids) {
    try {
      if (!/^[a-z][a-z0-9_]{0,31}$/.test(id)) throw new ApiError(503, "llm_config", "模型别名需使用小写英文字母、数字和下划线。");
      models.push(readModel(id, `LLM_${id.toUpperCase()}_`));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      errors.set(id, error);
    }
  }
  const warnings = [...errors].map(([id, error]) => `模型 ${id} 暂不可用。${error.message}`);
  const preferred = setting(env, "LLM_DEFAULT_MODEL") || ids[0];
  const defaultId = models.find(({ id }) => id === preferred)?.id ?? models[0]?.id;
  if (defaultId && defaultId !== preferred) warnings.push(`默认模型 ${preferred} 不可用，当前使用 ${defaultId}。`);
  return { models, defaultId, errors, warnings };
}

export function llmOptions(): ModelCatalog {
  try {
    const { models, defaultId, warnings } = configuredModels();
    return { defaultId, models: models.map(({ id, name, profile }) => ({
      id, name, reasoningLevels: profile.reasoningLevels, defaultReasoningLevel: profile.defaultReasoningLevel,
    })), ...(warnings?.length && { warnings }), ...(!models.length && warnings?.length && { error: warnings.join(" ") }) };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { models: [], error: error.message };
  }
}

export function llmSettings(id?: unknown) {
  const { models, defaultId, errors } = configuredModels();
  const selectedError = typeof id === "string" ? errors?.get(id) : undefined;
  if (selectedError) throw selectedError;
  if (!models.length) throw new ApiError(503, "llm_not_configured", "请在服务端填写模型配置。");
  const model = models.find((item) => item.id === (id === undefined ? defaultId : id));
  if (!model) throw new ApiError(400, "invalid_model", "请选择一个已配置的模型。");
  return model;
}

export function checkCompletionError(profile: ReturnType<typeof configuredProfile>, payload: Record<string, unknown>) {
  const profileError = profile.responseError?.(payload);
  if (profileError) throw profileError;
  const providerError = asRecord(payload.error);
  if (!providerError) return;
  const code = providerError.code;
  if (code === "insufficient_quota" || code === "rate_limit_exceeded") throw upstreamStatus("LLM", 429);
  if (code === "invalid_api_key") throw upstreamStatus("LLM", 401);
  throw upstreamStatus("LLM", 400);
}

export async function complete(messages: Message[], settings: ReturnType<typeof llmSettings>,
  streaming?: { onText: (delta: string) => void; signal: AbortSignal }, owner?: string) {
  const { key, model, tokenField, endpoint, profile } = settings;
  const id = randomUUID();
  const requestedAt = Date.now();
  let output: unknown;
  let receivedText = false;
  try {
    output = await readUpstream("LLM", endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json",
        ...(streaming && { Accept: "text/event-stream" }) },
      body: JSON.stringify({ model, messages, stream: Boolean(streaming), [tokenField]: 1024 }),
      signal: streaming?.signal,
    }, streaming ? profile.modelTimeoutMs : 25_000, async (response) => {
      if (!streaming || !isEventStream(response)) return await response.json() as unknown;
      return readChatStream(response, (chunk) => checkCompletionError(profile, chunk), (delta) => {
        streaming.signal.throwIfAborted();
        receivedText = true;
        streaming.onText(delta);
      });
    });
  } finally {
    if (owner) {
      const usage = readModelUsage(output);
      await recordModelUsage(owner, id, model, requestedAt, usage, flashModelCost(model, modelUsageTime(output, requestedAt), usage));
    }
  }
  const payload = asRecord(output);
  if (!payload) throw invalidUpstream("LLM");
  checkCompletionError(profile, payload);
  const choice = Array.isArray(payload.choices) ? asRecord(payload.choices[0]) : undefined;
  const content = asRecord(choice?.message)?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new ApiError(502, "llm_no_text", "模型未返回文本，请检查模型是否支持文本 Chat Completions。");
  }
  if (!receivedText) streaming?.onText(content);
  return { text: content, model };
}
