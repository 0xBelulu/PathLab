import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { ApiError } from "./http";

export const sessionCookie = "ideabreaker_session";
const sessionSeconds = 8 * 60 * 60;

export const cookieOptions = {
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.NODE_ENV === "production",
  path: "/",
} as const;

function config() {
  const code = process.env.DEMO_ACCESS_CODE;
  const secret = process.env.SESSION_SECRET;
  if (!code || code.length < 12 || code.length > 128 || !secret || secret.length < 32) return;
  return { code, key: createHmac("sha256", secret).update(code).digest() };
}

export function loginEnabled() {
  return Boolean(config());
}

function hash(value: string) {
  return createHash("sha256").update(value).digest();
}

function signature(data: string, key: Buffer) {
  return createHmac("sha256", key).update(data).digest("base64url");
}

export function createSession(code: unknown) {
  const settings = config();
  if (!settings) throw new ApiError(503, "login_not_configured", "请在服务端配置评委访问码和会话密钥。");
  if (typeof code !== "string" || code.length > 128 || !timingSafeEqual(hash(code), hash(settings.code))) {
    throw new ApiError(401, "invalid_access_code", "访问码有误。");
  }
  const expires = Math.floor(Date.now() / 1000) + sessionSeconds;
  const id = randomBytes(18).toString("base64url");
  const payload = `${id}.${expires}`;
  return { value: `${payload}.${signature(payload, settings.key)}`, maxAge: sessionSeconds };
}

export async function currentSession() {
  const settings = config();
  if (!settings) return;
  const token = (await cookies()).get(sessionCookie)?.value ?? "";
  const fields = /^([\w-]{24})\.(\d{10})\.([\w-]{43})$/.exec(token);
  if (!fields) return;
  const [, id, expires, mac] = fields;
  if (Number(expires) <= Math.floor(Date.now() / 1000)) return;
  const expected = signature(`${id}.${expires}`, settings.key);
  if (timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return id;
}

export async function requireSession() {
  const session = await currentSession();
  if (!session) throw new ApiError(401, "session_required", "请先使用评委访问码登录。");
  return session;
}
