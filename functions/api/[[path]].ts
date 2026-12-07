import { environment, type ServerEnvironment } from "@/lib/server/environment";
import { json } from "@/lib/server/http";
import * as conversations from "@/lib/server/routes/conversations";
import * as llm from "@/lib/server/routes/llm";
import * as probe from "@/lib/server/routes/probe";
import * as publicStats from "@/lib/server/routes/public-stats";
import * as quota from "@/lib/server/routes/quota";
import * as search from "@/lib/server/routes/search";
import * as session from "@/lib/server/routes/session";
import * as zhihuOAuth from "@/lib/server/routes/zhihu-oauth";
import * as applications from "@/lib/server/routes/applications";
import * as admin from "@/lib/server/routes/admin";
import * as atlas from "@/lib/server/routes/atlas";
import * as atlasInterview from "@/lib/server/routes/atlas-interview";
import * as canvasShares from "@/lib/server/routes/canvas-shares";
import * as diagnostics from "@/lib/server/routes/diagnostics";
import * as favorites from "@/lib/server/routes/favorites";
import * as revisit from "@/lib/server/routes/revisit";
import * as consultation from "@/lib/server/routes/consultation";
import * as groupChat from "@/lib/server/routes/group-chat";

type Handler = (request: Request, waitUntil?: (task: Promise<void>) => void) => Promise<Response>;
const routes = new Map<string, Record<string, Handler>>([
  ["/api/session", session], ["/api/conversations", conversations], ["/api/atlas", atlas],
  ["/api/auth/zhihu", { GET: zhihuOAuth.GET, POST: zhihuOAuth.POST }],
  ["/api/auth/zhihu/callback", { GET: zhihuOAuth.callback }],
  ["/api/atlas/interview", atlasInterview],
  ["/api/favorites", { GET: favorites.GET, POST: favorites.POST, DELETE: favorites.DELETE }],
  ["/api/revisit", revisit],
  ["/api/consultation", consultation],
  ["/api/group-chat", groupChat],
  ["/api/shares", { GET: canvasShares.GET, POST: canvasShares.POST, DELETE: canvasShares.DELETE }],
  ["/api/shared-canvas", { GET: canvasShares.publicCanvas }],
  ["/api/probe", probe], ["/api/llm", llm], ["/api/search", search],
  ["/api/public-stats", publicStats],
  ["/api/quota", quota], ["/api/diagnostics", diagnostics],
  ["/api/applications", applications], ["/api/admin/accounts", { GET: admin.accounts, POST: admin.review }],
  ["/api/admin/usage", { GET: admin.usage }], ["/api/admin/diagnostics", { GET: admin.diagnostics }],
  ["/api/admin/session", admin.session],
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
