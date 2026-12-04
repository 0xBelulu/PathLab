import { randomUUID } from "node:crypto";
import { isDeepSeekFlash } from "@/lib/model-usage";
import { searchLimits, type SearchScope } from "@/lib/search-types";
import { bodyChunks } from "./agent/conversation-codec";
import { requestModel, type ModelExchange } from "./agent/model-call";
import { serverEnvironment } from "./environment";
import { ApiError, asRecord, requiredText } from "./http";
import { checkCompletionError, llmSettings } from "./llm";
import { search } from "./zhihu";

export type ProviderJobKey = { owner: string; id: string };
export interface ProviderQueue { send(key: ProviderJobKey): Promise<void> }

export const providerJobTimeoutMs = 3 * 60_000;
export const providerJobRetentionMs = 20 * 60_000;
export const providerInputBytes = 512 * 1024;
const resultBytes = 4 * 1024 * 1024;
const modelOutputLimit = 24_576;

type ModelJob = { kind: "model"; modelId: string; input: Record<string, unknown> };
type SearchJob = { kind: "search"; scope: SearchScope; query: string; count: number; fresh: boolean };
export type ProviderJob = ModelJob | SearchJob;

export function readProviderJob(body: Record<string, unknown>): ProviderJob {
  if (body.kind === "search" && (body.scope === "zhihu" || body.scope === "web")) {
    const { scope, count } = body;
    const query = requiredText(body.query, 200, "查询词");
    if (typeof count === "number" && Number.isInteger(count) && count >= 1 && count <= searchLimits[scope]) {
      return { kind: "search", scope, query, count, fresh: body.fresh === true };
    }
  }
  if (body.kind === "model") {
    const modelId = requiredText(body.modelId, 32, "模型");
    const settings = llmSettings(modelId);
    if (!isDeepSeekFlash(settings.model)) throw new ApiError(400, "invalid_model", "请选择支持统一额度的模型。");
    const input = asRecord(body.input);
    const messages = input?.messages;
    if (!input || !Array.isArray(messages) || !messages.length || messages.length > 1024) throw invalidInput();
    const cleanMessages = messages.map((value) => {
      const message = asRecord(value);
      if (!message) throw invalidInput();
      const role = message.role;
      if (role !== "system" && role !== "assistant" && role !== "tool" && role !== "user") throw invalidInput();
      if (typeof message.content !== "string" && !(role === "assistant" && message.content === null)) throw invalidInput();
      return { role, content: message.content,
        ...(role === "tool" && { tool_call_id: requiredText(message.tool_call_id, 160, "工具调用编号") }),
        ...(role === "assistant" && typeof message.reasoning_content === "string" && { reasoning_content: message.reasoning_content }),
        ...(role === "assistant" && Array.isArray(message.tool_calls) && {
          tool_calls: message.tool_calls.map((item) => {
            const call = asRecord(item);
            const fn = asRecord(call?.function);
            if (call?.type !== "function" || typeof fn?.arguments !== "string") throw invalidInput();
            return { type: "function", id: requiredText(call.id, 160, "工具调用编号"), function: {
              name: requiredText(fn.name, 64, "工具名"), arguments: fn.arguments,
            } };
          }),
        }) };
    });
    const tools = input.tools;
    if (tools !== undefined && (!Array.isArray(tools) || tools.length > 24 || tools.some((item) => {
      const tool = asRecord(item);
      return tool?.type !== "function" || !asRecord(tool.function);
    }))) throw invalidInput();
    const selected = input.reasoning_effort;
    const options = settings.profile.reasoningLevels.map(({ id }) => settings.profile.requestOptions(id));
    const reasoning = options.find((option) => option.reasoning_effort === selected) ?? {};
    const cap = input[settings.tokenField];
    const maxTokens = typeof cap === "number" && Number.isInteger(cap) && cap > 0 ? Math.min(cap, modelOutputLimit) : modelOutputLimit;
    return { kind: "model", modelId, input: {
      model: settings.model, messages: cleanMessages, ...reasoning, stream: input.stream === true,
      [settings.tokenField]: maxTokens,
      ...(tools?.length && { tools, tool_choice: input.tool_choice === "none" ? "none" : "auto" }),
    } };
  }
  throw invalidInput();
}

