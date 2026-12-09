import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { compilerOptions, pristineLoad, transpiledRequire } from "./helpers/transpile.mjs";

const { require, restore } = transpiledRequire(import.meta.url);
const http = require("../lib/server/http.ts");
const { ApiError } = http;
const { searchLimits } = require("../lib/search-types.ts");
const conversations = require("../lib/server/agent/conversations.ts");
const experiencesLib = require("../lib/experiences.ts");
const revisitLib = require("../lib/revisit.ts");
const consultationLib = require("../lib/consultation.ts");
const conversationCodec = require("../lib/server/agent/conversation-codec.ts");
const messageQuotes = require("../lib/message-quotes.ts");
const readMessageQuotes = require("../lib/server/message-quotes.ts");
const { environment, serverEnvironment } = require("../lib/server/environment.ts");
const zhihuOAuth = require("../lib/server/routes/zhihu-oauth.ts");
const publicStatsLib = require("../lib/public-stats.ts");
const publicStatsRoute = require("../lib/server/routes/public-stats.ts");
const { currentSession, requireAccount } = require("../lib/server/session.ts");
const personAvatars = require("../lib/person-avatars.ts");
restore();

// Load a route module with its direct imports replaced by test doubles. The
// route itself is transpiled from the real source so c8 maps coverage back to it.
function loadRoute(relativeFile, mocks) {
  const file = fileURLToPath(new URL(relativeFile, import.meta.url));
  const source = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions }).outputText;
  Module._load = function (id, parent, ...args) {
    if (parent?.filename === file && Object.hasOwn(mocks, id)) return mocks[id];
    return pristineLoad.call(this, id, ...args);
  };
  try {
    const loaded = new Module(file);
    loaded.filename = file;
    loaded.paths = Module._nodeModulePaths(dirname(file));
    loaded._compile(source, file);
    return loaded.exports;
  } finally {
    Module._load = pristineLoad;
  }
}

function jsonRequest(body, headers = {}) {
  return new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function readNdjson(response) {
  const text = await response.text();
  return text.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

test("probe validates resumes before charging their separate rate bucket and claims them as the same turn", async () => {
  const saved = conversations.createConversation("acct", "saved", "原始提问");
  const handoff = { type: "run.handoff", runId: "previous", elapsedMs: 20 };
  saved.history.push({ message: "原始提问", events: [handoff] });
  saved.run = { modelId: "fixture", resumeModel: { model: "deepseek-flash", endpoint: "https://model.example/", profileId: "generic" } };
  const limits = [];
  const claims = [];
  const budgetOwners = [];
  class Store {
    async load(id) {
      if (id !== saved.id) throw new ApiError(404, "conversation_missing", "找不到探索。");
      return structuredClone(saved);
    }
    async claim(conversation, operationId, newTurn) {
      claims.push([conversation.id, operationId, newTurn]);
      return "next-run";
    }
    async save() {}
  }
  const probe = loadRoute("../lib/server/routes/probe.ts", {
    "@/lib/server/agent/conversations": conversations,
    "@/lib/server/agent/experiences": { canvasCheckpoint: () => "画布" },
    "@/lib/server/agent/conversation-history": { conversationHistory: () => [] },
    "../agent/conversation-store": { ConversationStore: Store },
    "../agent/probe-stream": { createProbeStream: ({ started }) => new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode(JSON.stringify(started) + "\n"));
      controller.close();
    } }) },
    "../agent/probe-recording": { recordProbe: () => ({}) },
    "../environment": { serverEnvironment: () => ({ DB: {} }) },
    "../daily-budget": { requireDailyBudget: async (owner) => budgetOwners.push(owner) },
    "@/lib/server/agent/canvas-interactions": {},
    "@/lib/server/http": http,
    "@/lib/server/rate-limit": { limit: (...args) => limits.push(args) },
    "@/lib/server/session": { requireAccount: async () => ({ id: "acct", publicExperience: false }) },
    "@/lib/server/llm": { llmSettings: () => ({ id: "fixture", ...saved.run.resumeModel, endpoint: new URL(saved.run.resumeModel.endpoint) }) },
    "@/lib/server/llm-profiles": { selectedReasoning: () => undefined },
    "@/lib/model-usage": require("../lib/model-usage.ts"),
    "@/lib/message-quotes": messageQuotes,
    "../message-quotes": readMessageQuotes,
  });
  const payload = { conversationId: saved.id, resume: { runId: handoff.runId }, operationId: "op-2" };
  assert.equal((await probe.POST(jsonRequest({ ...payload, conversationId: "other" }))).status, 404);
  assert.equal((await probe.POST(jsonRequest({ ...payload, resume: { runId: "stale" } }))).status, 409);
  assert.equal((await probe.POST(jsonRequest({ ...payload, message: "新问题" }))).status, 400);
  assert.deepEqual(limits, []);
  assert.deepEqual(claims, []);
  assert.deepEqual(budgetOwners, []);

  const newTurn = await probe.POST(jsonRequest({ message: "新问题", operationId: "op-1" }));
  assert.equal(newTurn.status, 200);
  assert.equal((await readNdjson(newTurn))[0].operationId, "op-1");
  const next = await probe.POST(jsonRequest(payload));
  assert.equal(next.status, 200);
  const [start] = await readNdjson(next);
  assert.deepEqual(start.resume, { runId: handoff.runId, handoff: true });
  assert.deepEqual(limits, [["probe:acct", 6, 60], ["probe-resume:acct", 40, 60]]);
  assert.deepEqual(claims, [["op-1", "op-1", true], ["saved", "op-2", false]]);
  assert.deepEqual(budgetOwners, ["acct", "acct"]);
});

