import { createHmac, timingSafeEqual } from "node:crypto";
import type { AccountStatus } from "@/lib/account";
import { environment, serverEnvironment } from "./environment";
import { ApiError } from "./http";
import { normalizePassword, verifyPassword } from "./passwords.cjs";
import { cookieValue, sessionCookieHeader, sessionSigningSecret } from "./session-cookie";

const sessionCookie = () => environment.getStore()?.localProviders ? "pathlab_local_session" : "pathlab_session";
const sessionSeconds = 8 * 60 * 60;

type AccountRow = {
  id: string; name: string; password_hash: string | null; session_version: number; status: AccountStatus;
};
const sessionFields = "id, name, session_version, status";

function sign(payload: string) {
  return createHmac("sha256", sessionSigningSecret()).update(payload).digest("base64url");
}

function equal(left: string, right: string) {
  return left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));
}

export function sessionHeader(request: Request, value = "", maxAge = 0) {
  return sessionCookieHeader(request, sessionCookie(), "/", value, maxAge);
}

export function sessionForAccount(account: { id: string; name: string; session_version: number }, maxAge = sessionSeconds) {
  const expires = Math.floor(Date.now() / 1000) + maxAge;
  const payload = `${account.id}.${account.session_version}.${expires}`;
  return { value: `${payload}.${sign(payload)}`, maxAge, account: { id: account.id, name: account.name } };
}

export async function createSession(username: string | undefined, input: unknown) {
  const password = normalizePassword(input);
  const invalid = new ApiError(401, "invalid_credentials", "用户名或密码有误。");
  if (!username || !password) throw invalid;
  const row = await serverEnvironment().DB.prepare(`SELECT ${sessionFields}, password_hash FROM accounts WHERE username = ?`)
    .bind(username).first<AccountRow>();
  if (!await verifyPassword(password, row?.password_hash) || !row) throw invalid;
  if (row.status === "pending") throw new ApiError(403, "account_pending", "申请正在等待审核。");
  if (row.status === "rejected") throw new ApiError(403, "account_rejected", "申请未通过，请联系管理员。");
  if (row.status !== "active") throw new ApiError(403, "account_disabled", "账号已停用，请联系管理员。");
  return sessionForAccount(row);
}

export async function currentSession(request: Request) {
  const raw = cookieValue(request, sessionCookie());
  const fields = /^([a-f0-9-]{36})\.(\d+)\.(\d{10})\.([\w-]{43})$/.exec(raw);
  if (!fields) return;
  const [, id, version, expires, mac] = fields;
  if (Number(expires) <= Date.now() / 1000 || !equal(mac, sign(`${id}.${version}.${expires}`))) return;
  const row = await serverEnvironment().DB.prepare(`SELECT ${sessionFields} FROM accounts WHERE id = ?`)
    .bind(id).first<AccountRow>();
  if (row?.status === "active" && row.session_version === Number(version)) return { id, name: row.name };
}

export async function requireSession(request: Request) {
  const session = await currentSession(request);
  if (!session) throw new ApiError(401, "session_required", "请先登录。");
  const expected = request.headers.get("X-PathLab-Account");
  if (expected && expected !== session.id) throw new ApiError(401, "session_changed", "当前账号已切换，请重新打开工作台。");
  return session.id;
}
