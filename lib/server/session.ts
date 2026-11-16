import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { serverEnvironment, setting } from "./environment";
import { ApiError } from "./http";

const sessionCookie = "pathlab_session";
const sessionSeconds = 8 * 60 * 60;

type AccountRow = { id: string; name: string; key_hash: string; key_version: number; disabled: number };

function secret() {
  const value = setting(serverEnvironment(), "SESSION_SECRET");
  if (!value || value.length < 32) throw new ApiError(503, "login_not_configured", "请在服务端配置会话密钥。");
  return value;
}

function sign(payload: string) {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

async function account(id: string) {
  return serverEnvironment().DB.prepare("SELECT id, name, key_hash, key_version, disabled FROM accounts WHERE id = ?")
    .bind(id).first<AccountRow>();
}

function equal(left: string, right: string) {
  return left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));
}

export function sessionHeader(request: Request, value = "", maxAge = 0) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${sessionCookie}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Strict${secure}`;
}

export async function createSession(key: unknown) {
  const fields = typeof key === "string" ? /^pl_([a-f0-9-]{36})\.([\w-]{43})$/.exec(key) : null;
  const row = fields ? await account(fields[1]) : null;
  const digest = fields ? createHash("sha256").update(fields[2]).digest("hex") : "";
  if (!row || row.disabled || !equal(digest, row.key_hash)) {
    throw new ApiError(401, "invalid_access_key", "个人登录 key 有误或已停用。");
  }
  const expires = Math.floor(Date.now() / 1000) + sessionSeconds;
  const payload = `${row.id}.${row.key_version}.${expires}`;
  return { value: `${payload}.${sign(payload)}`, maxAge: sessionSeconds, account: { id: row.id, name: row.name } };
}

export async function currentSession(request: Request) {
  const raw = request.headers.get("Cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(sessionCookie + "="))?.slice(sessionCookie.length + 1) ?? "";
  const fields = /^([a-f0-9-]{36})\.(\d+)\.(\d{10})\.([\w-]{43})$/.exec(raw);
  if (!fields) return;
  const [, id, version, expires, mac] = fields;
  if (Number(expires) <= Date.now() / 1000 || !equal(mac, sign(`${id}.${version}.${expires}`))) return;
  const row = await account(id);
  if (row && !row.disabled && row.key_version === Number(version)) return { id, name: row.name };
}

export async function requireSession(request: Request) {
  const session = await currentSession(request);
  if (!session) throw new ApiError(401, "session_required", "请用个人 key 登录。");
  const expected = request.headers.get("X-PathLab-Account");
  if (expected && expected !== session.id) throw new ApiError(401, "session_changed", "当前账号已切换，请重新打开工作台。");
  return session.id;
}