test("probe releases the claimed lease via interrupt when its initial save fails", async ({ mock }) => {
  mock.method(console, "error", () => {});
  const saved = conversations.createConversation("acct", "saved", "原始提问");
  saved.history.push({ message: "原始提问", events: [{ type: "run.handoff", runId: "previous", elapsedMs: 20 }] });
  saved.run = { modelId: "fixture", resumeModel: { model: "fixture", endpoint: "https://model.example/", profileId: "generic" } };
  const interrupted = [];
  const stopped = [];
  class Store {
    async load() { return structuredClone(saved); }
    async claim() { return "next-run"; }
    async save() { throw new Error("D1 write failed"); }
    async interrupt(id, runId) { interrupted.push([id, runId]); return true; }
    async stop(id, runId) { stopped.push([id, runId]); return true; }
  }
  const probe = loadRoute("../lib/server/routes/probe.ts", {
    "@/lib/server/agent/conversations": conversations,
    "@/lib/server/agent/experiences": { canvasCheckpoint: () => "画布" },
    "@/lib/server/agent/conversation-history": { conversationHistory: () => [] },
    "../agent/conversation-store": { ConversationStore: Store },
    "../agent/probe-stream": { createProbeStream: () => new ReadableStream() },
    "../agent/probe-recording": { recordProbe: () => ({}) },
    "../environment": { serverEnvironment: () => ({ DB: {} }) },
    "../daily-budget": {},
    "@/lib/server/agent/canvas-interactions": {},
    "@/lib/server/http": http,
    "@/lib/server/rate-limit": { limit: () => {} },
    "@/lib/server/session": { requireAccount: async () => ({ id: "acct", publicExperience: false }) },
    "@/lib/server/llm": { llmSettings: () => ({ id: "fixture", ...saved.run.resumeModel, endpoint: new URL(saved.run.resumeModel.endpoint) }) },
    "@/lib/server/llm-profiles": { selectedReasoning: () => undefined },
    "@/lib/model-usage": { isDeepSeekFlash: () => false },
    "@/lib/message-quotes": messageQuotes,
    "../message-quotes": readMessageQuotes,
  });
  const response = await probe.POST(jsonRequest({ conversationId: saved.id, resume: { runId: "previous" }, operationId: "op-fail" }));
  assert.equal(response.status, 500);
  assert.deepEqual(interrupted, [[saved.id, "next-run"]]);
  assert.deepEqual(stopped, []);
});

// --- session route ---------------------------------------------------------

function sessionRoute({ currentSession = async () => undefined, createSession, requireAccount, header = () => "cleared" } = {}) {
  return loadRoute("../lib/server/routes/session.ts", {
    "../session": {
      currentSession,
      requireAccount,
      createSession: createSession ?? (async () => ({ account: { id: "acct", name: "测试" }, value: "v", maxAge: 60 })),
      sessionHeader: header,
    },
    "../http": http,
    "../environment": { serverEnvironment },
    "@/lib/person-avatars": personAvatars,
    "../auth-rate-limit": { limitAuth: async () => {}, withLoginCooldown: async (_username, authenticate) => authenticate() },
    "../passwords.cjs": { normalizeUsername: (value) => value },
    "../llm": { llmOptions: () => ({ models: [{ id: "m", name: "模型", reasoningLevels: [] }], defaultId: "m" }) },
    "../zhihu": { zhihuConfigured: () => true },
  });
}

test("session GET bootstraps a signed-in account and rejects anonymous requests", async () => {
  const route = sessionRoute({ currentSession: async () => ({ id: "acct", name: "测试" }) });
  const ok = await route.GET(new Request("http://localhost/api/session"));
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.deepEqual(body.account, { id: "acct", name: "测试" });
  assert.equal(body.zhihuReady, true);
  assert.equal(body.modelCatalog.models[0].id, "m");

  const anon = await sessionRoute().GET(new Request("http://localhost/api/session"));
  assert.equal(anon.status, 401);
  assert.equal((await anon.json()).error.code, "session_required");
});

test("session POST logs in with a cookie and DELETE clears it", async () => {
  const route = sessionRoute({
    createSession: async (username, password) => {
      if (username !== "fixture" || password !== "good") throw new ApiError(401, "invalid_credentials", "用户名或密码有误");
      return { account: { id: "acct", name: "测试" }, value: "signed", maxAge: 60 };
    },
    header: (request, value = "", maxAge = 0) => `session=${value}; Max-Age=${maxAge}`,
  });
  const ok = await route.POST(jsonRequest({ username: "fixture", password: "good" }));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Set-Cookie"), "session=signed; Max-Age=60");

  const bad = await route.POST(jsonRequest({ username: "fixture", password: "wrong" }));
  assert.equal(bad.status, 401);
  assert.equal((await bad.json()).error.code, "invalid_credentials");

  const del = await route.DELETE(jsonRequest({}));
  assert.equal(del.status, 200);
  assert.equal(del.headers.get("Set-Cookie"), "session=; Max-Age=0", "DELETE clears the cookie with empty value and zero age");
});

