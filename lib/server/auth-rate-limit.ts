import { createHash, randomUUID } from "node:crypto";
import { serverEnvironment } from "./environment";
import { ApiError } from "./http";

const loginCooldowns = [60, 120, 240, 480, 900];
const failuresBeforeCooldown = 5;
const maxLoginFailures = failuresBeforeCooldown + loginCooldowns.length - 1;
const loginAttemptMs = 30_000;
const loginFailureExpiryMs = 24 * 60 * 60 * 1000;

async function take(bucket: string, maximum: number, seconds: number) {
  const { DB } = serverEnvironment();
  const now = Date.now();
  const row = await DB.prepare(`INSERT INTO auth_rate_limits (bucket, hits, expires_at)
    VALUES (?, 1, ?)
    ON CONFLICT(bucket) DO UPDATE SET
      hits = CASE WHEN expires_at <= ? THEN 1 ELSE hits + 1 END,
      expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END
    WHERE expires_at <= ? OR hits < ?
    RETURNING hits`).bind(bucket, now + seconds * 1000, now, now, now, maximum).first();
  if (!row) throw new ApiError(429, "rate_limited", "请求较多，请稍后再试。", seconds);
}

export async function limitAuth(request: Request, action: "apply" | "login" | "admin-login" | "zhihu-oauth") {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  const ipHash = createHash("sha256").update(ip).digest("hex");
  await take(`${action}:ip:${ipHash}`, action === "login" || action === "zhihu-oauth" ? 40 : 10, 600);
  // Bound growth across unique usernames and IPs without a separate scheduled task.
  if (Math.random() < 0.05) {
    const { DB } = serverEnvironment();
    const now = Date.now();
    await DB.prepare("DELETE FROM auth_rate_limits WHERE expires_at <= ?").bind(now).run();
    if (action === "login") {
      await DB.prepare("DELETE FROM login_cooldowns WHERE expires_at <= ?").bind(now).run();
    }
  }
}

function loginCooldown(retryAfter: number) {
  const minutes = Math.floor(retryAfter / 60);
  const seconds = retryAfter % 60;
  let duration = minutes ? `${minutes} 分钟` : `${seconds} 秒`;
  if (minutes && seconds) duration += ` ${seconds} 秒`;
  return new ApiError(429, "login_cooldown", `登录失败次数过多，请在 ${duration}后重试。`, retryAfter);
}

async function loginUnavailable(username: string) {
  const row = await serverEnvironment().DB.prepare("SELECT retry_at, attempt_id FROM login_cooldowns WHERE username = ?")
    .bind(username).first<{ retry_at: number; attempt_id: string | null }>();
  if (row && row.attempt_id === null) {
    const remaining = Math.ceil((row.retry_at - Date.now()) / 1000);
    if (remaining > 0) return loginCooldown(remaining);
  }
  return new ApiError(429, "login_busy", "该账号正在处理登录请求，请稍后重试。", 1);
}

export async function withLoginCooldown<T>(username: string | undefined, authenticate: () => Promise<T>) {
  if (!username) return authenticate();
  const { DB } = serverEnvironment();
  const now = Date.now();
  const attemptId = randomUUID();
  const attemptUntil = now + loginAttemptMs;
  // One attempt per username can verify credentials at a time across Pages instances.
  const attempt = await DB.prepare(`INSERT INTO login_cooldowns (username, failures, retry_at, expires_at, attempt_id)
    VALUES (?, 0, ?, ?, ?)
    ON CONFLICT(username) DO UPDATE SET
      failures = CASE WHEN expires_at <= ? THEN 0 ELSE failures END,
      retry_at = excluded.retry_at,
      expires_at = MAX(expires_at, excluded.expires_at),
      attempt_id = excluded.attempt_id
    WHERE retry_at <= ?
    RETURNING failures`).bind(username, attemptUntil, attemptUntil, attemptId, now, now).first<{ failures: number }>();
  if (!attempt) throw await loginUnavailable(username);

  let result: T;
  try {
    result = await authenticate();
  } catch (error) {
    const invalid = error instanceof ApiError && error.code === "invalid_credentials";
    const failures = Math.min(attempt.failures + Number(invalid), maxLoginFailures);
    const retryAfter = invalid ? loginCooldowns[failures - failuresBeforeCooldown] ?? 0 : 0;
    const finishedAt = Date.now();
    const updated = await DB.prepare(`UPDATE login_cooldowns
      SET failures = ?, retry_at = ?, expires_at = COALESCE(?, expires_at), attempt_id = NULL
      WHERE username = ? AND attempt_id = ? RETURNING failures`)
      .bind(failures, retryAfter ? finishedAt + retryAfter * 1000 : 0,
        invalid ? finishedAt + loginFailureExpiryMs : null, username, attemptId).first();
    if (!updated) throw await loginUnavailable(username);
    if (retryAfter) throw loginCooldown(retryAfter);
    throw error;
  }

  // The lease owner must still match before returning a signed session.
  const cleared = await DB.prepare("DELETE FROM login_cooldowns WHERE username = ? AND attempt_id = ? RETURNING username")
    .bind(username, attemptId).first();
  if (!cleared) throw await loginUnavailable(username);
  return result;
}
