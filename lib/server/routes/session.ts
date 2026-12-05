import { createSession, currentSession, sessionHeader } from "../session";
import { guard, json, readJson } from "../http";
import { limitAuth, withLoginCooldown } from "../auth-rate-limit";
import { normalizeUsername } from "../passwords.cjs";
import { llmOptions } from "../llm";
import { zhihuConfigured } from "../zhihu";
import type { AccountSummary } from "@/lib/account";

function bootstrap(account: AccountSummary, publicExperience = false) {
  return { account, modelCatalog: llmOptions(publicExperience), zhihuReady: zhihuConfigured() };
}

export function GET(request: Request) {
  return guard(async () => {
    const account = await currentSession(request);
    return account ? json(bootstrap({ id: account.id, name: account.name }, account.publicExperience))
      : json({ error: { code: "session_required", message: "请先登录。" } }, 401);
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

export function DELETE(request: Request) {
  return guard(async () => {
    await readJson(request);
    return json({ ok: true }, 200, { "Set-Cookie": sessionHeader(request) });
  });
}