test("知乎 OAuth 校验回调、复用账号且拒绝重新开通停用账号", async (context) => {
  const sqlite = new DatabaseSync(":memory:");
  context.after(() => sqlite.close());
  for (const migration of ["0001_accounts_and_history", "0002_account_approval_and_usage", "0028_zhihu_oauth"]) {
    sqlite.exec(readFileSync(new URL(`../migrations/${migration}.sql`, import.meta.url), "utf8"));
  }
  sqlite.exec("INSERT INTO accounts (id, username, name, status) VALUES ('old', 'password-user', '同名用户', 'active')");
  sqlite.exec(readFileSync(new URL("../migrations/0031_account_avatar.sql", import.meta.url), "utf8"));
  const env = {
    SESSION_SECRET: "test-session-key-that-is-at-least-32-characters",
    ZHIHU_OAUTH_APP_ID: "1095",
    ZHIHU_OAUTH_APP_KEY: "fixture-app-key",
    DB: {
      prepare(sql) {
        const statement = sqlite.prepare(sql);
        return { bind: (...params) => ({
          async first() { return statement.get(...params) ?? null; },
          async run() { return { meta: { changes: Number(statement.run(...params).changes) } }; },
        }) };
      },
      batch: (statements) => Promise.all(statements.map((statement) => statement.run())),
    },
  };
  const origin = "https://pathlab.example";
  const startUrl = origin + "/api/auth/zhihu";
  const callbackUrl = startUrl + "/callback";
  let profile = { hash_id: "fixture-hash-id", fullname: "同名用户" };
  let tokenPayload = { access_token: "fixture-token" };
  context.mock.method(console, "warn", () => {});
  const calls = context.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url.origin, "https://openapi.zhihu.com");
    assert.equal(init.redirect, "manual");
    if (url.pathname === "/access_token") {
      assert.equal(init.method, "POST");
      assert.deepEqual(Object.fromEntries(init.body), {
        app_id: "1095", app_key: "fixture-app-key", grant_type: "authorization_code",
        redirect_uri: callbackUrl, code: "fixture-code",
      });
      assert.deepEqual(init.headers, { "Content-Type": "application/x-www-form-urlencoded" });
      return tokenPayload instanceof Response ? tokenPayload : Response.json(tokenPayload);
    }
    assert.equal(url.pathname, "/user");
    assert.deepEqual(init.headers, { Authorization: "Bearer fixture-token" });
    return Response.json({ code: 20000, data: profile });
  });

  async function start() {
    const request = new Request(startUrl, {
      method: "POST", headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" }, body: "{}",
    });
    const response = await environment.run(env, () => zhihuOAuth.POST(request));
    assert.equal(response.status, 200);
    const authorization = new URL((await response.json()).url);
    assert.equal(authorization.origin + authorization.pathname, "https://openapi.zhihu.com/authorize");
    assert.equal(authorization.searchParams.get("app_id"), "1095");
    assert.equal(authorization.searchParams.get("redirect_uri"), callbackUrl);
    assert.equal(authorization.searchParams.has("app_key"), false);
    const cookie = response.headers.get("Set-Cookie");
    assert.match(cookie, /^__Host-pathlab_zhihu_oauth=.*HttpOnly; SameSite=Lax; Secure$/);
    return { state: authorization.searchParams.get("state"), cookie: cookie.split(";")[0] };
  }

  function callback({ state, cookie }, query = { authorization_code: "fixture-code", state }) {
    const request = new Request(callbackUrl + "?" + new URLSearchParams(query), {
      headers: cookie ? { Cookie: cookie } : undefined,
    });
    return environment.run(env, () => zhihuOAuth.callback(request));
  }

  function loggedIn(response) {
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), "/app");
    const session = response.headers.getSetCookie().find((value) => value.startsWith("pathlab_session="));
    assert.match(session, /HttpOnly; SameSite=Strict; Secure$/);
    const request = new Request(origin + "/api/session", { headers: { Cookie: session.split(";")[0] } });
    return environment.run(env, () => currentSession(request));
  }

  const unconfigured = await environment.run({ ...env, ZHIHU_OAUTH_APP_KEY: undefined },
    () => zhihuOAuth.GET(new Request(startUrl)));
  assert.deepEqual(await unconfigured.json(), { ready: false });
  const attempt = await start();
  assert.equal((await callback(attempt, { authorization_code: "fixture-code" })).headers.get("Location"), "/app?zhihu_login=unverified");
  assert.equal((await callback({ ...attempt, cookie: undefined })).headers.get("Location"), "/app?zhihu_login=expired");
  assert.equal((await callback({ ...attempt, state: "A".repeat(43) })).headers.get("Location"), "/app?zhihu_login=expired");
  assert.equal(calls.mock.callCount(), 0);

  const [accepted, replay] = await Promise.all([callback(attempt), callback(attempt)]);
  assert.equal(replay.headers.get("Location"), "/app?zhihu_login=expired");
  const first = await loggedIn(accepted);
  assert.equal(first.name, "同名用户");
  assert.notEqual(first.id, "old");
  assert.equal(first.avatar, undefined);
  assert.equal(calls.mock.callCount(), 2);

  const route = sessionRoute({ currentSession, requireAccount });
  const cookie = accepted.headers.getSetCookie().find((value) => value.startsWith("pathlab_session=")).split(";")[0];
  const sessionUrl = origin + "/api/session";
  function changeAvatar(avatar, account = first.id, signedIn = true) {
    const request = new Request(sessionUrl, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin", "X-PathLab-Account": account,
        ...(signedIn && { Cookie: cookie }) },
      body: JSON.stringify({ avatar }),
    });
    return environment.run(env, () => route.PATCH(request));
  }
  assert.equal((await changeAvatar("/any/image.png")).status, 400);
  assert.equal((await changeAvatar("scarf", "old")).status, 401);
  assert.equal((await changeAvatar("glasses", first.id, false)).status, 401);
  sqlite.prepare("UPDATE accounts SET avatar = ? WHERE id = ?").run("scarf-sit", first.id);
  const legacySession = await environment.run(env, () => route.GET(new Request(sessionUrl, { headers: { Cookie: cookie } })));
  assert.equal((await legacySession.json()).account.avatar, "scarf");
  const legacySave = await changeAvatar("scarf-sit");
  assert.equal(legacySave.status, 200);
  assert.deepEqual(await legacySave.json(), { avatar: "scarf" });
  assert.equal(sqlite.prepare("SELECT avatar FROM accounts WHERE id = ?").get(first.id).avatar, "scarf");
  for (const avatar of ["scarf", "plain", "scarf-wave", "scarf-wave"]) {
    const response = await changeAvatar(avatar);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { avatar });
  }
  assert.equal(sqlite.prepare("SELECT avatar FROM accounts WHERE id = 'old'").get().avatar, null);
  const sessionSnapshot = await environment.run(env, () => route.GET(new Request(sessionUrl, { headers: { Cookie: cookie } })));
  assert.deepEqual((await sessionSnapshot.json()).account, { id: first.id, name: first.name, avatar: "scarf-wave" });

  profile = { ...profile, fullname: "改名后" };
  tokenPayload = { code: 20000, data: { access_token: "fixture-token" } };
  assert.deepEqual(await loggedIn(await callback(await start())), { id: first.id, name: "改名后", publicExperience: true, avatar: "scarf-wave" });
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM accounts").get().total, 2);

  const cancelled = await start();
  assert.equal((await callback(cancelled, { state: cancelled.state, error: "access_denied" })).headers.get("Location"),
    "/app?zhihu_login=cancelled");
  const expired = await start();
  sqlite.exec("UPDATE zhihu_oauth_attempts SET expires_at = 0");
  assert.equal((await callback(expired)).headers.get("Location"), "/app?zhihu_login=expired");

  profile = { fullname: "只有昵称", uid: 969570047710216200 };
  assert.equal((await callback(await start())).headers.get("Location"), "/app?zhihu_login=profile");
  profile = { hash_id: "fixture-hash-id", fullname: "改名后" };
  tokenPayload = { Code: "20000", Data: { access_token: "fixture-token" } };
  sqlite.prepare("UPDATE accounts SET status = 'disabled' WHERE id = ?").run(first.id);
  assert.equal((await loggedIn(accepted)), undefined);
  assert.equal((await callback(await start())).headers.get("Location"), "/app?zhihu_login=disabled");
  tokenPayload = { code: 20001, data: { access_token: "fixture-token" } };
  assert.equal((await callback(await start())).headers.get("Location"), "/app?zhihu_login=token");
  tokenPayload = new Response(null, { status: 302, headers: { Location: "https://example.invalid/redirect" } });
  const beforeRedirect = calls.mock.callCount();
  assert.equal((await callback(await start())).headers.get("Location"), "/app?zhihu_login=token");
  assert.equal(calls.mock.callCount(), beforeRedirect + 1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM accounts").get().total, 2);
});

// --- search route ----------------------------------------------------------

