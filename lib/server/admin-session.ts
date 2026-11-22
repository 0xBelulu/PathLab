import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { serverEnvironment, setting } from "./environment";
import { ApiError } from "./http";
import { cookieValue, sessionCookieHeader, sessionSigningSecret } from "./session-cookie";

const cookie = "pathlab_admin_session";
const sessionSeconds = 8 * 60 * 60;
const keyFormat = /^[A-Za-z0-9_-]{43}$/;

function adminKey() {
  const key = setting(serverEnvironment(), "ADMIN_ACCESS_KEY");
  if (key && keyFormat.test(key)) return key;
}

function sign(key: string, payload: string) {
  return createHmac("sha256", sessionSigningSecret()).update(`pathlab.admin-session.${key}.${payload}`).digest("base64url");
}

export function adminSessionHeader(request: Request, value = "", maxAge = 0) {
  return sessionCookieHeader(request, cookie, "/api/admin", value, maxAge);
}

export function createAdminSession(input: unknown) {
  const key = adminKey();
  if (!key) throw new ApiError(503, "admin_not_configured", "请在服务端配置后台密钥。");
  const provided = typeof input === "string" ? input.trim() : "";
  if (!keyFormat.test(provided) || !timingSafeEqual(Buffer.from(provided), Buffer.from(key))) {
    throw new ApiError(401, "invalid_admin_key", "后台密钥有误。");
  }
  const expires = Math.floor(Date.now() / 1000) + sessionSeconds;
  const payload = `${expires}.${randomBytes(16).toString("base64url")}`;
  return { value: `${payload}.${sign(key, payload)}`, maxAge: sessionSeconds };
}

export function requireAdmin(request: Request) {
  const fields = /^(\d{10}\.[A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(cookieValue(request, cookie));
  const key = fields && adminKey();
  if (key && fields && Number(fields[1].slice(0, 10)) > Date.now() / 1000
    && timingSafeEqual(Buffer.from(fields[2]), Buffer.from(sign(key, fields[1])))) return;
  throw new ApiError(401, "admin_session_required", "请使用后台密钥登录。");
}
