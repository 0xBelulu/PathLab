import "server-only";
import { ApiError, asRecord } from "./http";
import { invalidUpstream, upstreamJson, upstreamStatus } from "./upstream";
import { configuredProfile } from "./llm-profiles";
import type { ModelCatalog } from "@/lib/model-options";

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
  const value = (field: string) => process.env[`${prefix}${field}`]?.trim() || undefined;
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
  const list = process.env.LLM_MODELS?.trim();
  if (!list) {
    if (!process.env.LLM_API_KEY?.trim() && !process.env.LLM_MODEL?.trim()) {
      return { models: [], defaultId: undefined };
    }
    return { models: [readModel("legacy", "LLM_")], defaultId: "legacy" };
  }
  const ids = list.split(",").map((id) => id.trim());
  if (ids.some((id) => !/^[a-z][a-z0-9_]{0,31}$/.test(id)) || new Set(ids).size !== ids.length) {
    throw new ApiError(503, "llm_config", "LLM_MODELS 应为逗号分隔且互不重复的小写模型别名，例如 deepseek,spark。");
  }
  const defaultId = process.env.LLM_DEFAULT_MODEL?.trim() || ids[0];
  if (!ids.includes(defaultId)) throw new ApiError(503, "llm_config", "LLM_DEFAULT_MODEL 必须是 LLM_MODELS 中的别名。");
  return { models: ids.map((id) => readModel(id, `LLM_${id.toUpperCase()}_`)), defaultId };
}

export function llmOptions(): ModelCatalog {
  try {
    const { models, defaultId } = configuredModels();
    return { defaultId, models: models.map(({ id, name, profile }) => ({
      id, name, reasoningLevels: profile.reasoningLevels, defaultReasoningLevel: profile.defaultReasoningLevel,
    })) };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { models: [], error: error.message };
  }
}

export function llmSettings(id?: unknown) {
  const { models, defaultId } = configuredModels();
  if (!models.length) throw new ApiError(503, "llm_not_configured", "请在服务端填写模型配置。");
  const model = models.find((item) => item.id === (id === undefined ? defaultId : id));
  if (!model) throw new ApiError(400, "invalid_model", "请选择一个已配置的模型。");
  return model;
}

export async function complete(messages: Message[], modelId?: unknown) {
  const { key, model, tokenField, endpoint, profile } = llmSettings(modelId);
  const payload = asRecord(await upstreamJson("LLM", endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, stream: false, [tokenField]: 1024 }),
  }, 25_000));
  if (!payload) throw invalidUpstream("LLM");
  const profileError = profile.responseError?.(payload);
  if (profileError) throw profileError;

  const providerError = asRecord(payload.error);
  if (providerError) {
    const code = providerError.code;
    if (code === "insufficient_quota" || code === "rate_limit_exceeded") throw upstreamStatus("LLM", 429);
    if (code === "invalid_api_key") throw upstreamStatus("LLM", 401);
    throw upstreamStatus("LLM", 400);
  }
  const choice = Array.isArray(payload.choices) ? asRecord(payload.choices[0]) : undefined;
  const content = asRecord(choice?.message)?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new ApiError(502, "llm_no_text", "模型未返回文本，请检查模型是否支持文本 Chat Completions。");
  }
  return { text: content, model };
}
