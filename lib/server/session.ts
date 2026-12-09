import { createHmac, timingSafeEqual } from "node:crypto";
import type { AccountStatus } from "@/lib/account";
import { normalizeKanshanAvatarVariant } from "@/lib/person-avatars";
import { serverEnvironment } from "./environment";
import { ApiError } from "./http";
import { normalizePassword, verifyPassword } from "./passwords.cjs";
import { cookieValue, sessionCookieHeader, sessionSigningSecret } from "./session-cookie";

const sessionCookie = "pathlab_session";
const sessionSeconds = 8 * 60 * 60;

type AccountRow = {
  id: string; name: string; session_version: number; status: AccountStatus; avatar: string | null;
};
const sessionFields = "id, name, session_version, status, avatar";

function accountSummary({ id, name, avatar: storedAvatar }: AccountRow) {
  const avatar = normalizeKanshanAvatarVariant(storedAvatar);
  return { id, name, ...(avatar && { avatar }) };
}

function sign(payload: string) {
  return createHmac("sha256", sessionSigningSecret()).update(payload).digest("base64url");
}

function equal(left: string, right: string) {
  return left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));
}

export function sessionHeader(request: Request, value = "", maxAge = 0) {
  return sessionCookieHeader(request, sessionCookie, "/", value, maxAge);
}

export async function createSession(username: string | undefined, input: unknown) {
  const password = normalizePassword(input);
  const invalid = new ApiError(401, "invalid_credentials", "用户名或密码有误。");
  if (!username || !password) throw invalid;
  const row = await serverEnvironment().DB.prepare(`SELECT ${sessionFields}, password_hash FROM accounts WHERE username = ?`)
    .bind(username).first<AccountRow & { password_hash: string | null }>();
  if (!await verifyPassword(password, row?.password_hash) || !row) throw invalid;
  return issueSession(row);
}

export function issueSession(row: AccountRow) {
  if (row.status === "pending") throw new ApiError(403, "account_pending", "申请正在等待审核。");
  if (row.status === "rejected") throw new ApiError(403, "account_rejected", "申请未通过，请联系管理员。");
  if (row.status !== "active") throw new ApiError(403, "account_disabled", "账号已停用，请联系管理员。");
  const expires = Math.floor(Date.now() / 1000) + sessionSeconds;
  const payload = `${row.id}.${row.session_version}.${expires}`;
  return { value: `${payload}.${sign(payload)}`, maxAge: sessionSeconds, account: accountSummary(row) };
}

export async function currentSession(request: Request) {
  const raw = cookieValue(request, sessionCookie);
  const fields = /^([a-f0-9-]{36})\.(\d+)\.(\d{10})\.([\w-]{43})$/.exec(raw);
  if (!fields) return;
  const [, id, version, expires, mac] = fields;
  if (Number(expires) <= Date.now() / 1000 || !equal(mac, sign(`${id}.${version}.${expires}`))) return;
  const row = await serverEnvironment().DB.prepare(`SELECT ${sessionFields}, zhihu_subject IS NOT NULL AS public_account
    FROM accounts WHERE id = ?`).bind(id).first<AccountRow & { public_account: number }>();
  if (row?.status === "active" && row.session_version === Number(version)) {
    return { ...accountSummary(row), publicExperience: Boolean(row.public_account) };
  }
}

export async function requireAccount(request: Request) {
  const session = await currentSession(request);
  if (!session) throw new ApiError(401, "session_required", "请先登录。");
  const expected = request.headers.get("X-PathLab-Account");
  if (expected && expected !== session.id) throw new ApiError(401, "session_changed", "当前账号已切换，请重新打开工作台。");
  return session;
}

export async function requireSession(request: Request) {
  return (await requireAccount(request)).id;
}
