import { createHash } from "node:crypto";
import { isDeepSeekFlash } from "@/lib/model-usage";
import { serverEnvironment } from "../environment";
import { ApiError, guard, json, readJson } from "../http";
import { llmOptions, providerModels } from "../llm";
import { requireSession } from "../session";
import { providerInputBytes, providerJobRetentionMs, providerJobTimeoutMs, readProviderJob, type ProviderQueue } from "../provider-jobs";
import { zhihuConfigured } from "../zhihu";

function jobId(value: unknown) {
  if (typeof value !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)) {
    throw new ApiError(400, "invalid_provider_id", "调用编号无效。");
  }
  return value;
}

export function GET(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { DB, PROVIDER_JOBS } = serverEnvironment();
    const id = new URL(request.url).searchParams.get("id");
    if (id === null) {
      const models = providerModels().filter(({ model }) => isDeepSeekFlash(model));
      const preferred = llmOptions().defaultId;
      return json({ models, defaultId: models.find((model) => model.id === preferred)?.id ?? models[0]?.id,
        zhihuReady: zhihuConfigured(), ready: Boolean(PROVIDER_JOBS) });
    }
    const job = await DB.prepare("SELECT status, error, updated_at FROM local_provider_jobs WHERE owner = ? AND id = ?")
      .bind(owner, jobId(id)).first<{ status: string; error: string | null; updated_at: number }>();
    if (!job) throw new ApiError(404, "provider_job_missing", "找不到这次供应商调用。");
    if (job.status === "failed" && job.error) return json({ status: "failed", error: JSON.parse(job.error) });
    if (job.status !== "done") {
      if (Date.now() - job.updated_at > providerJobTimeoutMs) {
        throw new ApiError(504, "provider_timeout", "暂时无法取回供应商结果，已保留本机进度。");
      }
      return json({ status: job.status }, 202);
    }
    const { results } = await DB.prepare("SELECT body FROM local_provider_results WHERE owner = ? AND id = ? ORDER BY offset")
      .bind(owner, id).all<{ body: string }>();
    return json({ status: "done", result: JSON.parse(results.map(({ body }) => body).join("")) });
  });
}

export function POST(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { DB, PROVIDER_JOBS } = serverEnvironment();
    const queue = PROVIDER_JOBS as ProviderQueue | undefined;
    if (!queue) throw new ApiError(503, "provider_gateway_unavailable", "网站暂未启用本机版供应商网关。");
    const body = await readJson(request, providerInputBytes);
    const id = jobId(body.id);
    const job = readProviderJob(body);
    const input = JSON.stringify(job);
    const fingerprint = createHash("sha256").update(input).digest("hex");
    const now = Date.now();
    const threshold = job.kind === "model" ? 16 : 20;
    const result = await DB.prepare(`INSERT INTO local_provider_jobs (owner, id, kind, fingerprint, input, status, created_at, updated_at)
      SELECT ?, ?, ?, ?, ?, 'queued', ?, ? WHERE (SELECT COUNT(*) FROM local_provider_jobs
        WHERE owner = ? AND kind = ? AND created_at > ?) < ? ON CONFLICT(owner, id) DO NOTHING`)
      .bind(owner, id, job.kind, fingerprint, input, now, now, owner, job.kind, now - 60_000, threshold).run();
    if (result.meta.changes) {
      await queue.send({ owner, id });
    } else {
      const existing = await DB.prepare("SELECT fingerprint, status FROM local_provider_jobs WHERE owner = ? AND id = ?")
        .bind(owner, id).first<{ fingerprint: string; status: string }>();
      if (!existing) throw new ApiError(429, "rate_limited", "请求较多，请稍后重试。", 10);
      if (existing.fingerprint !== fingerprint) throw new ApiError(409, "provider_job_changed", "调用编号已用于另一条请求。");
      if (existing.status === "queued") await queue.send({ owner, id });
    }
    return json({ id }, 202);
  });
}

export function DELETE(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const id = jobId((await readJson(request)).id);
    const { DB } = serverEnvironment();
    await DB.prepare(`UPDATE local_provider_jobs SET status = 'failed', input = '', error = ?, updated_at = ?
      WHERE owner = ? AND id = ? AND status IN ('queued', 'running')`)
      .bind(JSON.stringify({ code: "operation_interrupted", message: "调用已停止。", status: 409 }), Date.now(), owner, id).run();
    return json({ ok: true });
  });
}

export async function clearExpiredProviderJobs() {
  await serverEnvironment().DB.prepare("DELETE FROM local_provider_jobs WHERE created_at < ?").bind(Date.now() - providerJobRetentionMs).run();
}
