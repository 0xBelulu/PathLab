import { environment, type ServerEnvironment } from "@/lib/server/environment";
import { json } from "@/lib/server/http";
import * as conversations from "@/lib/server/routes/conversations";
import * as llm from "@/lib/server/routes/llm";
import * as probe from "@/lib/server/routes/probe";
import * as expand from "@/lib/server/routes/expand";
import * as compare from "@/lib/server/routes/compare";
import * as search from "@/lib/server/routes/search";
import * as session from "@/lib/server/routes/session";
import * as applications from "@/lib/server/routes/applications";
import * as admin from "@/lib/server/routes/admin";

type Handler = (request: Request, waitUntil?: (task: Promise<void>) => void) => Promise<Response>;
const routes = new Map<string, Record<string, Handler>>([
  ["/api/session", session], ["/api/conversations", conversations],
  ["/api/probe", probe], ["/api/probe/expand", expand], ["/api/probe/compare", compare],
  ["/api/llm", llm], ["/api/search", search],
  ["/api/applications", applications], ["/api/admin/accounts", { GET: admin.accounts, POST: admin.review }],
  ["/api/admin/usage", { GET: admin.usage }], ["/api/admin/session", admin.session],
]);

export function onRequest({ request, env, waitUntil }: {
  request: Request; env: ServerEnvironment; waitUntil: (task: Promise<void>) => void;
}) {
  const route = routes.get(new URL(request.url).pathname.replace(/\/+$/, ""));
  if (!route) return json({ error: { code: "not_found", message: "找不到接口。" } }, 404);
  const handler = route[request.method];
  return handler ? environment.run(env, () => handler(request, waitUntil))
    : json({ error: { code: "method_not_allowed", message: "接口不支持此方法。" } }, 405);
}
