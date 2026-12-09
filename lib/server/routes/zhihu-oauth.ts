import { createHash, randomBytes, randomUUID } from "node:crypto";
import { limitAuth } from "../auth-rate-limit";
import { serverEnvironment, setting } from "../environment";
import { ApiError, asRecord, guard, json, readJson } from "../http";
import { issueSession, sessionHeader } from "../session";
import { cookieValue, sessionCookieHeader } from "../session-cookie";

const provider = "https://openapi.zhihu.com";
const callbackPath = "/api/auth/zhihu/callback";
const maxAge = 600;
const noncePattern = /^[\w-]{43}$/;
type OAuthConfig = { appId: string; appKey: string; redirectUri: string };
type ProviderStage = "token" | "profile";

class ZhihuOAuthError extends Error {
  constructor(readonly stage: ProviderStage, readonly reason: string, readonly status?: number,
    readonly providerCode?: number) {
    super(reason);
  }
}

function config(request: Request): OAuthConfig | undefined {
  const env = serverEnvironment();
  const appId = setting(env, "ZHIHU_OAUTH_APP_ID");
  const appKey = setting(env, "ZHIHU_OAUTH_APP_KEY");
  const signingSecret = setting(env, "SESSION_SECRET");
  const url = new URL(request.url);
  const loopback = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!appId || !/^\d+$/.test(appId) || !appKey || !signingSecret || signingSecret.length < 32
    || (!loopback && url.protocol !== "https:")) return;
  return { appId, appKey, redirectUri: new URL(callbackPath, url).href };
}

function cookieName(request: Request) {
  return new URL(request.url).protocol === "https:" ? "__Host-pathlab_zhihu_oauth" : "pathlab_zhihu_oauth";
}