function searchRoute({ requireAccount = async () => ({ id: "acct", publicExperience: false }), search } = {}) {
  let lastCall;
  const route = loadRoute("../lib/server/routes/search.ts", {
    "@/lib/search-types": { searchLimits },
    "@/lib/server/http": http,
    "@/lib/server/rate-limit": { limit: () => {} },
    "@/lib/server/session": { requireAccount },
    "@/lib/server/daily-budget": { recordPublicSearch: async () => {} },
    "@/lib/server/zhihu": { search: async (...args) => { lastCall = args; return search ? search(...args) : { scope: args[0], items: [], hasMore: false }; } },
  });
  return { route, calls: () => lastCall };
}

test("search route validates scope, keyword and count before querying", async () => {
  const { route } = searchRoute();
  assert.equal((await route.POST(jsonRequest({ scope: "google", query: "x" }))).status, 400);
  assert.equal((await route.POST(jsonRequest({ scope: "zhihu" }))).status, 400, "missing keyword");
  assert.equal((await route.POST(jsonRequest({ scope: "zhihu", query: "x", count: 0 }))).status, 400);
  assert.equal((await route.POST(jsonRequest({ scope: "zhihu", query: "x", count: 1.5 }))).status, 400);
  assert.equal((await route.POST(jsonRequest({ scope: "zhihu", query: "x", count: searchLimits.zhihu + 1 }))).status, 400);
  assert.equal((await route.POST(jsonRequest({ scope: "web", query: "x", count: searchLimits.web + 1 }))).status, 400);
  const badCode = await route.POST(jsonRequest({ scope: "google", query: "x" }));
  assert.equal((await badCode.json()).error.code, "invalid_scope");
});

test("search route passes freshness and cancellation and surfaces auth failures", async () => {
  const { route, calls } = searchRoute();
  const request = jsonRequest({ scope: "zhihu", query: "  关键词  ", count: 3 }, { "cache-control": "no-cache" });
  const ok = await route.POST(request);
  assert.equal(ok.status, 200);
  assert.deepEqual(calls().slice(0, 3), ["zhihu", "关键词", 3]);
  assert.deepEqual(calls()[3], { fresh: true, signal: request.signal });

  const cachedRequest = jsonRequest({ scope: "web", query: "x" }, { "cache-control": "max-age=10" });
  const stale = await route.POST(cachedRequest);
  assert.equal(stale.status, 200);
  assert.deepEqual(calls()[3], { fresh: false, signal: cachedRequest.signal });

  const denied = searchRoute({ requireAccount: async () => { throw new ApiError(401, "session_required", "请登录"); } });
  const response = await denied.route.POST(jsonRequest({ scope: "zhihu", query: "x" }));
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, "session_required");
});

// --- llm route -------------------------------------------------------------

function llmRoute({ complete, settings = {}, requireSession = async () => "acct", requireDailyBudget = async () => {} } = {}) {
  return loadRoute("../lib/server/routes/llm.ts", {
    "@/lib/server/http": http,
    "@/lib/model-usage": require("../lib/model-usage.ts"),
    "@/lib/server/daily-budget": { requireDailyBudget },
    "@/lib/server/llm": {
      llmSettings: (id) => ({ id: id ?? "m", ...settings }),
      complete: complete ?? (async () => ({ text: "回答" })),
    },
    "@/lib/server/rate-limit": { limit: () => {} },
    "@/lib/server/session": { requireSession },
  });
}

test("llm route validates prompt and returns a plain completion for non-stream requests", async () => {
  let seen;
  const route = llmRoute({ complete: async (messages) => { seen = messages; return { text: "回答", model: "m" }; } });
  assert.equal((await route.POST(jsonRequest({ prompt: "  " }))).status, 400);
  assert.equal((await route.POST(jsonRequest({ prompt: "x".repeat(1501) }))).status, 400);

  const response = await route.POST(jsonRequest({ prompt: "  问题  ", modelId: "m" }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { text: "回答", model: "m" });
  assert.deepEqual(seen, [{ role: "user", content: "问题" }]);
});

test("llm route streams deltas, a completion event and provider errors as ndjson", async () => {
  const budgetOwners = [];
  const streamed = llmRoute({
    settings: { model: "deepseek-flash" },
    requireDailyBudget: async (owner) => budgetOwners.push(owner),
    complete: async (_m, _s, streaming) => {
      streaming.onText("第一段");
      streaming.onText("第二段");
      return { model: "deepseek-flash" };
    },
  });
  const ok = await streamed.POST(jsonRequest({ prompt: "问题", stream: true }));
  assert.equal(ok.headers.get("Content-Type"), "application/x-ndjson; charset=utf-8");
  assert.deepEqual(await readNdjson(ok), [
    { type: "assistant.delta", text: "第一段" },
    { type: "assistant.delta", text: "第二段" },
    { type: "llm.end", model: "deepseek-flash" },
  ]);
  assert.deepEqual(budgetOwners, ["acct"]);

  const failing = llmRoute({ complete: async () => { throw new ApiError(429, "upstream_quota", "额度受限"); } });
  const failed = await failing.POST(jsonRequest({ prompt: "问题", stream: true }));
  assert.deepEqual(await readNdjson(failed), [
    { type: "llm.error", error: { code: "upstream_quota", message: "额度受限" } },
  ]);
});

// --- conversations route ---------------------------------------------------

function conversationsRoute({ requireSession = async () => "acct" } = {}) {
  const calls = [];
  class Store {
    constructor(db, session) { calls.push(["construct", session]); }
    async list() { return [{ id: "c1", title: "研究一" }]; }
    async detail(id) { return { id, title: "详情" }; }
    async preview(id) { calls.push(["preview", id]); return { revision: 3, turnCount: 2 }; }
    async status(id) { calls.push(["status", id]); return { status: "running", revision: 3, activeRunId: "r1" }; }
    async rename(id, title) { calls.push(["rename", id, title]); return { id, title }; }
    async delete(id) { calls.push(["delete", id]); }
    async revert(id, target, revision) {
      calls.push(["revert", id, target, revision]);
      if (target === 1) throw new ApiError(409, "snapshot_missing", "该轮次缺少画布快照，暂不支持撤回。");
      return { conversation: { id, revision: revision + 1, turns: [] }, input: { message: "原始提问" } };
    }
  }
  const route = loadRoute("../lib/server/routes/conversations.ts", {
    "../agent/conversation-store": { ConversationStore: Store },
    "../environment": { serverEnvironment: () => ({ DB: {} }) },
    "../http": http,
    "../session": { requireSession },
  });
  return { route, calls };
}

test("conversations route lists, details, renames and deletes through the store", async () => {
  const { route, calls } = conversationsRoute();
  const list = await route.GET(new Request("http://localhost/api/conversations"));
  assert.deepEqual(await list.json(), [{ id: "c1", title: "研究一" }]);

  const detail = await route.GET(new Request("http://localhost/api/conversations?id=c2"));
  assert.deepEqual(await detail.json(), { conversation: { id: "c2", title: "详情" } });

  const preview = await route.GET(new Request("http://localhost/api/conversations?id=c2&preview=1"));
  assert.deepEqual(await preview.json(), { conversation: { revision: 3, turnCount: 2 } });
  assert.deepEqual(calls.at(-1), ["preview", "c2"]);

  const status = await route.GET(new Request("http://localhost/api/conversations?id=c2&status=1"));
  assert.deepEqual(await status.json(), { conversation: { status: "running", revision: 3, activeRunId: "r1" } });
  assert.deepEqual(calls.at(-1), ["status", "c2"]);

  const renamed = await route.PATCH(jsonRequest({ id: "c1", title: "  新标题  " }));
  assert.deepEqual(await renamed.json(), { conversation: { id: "c1", title: "新标题" } });
  assert.deepEqual(calls.at(-1), ["rename", "c1", "新标题"]);

  const badTitle = await route.PATCH(jsonRequest({ id: "c1", title: "  " }));
  assert.equal(badTitle.status, 400);

  const removed = await route.DELETE(jsonRequest({ id: "c1" }));
  assert.deepEqual(await removed.json(), { ok: true });
  assert.deepEqual(calls.at(-1), ["delete", "c1"]);
});

test("conversations route validates the expected version and zero-based revert target", async () => {
  const { route, calls } = conversationsRoute();
  const request = { id: "c1", revision: 7, targetTurnIndex: 0 };
  const response = await route.POST(jsonRequest(request));
  assert.deepEqual(await response.json(), { conversation: { id: "c1", revision: 8, turns: [] }, input: { message: "原始提问" } });
  assert.deepEqual(calls.at(-1), ["revert", "c1", 0, 7]);
  for (const input of [{ revision: undefined }, { revision: "7" }, { targetTurnIndex: -1 }, { targetTurnIndex: 1.5 }]) {
    const rejected = await route.POST(jsonRequest({ ...request, ...input }));
    assert.equal(rejected.status, 400);
    assert.equal((await rejected.json()).error.code, "invalid_revert");
    assert.deepEqual(calls.at(-1), ["construct", "acct"]);
  }
  const missing = await route.POST(jsonRequest({ ...request, targetTurnIndex: 1 }));
  assert.equal(missing.status, 409);
  assert.equal((await missing.json()).error.code, "snapshot_missing");
});

test("conversations route denies unauthenticated access", async () => {
  const { route } = conversationsRoute({ requireSession: async () => { throw new ApiError(401, "session_required", "请登录"); } });
  const response = await route.GET(new Request("http://localhost/api/conversations"));
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, "session_required");
  assert.equal((await route.POST(jsonRequest({ id: "c1", revision: 7, targetTurnIndex: 0 }))).status, 401);
});

