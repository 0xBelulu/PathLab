import { randomUUID } from "node:crypto";
import { passwordMaxLength, passwordMinLength } from "@/lib/password-policy.cjs";
import { limitAuth } from "../auth-rate-limit";
import { serverEnvironment } from "../environment";
import { ApiError, errorResponse, json, readJson, requiredText } from "../http";
import { hashPassword, isCommonPassword, normalizePassword, normalizeUsername } from "../passwords.cjs";

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    await limitAuth(request, "apply");
    const name = requiredText(body.name, 40, "队内称呼");
    const username = normalizeUsername(body.username);
    if (!username) throw new ApiError(400, "invalid_username", "用户名需为 3–32 个英文字母、数字、短横线或下划线，并以字母或数字开头。");
    const password = normalizePassword(body.password);
    if (!password || isCommonPassword(password, username)) {
      throw new ApiError(400, "invalid_password", `请设置 ${passwordMinLength}–${passwordMaxLength} 个字符的密码，避免常见组合或使用用户名。`);
    }
    const hash = await hashPassword(password);
    const account = await serverEnvironment().DB.prepare(`INSERT INTO accounts
      (id, username, name, password_hash, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)
      ON CONFLICT(username) DO NOTHING RETURNING id`)
      .bind(randomUUID(), username, name, hash, Date.now()).first();
    if (!account) throw new ApiError(409, "username_unavailable", "该用户名不可用，请选择其他用户名。");
    return json({ status: "pending" }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
