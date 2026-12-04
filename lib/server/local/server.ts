import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { onRequest } from "@/functions/api/[[path]]";
import type { SessionView } from "@/lib/account";
import { environment, type ServerEnvironment } from "../environment";
import { ApiError, guard, json, readJson, requiredText } from "../http";
import { llmOptions } from "../llm";
import { currentSession, requireSession, sessionForAccount, sessionHeader } from "../session";
import { zhihuConfigured } from "../zhihu";
import { createLocalProviders, readRemote, type LocalCatalog, type RemoteFetch } from "./providers";
import { openLocalDatabase } from "./sqlite";
import { createWorkspaceSync } from "./workspace";

const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".webp": "image/webp",
  ".png": "image/png", ".jpg": "image/jpeg", ".avif": "image/avif", ".woff2": "font/woff2", ".mp4": "video/mp4",
};

const agentPaths = new Set(["/api/probe", "/api/atlas/interview", "/api/consultation"]);
const savedPaths = new Set([...agentPaths, "/api/conversations", "/api/atlas", "/api/favorites", "/api/revisit"]);
const localSessionAge = 30 * 86_400;

function cloudUrl(value: string) {
  const url = new URL(value);
  if (url.href !== url.origin + "/" || (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1"))) {
    throw new Error("本机工作台的站点地址须为 HTTPS 源站。");
  }
  return url;
}

export async function startLocalServer({ origin, port, database, migrations, assets }: {
  origin: string; port: number; database: string; migrations: string; assets: string;
}) {
  const site = cloudUrl(origin);
  const local = openLocalDatabase(database, migrations);
  if (local.get("site") && local.get("site") !== site.origin) throw new Error("请为不同站点使用不同的本机工作区目录。");
  local.set("site", site.origin);
  const signingSecret = local.get("secret") ?? randomBytes(32).toString("hex");
  local.set("secret", signingSecret);
  let catalog: LocalCatalog = JSON.parse(local.get("catalog") ?? '{"models":[],"zhihuReady":false,"ready":false}');
  let cookie = local.get("website_session");
  let owner = local.get("owner");
  const remote: RemoteFetch = async (path, init) => {
    const headers = new Headers(init?.headers);
    if (cookie && path !== "/api/session" && !headers.has("Cookie")) headers.set("Cookie", cookie);
    if (owner && path !== "/api/session") headers.set("X-PathLab-Account", owner);
    if (init?.body !== undefined) headers.set("Content-Type", "application/json");
    return fetch(new URL(path, site), { ...init, headers, redirect: "error", cache: "no-store" });
  };
  const workspace = createWorkspaceSync(local, remote);
  let pendingAgentRequests = 0;
  let pendingMutations = 0;
  const env: ServerEnvironment = { DB: local.db, SESSION_SECRET: signingSecret,
    localProviders: createLocalProviders(site.origin, catalog, remote) };

  async function localApi(request: Request, path: string, waitUntil: (task: Promise<void>) => void) {
    return environment.run(env, () => guard(async () => {
      if (path === "/api/session") {
        if (request.method === "GET") {
          const account = await currentSession(request);
          if (!account) throw new ApiError(401, "session_required", "请先登录网站账号。");
          return json({ account, modelCatalog: llmOptions(), zhihuReady: zhihuConfigured(), localWorkspace: true });
        }
        if (request.method === "DELETE") {
          await readJson(request);
          cookie = undefined;
          local.set("website_session", "");
          if (owner) local.sql.prepare("UPDATE accounts SET session_version = session_version + 1 WHERE id = ?").run(owner);
          return json({ ok: true }, 200, { "Set-Cookie": sessionHeader(request) });
        }
        if (request.method === "POST") {
          const body = await readJson(request);
          const response = await remote(path, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(12_000) })
            .catch(() => { throw new ApiError(503, "site_unavailable", "暂时无法连接网站，请联网后登录。"); });
          if (!response.ok) return new Response(response.body, { status: response.status, headers: {
            "Content-Type": "application/json", "Cache-Control": "no-store", ...(response.headers.get("Retry-After") && {
              "Retry-After": response.headers.get("Retry-After")!,
            }),
          } });
          const receivedCookie = response.headers.get("Set-Cookie")?.match(/^pathlab_session=[\w.-]+(?=;|$)/)?.[0];
          const { account } = await readRemote<SessionView>(response);
          if (!receivedCookie || !/^[a-f0-9-]{36}$/.test(account?.id) || typeof account.name !== "string") {
            throw new ApiError(502, "invalid_site_session", "网站登录响应不完整。");
          }
          if (owner && owner !== account.id) {
            throw new ApiError(409, "local_account_changed", "此工作区已绑定另一个账号，请为新账号打开独立的本机工作区。");
          }
          const nextCatalog = await readRemote<LocalCatalog>(await remote("/api/local-provider", {
            headers: { Cookie: receivedCookie }, signal: AbortSignal.timeout(8_000),
          }));
          if (!nextCatalog.ready) throw new ApiError(503, "provider_gateway_unavailable", "网站暂未启用本机版供应商网关。");
          owner = account.id;
          cookie = receivedCookie;
          catalog = nextCatalog;
          env.localProviders = createLocalProviders(site.origin, catalog, remote);
          const row = local.transaction(() => {
            local.set("owner", account.id);
            local.set("website_session", receivedCookie);
            local.set("catalog", JSON.stringify(catalog));
            return local.sql.prepare(`INSERT INTO accounts(id, name, status, created_at) VALUES (?, ?, 'active', ?)
              ON CONFLICT(id) DO UPDATE SET name = excluded.name, status = 'active' RETURNING id, name, session_version`)
              .get(account.id, account.name, Date.now()) as { id: string; name: string; session_version: number };
          });
          const session = sessionForAccount(row, localSessionAge);
          return json({ account, modelCatalog: llmOptions(), zhihuReady: zhihuConfigured(), localWorkspace: true }, 200,
            { "Set-Cookie": sessionHeader(request, session.value, session.maxAge) });
        }
      }
      if (path === "/api/quota" && request.method === "GET") {
        await requireSession(request);
        const response = await remote(path, { signal: AbortSignal.timeout(5_000) });
        return json(await readRemote(response));
      }
      if (path === "/api/local-workspace") {
        const account = await requireSession(request);
        if (request.method === "POST") {
          const body = await readJson(request);
          if (pendingAgentRequests) throw new ApiError(409, "workspace_busy", "等本机的探索完成后再恢复备份。");
          await workspace.restore(account, requiredText(body.id, 36, "备份编号"));
          return json({ ok: true });
        }
        if (request.method === "GET") {
          const query = new URL(request.url).searchParams;
          return json({ ...workspace.status(), empty: workspace.empty(),
            ...(query.has("list") && { backups: await workspace.list() }) });
        }
      }
      return onRequest({ request, env, waitUntil });
    }));
  }

  const root = resolve(assets);
  const server = createServer((incoming, outgoing) => {
    void handle(incoming, outgoing).catch((error) => {
      if (outgoing.destroyed) return;
      if (outgoing.headersSent) outgoing.destroy();
      else outgoing.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }).end("本机服务暂时无法完成请求。");
      if (!(error instanceof Error && error.name === "AbortError")) console.error("local request failed", error);
    });
  });

  async function handle(incoming: IncomingMessage, outgoing: ServerResponse) {
    const address = server.address();
    const authority = typeof address === "object" && address ? `127.0.0.1:${address.port}` : "";
    const url = new URL(incoming.url ?? "/", `http://${authority}`);
    if (incoming.headers.host !== authority || url.host !== authority ||
        (incoming.headers.origin && incoming.headers.origin !== url.origin)) {
      outgoing.writeHead(403).end();
      return;
    }
    const method = incoming.method ?? "GET";
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (!path.startsWith("/api/")) {
      if (method !== "GET" && method !== "HEAD") {
        outgoing.writeHead(405).end();
        return;
      }
      const extension = extname(path);
      const name = path === "/" ? "index.html" : decodeURIComponent(path.slice(1)) + (extension ? "" : ".html");
      const file = resolve(root, name);
      if (!file.startsWith(root + sep)) {
        outgoing.writeHead(404).end();
        return;
      }
      const body = await readFile(file).catch(() => undefined);
      if (!body) outgoing.writeHead(404).end();
      else {
        const content = name === "app.html" ? body.toString("utf8").replace("<head>", '<head><meta name="pathlab-runtime" content="local">') : body;
        outgoing.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream",
        "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin",
        "Cache-Control": path.startsWith("/_next/static/") ? "public, max-age=31536000, immutable" : "no-cache" })
          .end(method === "HEAD" ? undefined : content);
      }
      return;
    }

    const isAgent = method === "POST" && agentPaths.has(path);
    const isMutation = method !== "GET" && savedPaths.has(path);
    const requestController = new AbortController();
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (typeof value === "string" && !name.startsWith("x-forwarded-")) headers.set(name, value);
    }
    const requestOptions = { method, headers, signal: requestController.signal,
      ...(method !== "GET" && method !== "HEAD" && { body: Readable.toWeb(incoming) as ReadableStream, duplex: "half" }),
    };
    const request = new Request(url, requestOptions);
    if (!isAgent) outgoing.once("close", () => requestController.abort());
    const tasks: Promise<void>[] = [];
    if (isAgent) pendingAgentRequests++;
    if (isMutation) pendingMutations++;
    try {
      const response = await localApi(request, path, (task) => { tasks.push(task); });
      if (!outgoing.destroyed) outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      const reader = response.body?.getReader();
      if (reader) {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!outgoing.destroyed && !outgoing.write(value)) await writableAgain(outgoing);
            if (!isAgent && outgoing.destroyed) break;
          }
        } finally { await reader.cancel().catch(() => {}); }
      }
      if (!outgoing.destroyed) outgoing.end();
      // 监听者关掉页面时，仍读完本机 Agent 输出，让持久化正常完成。
      await Promise.allSettled(tasks);
      if (isMutation && response.ok) workspace.change();
    } finally {
      if (isAgent) pendingAgentRequests--;
      if (isMutation) pendingMutations--;
    }
  }

  const timer = setInterval(() => {
    if (owner && cookie && !pendingAgentRequests && !pendingMutations) void workspace.sync(owner);
  }, 15_000);
  timer.unref();
  server.once("close", () => clearInterval(timer));
  await new Promise<void>((accept, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => { server.off("error", reject); accept(); });
  });
  return { server, sync: () => owner && cookie && !pendingAgentRequests && !pendingMutations ? workspace.sync(owner) : undefined,
    closeDatabase: () => local.sql.close() };
}

function writableAgain(stream: ServerResponse) {
  return new Promise<void>((resolve) => {
    const ready = () => { stream.off("drain", ready); stream.off("close", ready); resolve(); };
    stream.once("drain", ready);
    stream.once("close", ready);
    if (stream.destroyed) ready();
  });
}