// --- diagnostics route ---------------------------------------------------

test("diagnostics route records client disconnect metadata and ignores empty errors gracefully", async () => {
  const recorded = [];
  const route = loadRoute("../lib/server/routes/diagnostics.ts", {
    "../diagnostics": { recordDiagnostic: async (entry) => recorded.push(entry) },
    "../http": http,
    "../rate-limit": { limit: () => {} },
    "../session": { requireSession: async () => "acct" },
  });
  assert.equal((await route.POST(jsonRequest({ message: "missing code" }))).status, 400);
  const ok = await route.POST(jsonRequest({
    code: "stream_closed",
    message: "连接已中断",
    conversationId: "c1",
    runId: "r1",
    status: 200,
    elapsedMs: 1200,
    sinceLastReceivedMs: 400,
    rayId: "ray-1",
  }));
  assert.equal(ok.status, 200);
  assert.deepEqual(recorded, [{
    source: "client",
    code: "stream_closed",
    message: "连接已中断",
    owner: "acct",
    conversationId: "c1",
    runId: "r1",
    httpStatus: 200,
    elapsedMs: 1200,
    sinceLastMs: 400,
    rayId: "ray-1",
  }]);
  const report = new Request("http://localhost/api/diagnostics", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Ray": "report-ray" },
    body: JSON.stringify({ code: "stream_connect_timeout" }),
  });
  assert.equal((await route.POST(report)).status, 200);
  assert.equal(recorded.at(-1).rayId, undefined);
});

// --- atlas route -----------------------------------------------------------

function atlasRoute({ requireSession = async () => "acct" } = {}) {
  const calls = [];
  class Store {
    constructor(db, session) { calls.push(["construct", session]); }
    async snapshot() { return { version: 2, folders: [], placements: [] }; }
    async apply(change) { calls.push(["apply", change]); return { ok: true, version: 3 }; }
  }
  const route = loadRoute("../lib/server/routes/atlas.ts", {
    "@/lib/atlas": require("../lib/atlas.ts"),
    "../atlas-store": { AtlasStore: Store },
    "../environment": { serverEnvironment: () => ({ DB: {} }) },
    "../http": http,
    "../session": { requireSession },
  });
  return { route, calls };
}

test("atlas route enforces auth, validates folder/placement mutations and delegates to AtlasStore", async () => {
  const denied = atlasRoute({ requireSession: async () => { throw new ApiError(401, "session_required", "请登录"); } });
  assert.equal((await denied.route.GET(new Request("http://localhost/api/atlas"))).status, 401);

  const { route, calls } = atlasRoute();
  const getRes = await route.GET(new Request("http://localhost/api/atlas"));
  assert.deepEqual(await getRes.json(), { version: 2, folders: [], placements: [] });

  assert.equal((await route.POST(jsonRequest({ action: "unknown" }))).status, 400);
  assert.equal((await route.POST(jsonRequest({
    action: "createFolder",
    folder: { id: "bad-uuid", title: "新文件夹", anchorSlot: 0, offset: { x: 0, y: 0 }, items: ["c1", "c2"], updatedAt: 10 },
  }))).status, 400);
  assert.equal((await route.POST(jsonRequest({
    action: "createFolder",
    folder: { id: "11111111-1111-4111-8111-111111111111", title: "新文件夹", anchorSlot: 0, offset: { x: 0, y: 0 }, items: ["c1", "c1"], updatedAt: 10 },
  }))).status, 400);
  assert.equal((await route.POST(jsonRequest({
    action: "movePlace",
    conversationId: "c1",
    anchorSlot: -1,
    offset: { x: 0, y: 0 },
    updatedAt: 10,
  }))).status, 400);

  const okCreate = await route.POST(jsonRequest({
    id: "op-1",
    action: "createFolder",
    folder: {
      id: "11111111-1111-4111-8111-111111111111",
      title: "  新文件夹  ",
      anchorSlot: 1,
      offset: { x: 5.5, y: -12 },
      items: ["c1", "c2"],
      updatedAt: 1234,
    },
  }));
  assert.equal(okCreate.status, 200);
  assert.deepEqual(await okCreate.json(), { ok: true, version: 3 });
  assert.equal(calls.at(-1)[1].folder.title, "新文件夹");
});

