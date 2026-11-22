import { createHash } from "node:crypto";
import { serverEnvironment } from "./environment";
import { ApiError } from "./http";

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

export async function limitAuth(request: Request, action: "apply" | "login" | "admin-login", username?: string) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  const ipHash = createHash("sha256").update(ip).digest("hex");
  await take(`${action}:ip:${ipHash}`, action === "login" ? 40 : 10, 600);
  // Bound growth across unique usernames and IPs without a separate scheduled task.
  if (Math.random() < 0.05) {
    await serverEnvironment().DB.prepare("DELETE FROM auth_rate_limits WHERE expires_at <= ?").bind(Date.now()).run();
  }
  if (username) await take(`login:user:${username}`, 12, 600);
}
