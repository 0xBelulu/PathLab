import { randomUUID } from "node:crypto";
import { ApiError, asRecord } from "./http";
import { invalidUpstream, upstreamStatus } from "./upstream";
import { configuredProfile } from "./llm-profiles";
import type { ModelCatalog } from "@/lib/model-options";
import { serverEnvironment, setting, type ProviderModel } from "./environment";
import { requestModel, type ModelExchange } from "./agent/model-call";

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
  const profileId = value("PROFILE") ?? "generic";
  const profile = configuredProfile(profileId, value("REASONING_LEVELS"));
  const tokenField = value("TOKEN_LIMIT_FIELD") || profile.tokenField;
  if (tokenField !== "max_tokens" && tokenField !== "max_completion_tokens") {
    throw new ApiError(503, "llm_config", `${prefix}TOKEN_LIMIT_FIELD 应为 max_completion_tokens 或 max_tokens。`);
  }
  return { id, name: value("NAME") || model, key, model, profileId, profile, tokenField,
    endpoint: configuredEndpoint(value("BASE_URL") || profile.baseUrl) } satisfies Pick<ProviderModel, "id" | "name" | "model" | "profileId" | "tokenField"> & {
    key: string; endpoint: URL; profile: typeof profile;
  };
}

function configuredModels() {
  const env = serverEnvironment();
  if (env.localProviders) {
    const { models, defaultId, origin } = env.localProviders;
    return { defaultId, models: models.map((model) => ({
      ...model, key: "", endpoint: new URL("/api/local-provider", origin),
      profile: configuredProfile(model.profileId, model.reasoningLevels.map(({ id }) => id).join(",")),
    })) };
  }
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

export function providerModels(): ProviderModel[] {
  return configuredModels().models.map(({ id, name, model, profileId, tokenField, profile }) => ({
    id, name, model, profileId, tokenField, reasoningLevels: profile.reasoningLevels, defaultReasoningLevel: profile.defaultReasoningLevel,
  }));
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

export function checkCompletionError(payload: Record<string, unknown>) {
  const providerError = asRecord(payload.error);
  if (!providerError) return;
  const code = providerError.code;
  if (code === "insufficient_quota" || code === "rate_limit_exceeded") throw upstreamStatus("LLM", 429);
  if (code === "invalid_api_key") throw upstreamStatus("LLM", 401);
  throw upstreamStatus("LLM", 400);
}

export async function complete(messages: Message[], settings: ReturnType<typeof llmSettings>,
  streaming?: { onText: (delta: string) => void; signal: AbortSignal }, owner?: string) {
  const { model, tokenField, profile } = settings;
  const exchange: ModelExchange = {};
  let receivedText = false;
  await requestModel(settings, { model, messages, stream: Boolean(streaming), [tokenField]: 1024 }, streaming?.signal, exchange, {
    billing: owner ? { owner, id: randomUUID() } : undefined,
    timeoutMs: streaming ? profile.modelTimeoutMs : 25_000,
    messages: {
      timeout: "LLM响应超时，请稍后重试。",
      streamTimeout: "LLM响应超时，请稍后重试。",
      unreachable: "服务端无法连接LLM，请检查接入地址和网络。",
    },
    checkPayload: (payload) => checkCompletionError(payload),
    onText: (delta) => {
      streaming!.signal.throwIfAborted();
      receivedText = true;
      streaming!.onText(delta);
    },
  });
  const payload = asRecord(exchange.output);
  if (!payload) throw invalidUpstream("LLM");
  const choice = Array.isArray(payload.choices) ? asRecord(payload.choices[0]) : undefined;
  const content = asRecord(choice?.message)?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new ApiError(502, "llm_no_text", "模型未返回文本，请检查模型是否支持文本 Chat Completions。");
  }
  if (!receivedText) streaming?.onText(content);
  return { text: content, model };
}