// --- revisit route ---------------------------------------------------------

test("revisit route windows recent people while including older favorited people without bystander leakage", async () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE accounts (id TEXT PRIMARY KEY, favorites_version INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE conversations (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, updated_at INTEGER NOT NULL,
      branch_id TEXT NOT NULL DEFAULT 'original'
    );
    CREATE TABLE conversation_parts (
      conversation_id TEXT NOT NULL, section TEXT NOT NULL, ordinal INTEGER NOT NULL, chunk INTEGER NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY (conversation_id, section, ordinal, chunk)
    );
    CREATE TABLE favorites (
      owner TEXT NOT NULL, id TEXT NOT NULL, source_key TEXT, entry TEXT, created_at INTEGER NOT NULL, canonical_id TEXT,
      PRIMARY KEY (owner, id)
    );
    INSERT INTO accounts (id) VALUES ('acct');
  `);
  sqlite.exec(readFileSync(new URL("../migrations/0021_person_visits.sql", import.meta.url), "utf8"));
  const db = {
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      const wrap = (params) => ({
        execSync() {
          if (stmt.columns().length) return { results: stmt.all(...params), meta: { changes: 0 } };
          return { results: [], meta: { changes: Number(stmt.run(...params).changes) } };
        },
        async run() { return this.execSync(); },
        async first() { return stmt.get(...params) ?? null; },
        async all() { return { results: stmt.all(...params), meta: { changes: 0 } }; },
      });
      return { bind: (...params) => wrap(params), ...wrap([]) };
    },
    async batch(statements) {
      return statements.map((statement) => statement.execSync());
    },
  };

  const makeCollection = (prefix, count, twoCardsFirst = false) => ({
    query: prefix,
    revision: 1,
    groups: [
      { id: `${prefix}-m`, title: "当时", role: "mirror" },
      { id: `${prefix}-s`, title: "后来", role: "solution" },
    ],
    items: Array.from({ length: count }, (_, index) => {
      const base = {
        id: `${prefix}-card-${index}`,
        groupId: `${prefix}-m`,
        personRef: `${prefix}-p-${index}`,
        nickname: `${prefix}-人${index}`,
        title: `${prefix}-题${index}`,
        identity: "身份",
        summary: "摘要",
        relevance: "关联",
        sections: [],
        source: { ref: `${prefix}-src-${index}`, title: "原文", author: "作者", url: "https://www.zhihu.com/question/1/answer/1", excerpt: "" },
      };
      if (twoCardsFirst && index === 0) {
        return [base, { ...base, id: `${prefix}-card-${index}-later`, groupId: `${prefix}-s` }];
      }
      return [base];
    }).flat(),
    order: [],
  });

  const insertConv = sqlite.prepare("INSERT INTO conversations (id, owner, title, updated_at) VALUES (?, 'acct', ?, ?)");
  const insertPart = sqlite.prepare("INSERT INTO conversation_parts (conversation_id, section, ordinal, chunk, body) VALUES (?, 'state', 0, 0, ?)");
  const insertVisit = sqlite.prepare("INSERT INTO person_visits (owner, conversation_id, person_key, card_id, viewed_at) VALUES ('acct', ?, ?, ?, ?)");

  // Old conversation: person 0 is favorited on her mirror card while visit points to her solution card; person 1 is NOT favorited
  const oldCol = makeCollection("old", 2, true);
  insertConv.run("conv-old", "旧探索", 100);
  insertPart.run("conv-old", JSON.stringify({ experiences: oldCol }));
  insertVisit.run("conv-old", JSON.stringify(["old-src-0", "old-p-0"]), "old-card-0-later", 10);
  insertVisit.run("conv-old", JSON.stringify(["old-src-1", "old-p-1"]), "old-card-1", 20);
  sqlite.prepare("INSERT INTO favorites (owner, id, source_key, entry, created_at) VALUES ('acct', 'fav-1', 'sk-1', ?, 50)")
    .run(JSON.stringify({ id: "fav-1", kind: "person", conversationId: "conv-old", target: "person:old-card-0", title: "标题", text: "摘要", exploration: "旧探索", createdAt: 50 }));

  // New conversation with 3 recent visits
  const newCol = makeCollection("new", 3);
  insertConv.run("conv-new", "新探索", 200);
  insertPart.run("conv-new", JSON.stringify({ experiences: newCol }));
  insertVisit.run("conv-new", JSON.stringify(["new-src-0", "new-p-0"]), "new-card-0", 100);
  insertVisit.run("conv-new", JSON.stringify(["new-src-1", "new-p-1"]), "new-card-1", 200);
  insertVisit.run("conv-new", JSON.stringify(["new-src-2", "new-p-2"]), "new-card-2", 300);

  const revisitRoute = loadRoute("../lib/server/routes/revisit.ts", {
    "@/lib/experiences": experiencesLib,
    "@/lib/revisit": revisitLib,
    "../agent/conversation-codec": conversationCodec,
    "../environment": { serverEnvironment: () => ({ DB: db }) },
    "../http": http,
    "../session": { requireSession: async () => "acct" },
  });

  assert.equal((await revisitRoute.GET(new Request("http://localhost/api/revisit?limit=0"))).status, 400);
  assert.equal((await revisitRoute.GET(new Request("http://localhost/api/revisit?limit=bad"))).status, 400);

  // limit=2 -> newest 2 visits (new-2, new-1) + old favorited person (old-0), excluding old-1 bystander and new-0
  const limited = await (await revisitRoute.GET(new Request("http://localhost/api/revisit?limit=2"))).json();
  assert.equal(limited.visits.length, 5);
  assert.equal(limited.hasMore, true);
  assert.deepEqual(limited.people.map(({ visit }) => visit.cardId), ["new-card-2", "new-card-1", "old-card-0-later"]);

  // limit=4 -> covers remaining non-pinned (new-0, old-1) as well -> hasMore becomes false
  const expanded = await (await revisitRoute.GET(new Request("http://localhost/api/revisit?limit=4"))).json();
  assert.equal(expanded.hasMore, false);
  assert.equal(expanded.people.length, 5);

  // No limit -> backwards-compatible full response
  const full = await (await revisitRoute.GET(new Request("http://localhost/api/revisit"))).json();
  assert.equal(full.hasMore, false);
  assert.equal(full.people.length, 5);
});

// --- consultation list route -----------------------------------------------

test("consultation GET without target params lists current-branch consultations with draft previews", async () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE accounts (id TEXT PRIMARY KEY);
    CREATE TABLE conversations (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, updated_at INTEGER NOT NULL,
      branch_id TEXT NOT NULL DEFAULT 'original'
    );
    CREATE TABLE conversation_parts (
      conversation_id TEXT NOT NULL, section TEXT NOT NULL, ordinal INTEGER NOT NULL, chunk INTEGER NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY (conversation_id, section, ordinal, chunk)
    );
    INSERT INTO accounts (id) VALUES ('acct'), ('other');
  `);
  sqlite.exec(readFileSync(new URL("../migrations/0024_consultation_turns.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("../migrations/0025_consultation_branches.sql", import.meta.url), "utf8"));
  const db = {
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      const wrap = (params) => ({
        execSync() {
          if (stmt.columns().length) return { results: stmt.all(...params), meta: { changes: 0 } };
          return { results: [], meta: { changes: Number(stmt.run(...params).changes) } };
        },
        async run() { return this.execSync(); },
        async first() { return stmt.get(...params) ?? null; },
        async all() { return { results: stmt.all(...params), meta: { changes: 0 } }; },
      });
      return { bind: (...params) => wrap(params), ...wrap([]) };
    },
    async batch(statements) {
      return statements.map((statement) => statement.execSync());
    },
  };

  const makeState = (cardId, author, url = "https://www.zhihu.com/question/1/answer/2") => JSON.stringify({
    experiences: {
      query: "提问",
      revision: 1,
      groups: [{ id: "g1", title: "经历", role: "general" }],
      items: [{
        id: cardId, groupId: "g1", nickname: "阿砚", title: "卡片标题", identity: "工程师",
        summary: "摘要", relevance: "相关", sections: [],
        source: { ref: "s1", title: "原文", author, url, excerpt: "" },
      }],
      order: [],
    },
  });

  const insertConv = sqlite.prepare("INSERT INTO conversations (id, owner, title, updated_at, branch_id) VALUES (?, ?, ?, ?, ?)");
  const insertPart = sqlite.prepare("INSERT INTO conversation_parts (conversation_id, section, ordinal, chunk, body) VALUES (?, 'state', 0, 0, ?)");
  const insertTurn = sqlite.prepare(`INSERT INTO consultation_turns
    (conversation_id, branch_id, card_id, operation_id, session_branch_id, previous_id, submitted_at, request_hash, claim_until, body)
    VALUES (?, ?, ?, ?, 'original', NULL, ?, 'h', 0, ?)`);
  const insertBranch = sqlite.prepare(`INSERT INTO consultation_branches
    (conversation_id, branch_id, card_id, session_branch_id, head_id, position) VALUES (?, ?, ?, 'original', ?, 1)`);

  insertConv.run("c1", "acct", "探索一", 100, "original");
  insertPart.run("c1", makeState("card-1", "作者甲"));
  insertTurn.run("c1", "original", "card-1", "op-1", 1000, JSON.stringify({
    id: "op-1", sessionBranchId: "original", previousId: null, submittedAt: 1000,
    response: { text: "请教" }, draft: "",
    frames: [{ atMs: 10, event: { type: "consultation.draft", body: "你好，想向你请教这段经历。" } }],
  }));
  insertBranch.run("c1", "original", "card-1", "op-1");

  // Reverted active branch on c2 -> head_id is NULL, so draftPreview should be omitted
  insertConv.run("c2", "acct", "探索二", 200, "original");
  insertPart.run("c2", makeState("card-2", "作者乙"));
  insertTurn.run("c2", "original", "card-2", "op-2", 2000, JSON.stringify({
    id: "op-2", sessionBranchId: "original", previousId: null, submittedAt: 2000,
    response: { text: "开场" }, draft: "旧草稿", frames: [],
  }));
  insertBranch.run("c2", "original", "card-2", null);

  // Switched-away branch on c3 & another user's conversation c4 -> excluded
  insertConv.run("c3", "acct", "探索三", 300, "fork");
  insertPart.run("c3", makeState("card-3", "作者丙"));
  insertTurn.run("c3", "original", "card-3", "op-3", 3000, JSON.stringify({
    id: "op-3", sessionBranchId: "original", previousId: null, submittedAt: 3000,
    response: { text: "开场" }, draft: "", frames: [],
  }));
  insertConv.run("c4", "other", "别人的探索", 400, "original");
  insertPart.run("c4", makeState("card-4", "作者丁"));
  insertTurn.run("c4", "original", "card-4", "op-4", 4000, JSON.stringify({
    id: "op-4", sessionBranchId: "original", previousId: null, submittedAt: 4000,
    response: { text: "开场" }, draft: "", frames: [],
  }));

  const storeMod = loadRoute("../lib/server/consultation-store.ts", {
    "@/lib/consultation": consultationLib,
    "@/lib/experiences": experiencesLib,
    "./agent/conversation-codec": conversationCodec,
    "./http": http,
  });
  const route = loadRoute("../lib/server/routes/consultation.ts", {
    "@/lib/consultation": consultationLib,
    "@/lib/agent-questions": require("../lib/agent-questions.ts"),
    "../agent/ask-user-question": {},
    "../agent/consultation-context": { loadConsultationContext: async () => { throw new Error("unexpected"); } },
    "../agent/consultation-trace": {},
    "../agent/consultation": {},
    "../consultation-store": storeMod,
    "../environment": { serverEnvironment: () => ({ DB: db }) },
    "../http": http,
    "../rate-limit": {},
    "../message-quotes": readMessageQuotes,
    "../session": { requireSession: async () => "acct" },
  });

  // Partial target param still validates and returns 400
  assert.equal((await route.GET(new Request("http://localhost/api/consultation?before=1"))).status, 400);

  const list = await (await route.GET(new Request("http://localhost/api/consultation"))).json();
  assert.equal(list.items.length, 2);
  assert.deepEqual(list.items.map((item) => [item.target.cardId, item.author, item.draftPreview, item.latestDraft]), [
    ["card-2", "作者乙", undefined, undefined],
    ["card-1", "作者甲", "你好，想向你请教这段经历。", "你好，想向你请教这段经历。"],
  ]);
});

// --- public stats route & formatting --------------------------------------

test("publicStatsLib formats counts and compact token totals", () => {
  assert.equal(publicStatsLib.formatStatCount(undefined), "—");
  assert.equal(publicStatsLib.formatStatCount(0), "0");
  assert.equal(publicStatsLib.formatStatCount(1234), "1,234");
  assert.equal(publicStatsLib.formatCompactTokens(undefined), "—");
  assert.equal(publicStatsLib.formatCompactTokens(8420), "8,420");
  assert.equal(publicStatsLib.formatCompactTokens(9245926), "924.6 万");
  assert.equal(publicStatsLib.formatCompactTokens(125000000), "1.25 亿");
});

test("public-stats aggregates active Zhihu users across all four modes, caches per DB, and omits PII", async (context) => {
  const sqlite = new DatabaseSync(":memory:");
  context.after(() => sqlite.close());
  for (const migration of [
    "0001_accounts_and_history",
    "0002_account_approval_and_usage",
    "0020_conversation_branches",
    "0022_atlas_interviews",
    "0023_atlas_interview_branches",
    "0024_consultation_turns",
    "0028_zhihu_oauth",
    "0030_group_chat",
  ]) {
    sqlite.exec(readFileSync(new URL(`../migrations/${migration}.sql`, import.meta.url), "utf8"));
  }
  sqlite.exec("UPDATE usage_tracking SET started_at = 1795347780000 WHERE id = 1");

  sqlite.exec(`
    INSERT INTO accounts (id, username, name, status, zhihu_subject) VALUES
      ('zhihu-1', NULL, '知乎甲', 'active', 'sub-1'),
      ('zhihu-2', NULL, '知乎乙', 'active', 'sub-2'),
      ('zhihu-disabled', NULL, '已停用知乎', 'disabled', 'sub-3'),
      ('pwd-admin', 'admin', '管理员', 'active', NULL);

    INSERT INTO conversations (id, owner, title, updated_at, branch_id) VALUES
      ('c-zhihu-1', 'zhihu-1', '探索1', 100, 'original'),
      ('c-zhihu-2', 'zhihu-2', '探索2', 200, 'original'),
      ('c-pwd', 'pwd-admin', '内部测试', 300, 'original');

    INSERT INTO operations (owner, id, conversation_id, submitted_at) VALUES
      ('zhihu-1', 'op-1', 'c-zhihu-1', 1000),
      ('zhihu-1', 'op-2', 'c-zhihu-1', 2000),
      ('zhihu-1', 'op-resume', 'c-zhihu-1', NULL),
      ('zhihu-disabled', 'op-dis', 'c-zhihu-1', 3000),
      ('pwd-admin', 'op-pwd', 'c-pwd', 4000);

    INSERT INTO atlas_interviews (owner, revision, rounds, phase) VALUES
      ('zhihu-1', 2, 2, 'interview'),
      ('pwd-admin', 1, 1, 'interview');
    INSERT INTO atlas_interview_turns (owner, revision, operation_id, body) VALUES
      ('zhihu-1', 1, 'iv-1', '{}'),
      ('zhihu-1', 2, 'iv-2', '{}'),
      ('pwd-admin', 1, 'iv-pwd', '{}');
    INSERT INTO atlas_interview_branches (owner, id, viewed_at) VALUES ('zhihu-1', 'old', 1000);
    INSERT INTO atlas_interview_branch_turns (owner, branch_id, revision, operation_id, body) VALUES
      ('zhihu-1', 'old', 1, 'iv-1', '{}'),
      ('zhihu-1', 'old', 2, 'iv-branch-only', '{}');

    INSERT INTO consultation_turns
      (conversation_id, branch_id, card_id, operation_id, session_branch_id, previous_id, submitted_at, request_hash, claim_until, body)
    VALUES
      ('c-zhihu-2', 'original', 'card-1', 'con-1', 'original', NULL, 1000, 'h1', 0, '{}'),
      ('c-zhihu-2', 'original', 'card-1', 'con-2', 'original', 'con-1', 2000, 'h2', 0, '{}'),
      ('c-zhihu-2', 'original', 'card-1', 'con-pending', 'original', 'con-2', 3000, 'h3', 0, NULL),
      ('c-pwd', 'original', 'card-1', 'con-pwd', 'original', NULL, 4000, 'h4', 0, '{}');

    INSERT INTO group_chat_rooms (owner, id, updated_at, state) VALUES
      ('zhihu-2', 'room-1', 100, '{}'),
      ('pwd-admin', 'room-pwd', 100, '{}');
    INSERT INTO group_chat_messages (owner, room_id, seq, operation, speaker, body) VALUES
      ('zhihu-2', 'room-1', 1, 'gc-1', 'user', '{}'),
      ('zhihu-2', 'room-1', 2, NULL, 'm1', '{}'),
      ('zhihu-2', 'room-1', 3, 'gc-2', 'user', '{}'),
      ('pwd-admin', 'room-pwd', 1, 'gc-pwd', 'user', '{}');

    INSERT INTO model_usage_calls (id, owner, requested_at, model, input_tokens, output_tokens) VALUES
      ('m1', 'zhihu-1', 1000, 'deepseek', 1000, 100),
      ('m2', 'zhihu-1', 2000, 'deepseek', 2000, 200),
      ('m3', 'zhihu-2', 3000, 'deepseek', 500, 50),
      ('m4', 'zhihu-disabled', 4000, 'deepseek', 9999, 999),
      ('m5', 'pwd-admin', 5000, 'deepseek', 8888, 888);
  `);

  const makeDb = () => ({
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      const wrap = (params) => ({
        async first() { return statement.get(...params) ?? null; },
        async run() { return { meta: { changes: Number(statement.run(...params).changes) } }; },
      });
      return { bind: (...params) => wrap(params), ...wrap([]) };
    },
  });

  const db = makeDb();
  const response = await environment.run({ DB: db }, () => publicStatsRoute.GET());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=60, s-maxage=300");
  const payload = await response.json();
  assert.deepEqual(Object.keys(payload).sort(), [
    "calls",
    "inputTokens",
    "interactions",
    "outputTokens",
    "startedAt",
    "zhihuUsers",
  ]);
  assert.deepEqual(payload, {
    startedAt: 1795347780000,
    zhihuUsers: 2,
    interactions: 9,
    calls: 3,
    inputTokens: 3500,
    outputTokens: 350,
  });

  // Same DB instance uses isolate cache within TTL; a fresh DB reference reads updated counts.
  sqlite.exec("INSERT INTO accounts (id, username, name, status, zhihu_subject) VALUES ('zhihu-3', NULL, '知乎丙', 'active', 'sub-4')");
  const cachedPayload = await (await environment.run({ DB: db }, () => publicStatsRoute.GET())).json();
  assert.equal(cachedPayload.zhihuUsers, 2);

  const freshPayload = await (await environment.run({ DB: makeDb() }, () => publicStatsRoute.GET())).json();
  assert.equal(freshPayload.zhihuUsers, 3);
});
