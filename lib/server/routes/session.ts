import { createSession, currentSession, sessionHeader } from "../session";
import { errorResponse, json, readJson } from "../http";
import { limitAuth, withLoginCooldown } from "../auth-rate-limit";
import { normalizeUsername } from "../passwords.cjs";
import { llmOptions } from "../llm";
import { zhihuConfigured } from "../zhihu";
import type { AccountSummary } from "@/lib/account";

function bootstrap(account: AccountSummary) {
  return { account, modelCatalog: llmOptions(), zhihuReady: zhihuConfigured() };
}

export async function GET(request: Request) {
  try {
    const account = await currentSession(request);
    return account ? json(bootstrap(account)) : json({ error: { code: "session_required", message: "请先登录。" } }, 401);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const username = normalizeUsername(body.username);
    await limitAuth(request, "login");
    const session = await withLoginCooldown(username, () => createSession(username, body.password));
    return json(bootstrap(session.account), 200, { "Set-Cookie": sessionHeader(request, session.value, session.maxAge) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    await readJson(request);
    return json({ ok: true }, 200, { "Set-Cookie": sessionHeader(request) });
  } catch (error) {
    return errorResponse(error);
  }
}
