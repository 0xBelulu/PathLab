import { createSession, currentSession, sessionHeader } from "../session";
import { errorResponse, json, readJson } from "../http";
import { limit } from "../rate-limit";
import { llmOptions } from "../llm";
import { zhihuConfigured } from "../zhihu";
import type { AccountSummary } from "@/lib/account";

function bootstrap(account: AccountSummary) {
  return { account, modelCatalog: llmOptions(), zhihuReady: zhihuConfigured() };
}

export async function GET(request: Request) {
  try {
    const account = await currentSession(request);
    return account ? json(bootstrap(account)) : json({ error: { code: "session_required", message: "请用个人 key 登录。" } }, 401);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    limit("login:all", 30, 60);
    const session = await createSession(body.key);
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