function digest(...parts: string[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function fingerprint(settings: OAuthConfig, state: string, nonce: string) {
  return digest(settings.appId, settings.redirectUri, state, nonce);
}

export async function GET(request: Request) {
  return json({ ready: Boolean(config(request)) });
}

export function POST(request: Request) {
  return guard(async () => {
    await readJson(request);
    const settings = config(request);
    if (!settings) throw new ApiError(503, "zhihu_oauth_unavailable", "知乎登录暂不可用。");
    await limitAuth(request, "zhihu-oauth");
    const state = randomBytes(32).toString("base64url");
    const nonce = randomBytes(32).toString("base64url");
    const { DB } = serverEnvironment();
    const now = Date.now();
    await DB.batch([
      DB.prepare("DELETE FROM zhihu_oauth_attempts WHERE expires_at <= ?").bind(now),
      DB.prepare("INSERT INTO zhihu_oauth_attempts (fingerprint, expires_at) VALUES (?, ?)")
        .bind(fingerprint(settings, state, nonce), now + maxAge * 1000),
    ]);
    const authorization = new URL("/authorize", provider);
    authorization.search = new URLSearchParams({
      app_id: settings.appId, redirect_uri: settings.redirectUri, response_type: "code", state,
    }).toString();
    const cookie = sessionCookieHeader(request, cookieName(request), "/", nonce, maxAge, "Lax");
    return json({ url: authorization.href }, 200, { "Set-Cookie": cookie });
  });
}

async function providerPayload(stage: ProviderStage, init: RequestInit) {
  let response: Response;
  try {
    response = await fetch(new URL(stage === "token" ? "/access_token" : "/user", provider), {
      // Pages compatibility dates without fetch_redirect_error reject "error" before sending the request.
      ...init, redirect: "manual", signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new ZhihuOAuthError(stage, "request_failed");
  }
  const payload = asRecord(await response.json().catch(() => undefined));
  const code = payload?.code ?? payload?.Code;
  const statusCode = typeof code === "string" && /^\d{1,8}$/.test(code) ? Number(code) : code;
  const providerCode = typeof statusCode === "number" && Number.isSafeInteger(statusCode) ? statusCode : undefined;
  if (!response.ok || (code !== undefined && providerCode !== 0 && providerCode !== 20000)) {
    throw new ZhihuOAuthError(stage, "provider_rejected", response.status, providerCode);
  }
  if (!payload) throw new ZhihuOAuthError(stage, "invalid_response", response.status);
  return asRecord(payload.data) ?? asRecord(payload.Data) ?? payload;
}

async function zhihuAccount(settings: OAuthConfig, code: string) {
  const token = await providerPayload("token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      app_id: settings.appId, app_key: settings.appKey, grant_type: "authorization_code",
      redirect_uri: settings.redirectUri, code,
    }),
  });
  const accessToken = token.access_token;
  if (typeof accessToken !== "string" || !/^[\x21-\x7e]{1,4096}$/.test(accessToken)) {
    throw new ZhihuOAuthError("token", "missing_access_token");
  }
  const payload = await providerPayload("profile", { headers: { Authorization: `Bearer ${accessToken}` } });
  const profile = asRecord(payload.user) ?? payload;
  const subject = profile.hash_id;
  // The API also returns an int64 uid, which normal JSON parsing can round.
  if (typeof subject !== "string" || !/^[\w-]{1,256}$/.test(subject)) {
    throw new ZhihuOAuthError("profile", Object.hasOwn(profile, "uid") ? "missing_hash_id_with_uid" : "missing_hash_id");
  }
  const displayName = profile.fullname ?? profile.Fullname ?? profile.name;
  const name = typeof displayName === "string" ? Array.from(displayName.trim()).slice(0, 40).join("") : "";
  const account = await serverEnvironment().DB.prepare(`INSERT INTO accounts (id, name, status, created_at, zhihu_subject)
    VALUES (?, ?, 'active', ?, ?) ON CONFLICT(zhihu_subject) DO UPDATE SET name = COALESCE(?, accounts.name)
    WHERE accounts.status = 'active' RETURNING id, name, status, session_version, avatar`)
    .bind(randomUUID(), name || "知乎用户", Date.now(), digest(settings.appId, subject), name || null)
    .first<Parameters<typeof issueSession>[0]>();
  if (!account) throw new ApiError(403, "account_disabled", "账号已停用，请联系管理员。");
  return issueSession(account);
}

export async function callback(request: Request) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "Set-Cookie": sessionCookieHeader(request, cookieName(request), "/", "", 0, "Lax"),
  });
  function finish(result?: "expired" | "cancelled" | "unavailable" | "disabled" | "unverified" | ProviderStage) {
    headers.set("Location", result ? `/app?zhihu_login=${result}` : "/app");
    return new Response(null, { status: 303, headers });
  }

  try {
    const settings = config(request);
    if (!settings) return finish("unavailable");
    const params = new URL(request.url).searchParams;
    const states = params.getAll("state");
    const nonce = cookieValue(request, cookieName(request));
    if (!noncePattern.test(nonce)) return finish("expired");
    if (states.length === 0 && (params.has("authorization_code") || params.has("code"))) return finish("unverified");
    if (states.length !== 1 || !noncePattern.test(states[0])) return finish("expired");
    const used = await serverEnvironment().DB.prepare("DELETE FROM zhihu_oauth_attempts WHERE fingerprint = ? AND expires_at > ?")
      .bind(fingerprint(settings, states[0], nonce), Date.now()).run();
    if (!used.meta.changes) return finish("expired");

    const codes = [...params.getAll("authorization_code"), ...params.getAll("code")];
    if (codes.length === 0 || params.has("error")) return finish("cancelled");
    if (codes.length !== 1 || !codes[0] || codes[0].length > 2048) return finish("unavailable");
    const session = await zhihuAccount(settings, codes[0]);
    headers.append("Set-Cookie", sessionHeader(request, session.value, session.maxAge));
    return finish();
  } catch (error) {
    if (error instanceof ApiError && error.code === "account_disabled") return finish("disabled");
    if (error instanceof ZhihuOAuthError) {
      console.warn("zhihu oauth provider error", {
        stage: error.stage, reason: error.reason, status: error.status, providerCode: error.providerCode,
      });
      return finish(error.stage);
    }
    console.error("zhihu oauth callback failed", error instanceof Error ? error.name : "unknown");
    return finish("unavailable");
  }
}
