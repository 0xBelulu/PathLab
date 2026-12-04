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
const conversationCodec = require("../lib/server/agent/conversation-codec.ts");
const messageQuotes = require("../lib/message-quotes.ts");
const readMessageQuotes = require("../lib/server/message-quotes.ts");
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
    "@/lib/server/session": { requireSession: async () => "acct" },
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
    "@/lib/server/session": { requireSession: async () => "acct" },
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

function sessionRoute({ currentSession = async () => undefined, createSession, header = () => "cleared" } = {}) {
  return loadRoute("../lib/server/routes/session.ts", {
    "../session": {
      currentSession,
      createSession: createSession ?? (async () => ({ account: { id: "acct", name: "测试" }, value: "v", maxAge: 60 })),
      sessionHeader: header,
    },
    "../http": http,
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

// --- search route ----------------------------------------------------------

function searchRoute({ requireSession = async () => "acct", search } = {}) {
  let lastCall;
  const route = loadRoute("../lib/server/routes/search.ts", {
    "@/lib/search-types": { searchLimits },
    "@/lib/server/http": http,
    "@/lib/server/rate-limit": { limit: () => {} },
    "@/lib/server/session": { requireSession },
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

  const denied = searchRoute({ requireSession: async () => { throw new ApiError(401, "session_required", "请登录"); } });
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
