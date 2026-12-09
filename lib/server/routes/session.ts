import { createSession, currentSession, requireAccount, sessionHeader } from "../session";
import { ApiError, guard, json, readJson } from "../http";
import { serverEnvironment } from "../environment";
import { limitAuth, withLoginCooldown } from "../auth-rate-limit";
import { normalizeUsername } from "../passwords.cjs";
import { llmOptions } from "../llm";
import { zhihuConfigured } from "../zhihu";
import type { AccountSummary } from "@/lib/account";
import { normalizeKanshanAvatarVariant } from "@/lib/person-avatars";

function bootstrap(account: AccountSummary, publicExperience = false) {
  return { account, modelCatalog: llmOptions(publicExperience), zhihuReady: zhihuConfigured() };
}

export function GET(request: Request) {
  return guard(async () => {
    const session = await currentSession(request);
    if (!session) throw new ApiError(401, "session_required", "请先登录。");
    const { publicExperience, ...account } = session;
    return json(bootstrap(account, publicExperience));
  });
}

export function POST(request: Request) {
  return guard(async () => {
    const body = await readJson(request);
    const username = normalizeUsername(body.username);
    await limitAuth(request, "login");
    const session = await withLoginCooldown(username, () => createSession(username, body.password));
    return json(bootstrap(session.account), 200, { "Set-Cookie": sessionHeader(request, session.value, session.maxAge) });
  });
}

export function PATCH(request: Request) {
  return guard(async () => {
    const { id } = await requireAccount(request);
    const body = await readJson(request);
    const avatar = normalizeKanshanAvatarVariant(body.avatar);
    if (!avatar) throw new ApiError(400, "invalid_avatar", "这款小像暂不可用，请重新选择。");
    const saved = await serverEnvironment().DB.prepare("UPDATE accounts SET avatar = ? WHERE id = ? AND status = 'active' RETURNING avatar")
      .bind(avatar, id).first<{ avatar: typeof avatar }>();
    if (!saved) throw new ApiError(401, "session_required", "请先登录。");
    return json(saved);
  });
}

export function DELETE(request: Request) {
  return guard(async () => {
    await readJson(request);
    return json({ ok: true }, 200, { "Set-Cookie": sessionHeader(request) });
  });
}