function invalidInput() {
  return new ApiError(400, "invalid_provider_input", "模型或搜索调用参数无效。");
}

async function execute(job: ProviderJob, owner: string, signal: AbortSignal) {
  if (job.kind === "search") return search(job.scope, job.query, job.count, { fresh: job.fresh, signal });
  const settings = llmSettings(job.modelId);
  if (!isDeepSeekFlash(settings.model) || settings.model !== job.input.model) {
    throw new ApiError(409, "resume_model_changed", "模型配置已变化，请重新发起调用。");
  }
  // 使用保守的未命中输入估算和输出上限预留，最终按模型返回的用量结算。
  const inputBytes = Buffer.byteLength(JSON.stringify(job.input));
  const reserveUnits = (inputBytes + 4096) * 200 + Number(job.input[settings.tokenField] ?? modelOutputLimit) * 800;
  const exchange: ModelExchange = {};
  await requestModel(settings, job.input, signal, exchange, {
    billing: { owner, id: randomUUID() }, reserveUnits, checkPayload: checkCompletionError,
  });
  return exchange;
}

export async function runProviderJob({ owner, id }: ProviderJobKey) {
  const { DB } = serverEnvironment();
  const now = Date.now();
  const job = await DB.prepare(`UPDATE local_provider_jobs SET status = 'running', updated_at = ?
    WHERE owner = ? AND id = ? AND status = 'queued' AND created_at > ?
      AND EXISTS (SELECT 1 FROM accounts WHERE id = ? AND status = 'active') RETURNING input`)
    .bind(now, owner, id, now - providerJobTimeoutMs, owner).first<{ input: string }>();
  if (!job) return;
  const stop = new AbortController();
  const running = "EXISTS (SELECT 1 FROM local_provider_jobs WHERE owner = ? AND id = ? AND status = 'running')";
  let checking = false;
  const watch = setInterval(() => {
    if (checking) return;
    checking = true;
    void DB.prepare(`SELECT 1 WHERE ${running}`).bind(owner, id).first().then((active) => {
      if (!active) stop.abort();
    }).catch(() => {}).finally(() => { checking = false; });
  }, 8_000);
  try {
    const result = await execute(JSON.parse(job.input) as ProviderJob, owner,
      AbortSignal.any([stop.signal, AbortSignal.timeout(providerJobTimeoutMs - 5_000)]));
    const body = JSON.stringify(result);
    if (Buffer.byteLength(body) > resultBytes) throw new ApiError(502, "provider_result_large", "供应商结果超出可保存大小。");
    await DB.batch([
      ...[...bodyChunks(body)].map(({ offset, text }) => DB.prepare(`INSERT INTO local_provider_results SELECT ?, ?, ?, ? WHERE ${running}`)
        .bind(owner, id, offset, text, owner, id)),
      DB.prepare("UPDATE local_provider_jobs SET status = 'done', input = '', updated_at = ? WHERE owner = ? AND id = ? AND status = 'running'")
        .bind(Date.now(), owner, id),
    ]);
  } catch (cause) {
    const error = cause instanceof ApiError ? cause : new ApiError(503, "provider_failed", "供应商调用中断，请从本机进度继续。");
    await DB.prepare(`UPDATE local_provider_jobs SET status = 'failed', input = '', error = ?, updated_at = ?
      WHERE owner = ? AND id = ? AND status = 'running'`)
      .bind(JSON.stringify({ code: error.code, message: error.message, status: error.status }), Date.now(), owner, id).run();
  } finally { clearInterval(watch); }
}
