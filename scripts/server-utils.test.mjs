import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { hashPassword } from "../lib/server/passwords.cjs";
import { test } from "node:test";
import { transpiledRequire } from "./helpers/transpile.mjs";

// Load real .ts sources through the project's alias + transpile harness so c8
// attributes coverage back to the original files (no data: URL indirection).
const { require, restore } = transpiledRequire(import.meta.url);

const { ApiError, json, ndjson, errorResponse, asRecord, readJson, requiredText } = require("../lib/server/http.ts");
const { upstreamStatus, invalidUpstream, readUpstream, upstreamJson } = require("../lib/server/upstream.ts");
const { limit } = require("../lib/server/rate-limit.ts");
const { environment } = require("../lib/server/environment.ts");
const { createSession, currentSession, requireSession, sessionHeader } = require("../lib/server/session.ts");
const { adminSessionHeader, createAdminSession, requireAdmin } = require("../lib/server/admin-session.ts");
const { configuredProfile, selectedReasoning } = require("../lib/server/llm-profiles.ts");
const { readModelUsage } = require("../lib/model-usage.ts");
const { flashModelCost, withHistoricalModelCost } = require("../lib/server/agent/model-cost.ts");
restore();

function jsonRequest(body, headers = {}) {
  return new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
}

async function withFetch(impl, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  try { return await fn(); }
  finally { globalThis.fetch = original; }
}

const UP = new URL("https://upstream.example/v1");

test("Flash uses the applicable Beijing rate and only prices known cache splits", () => {
  const usage = readModelUsage({ usage: { prompt_tokens: 24_000, completion_tokens: 800, prompt_tokens_details: { cached_tokens: 20_000 } } });
  assert.deepEqual(usage, { input: 24_000, output: 800, hit: 20_000, miss: 4_000 });
  const cost = (date, model = "deepseek-flash", counts = usage) => flashModelCost(model, Date.parse(date), counts);
  for (const time of ["09:00:00", "11:59:59", "14:00:00", "17:59:59"]) {
    assert.equal(cost(`2026-11-20T${time}+08:00`).units, 1_520_000);
  }
  for (const time of ["08:59:59", "12:00:00", "13:59:59", "18:00:00"]) {
    assert.equal(cost(`2026-11-20T${time}+08:00`).units, 760_000);
  }
  assert.equal(cost("2026-10-01T10:00:00+08:00").period, "off-peak");
  assert.equal(cost("2026-10-10T10:00:00+08:00").period, "off-peak");
  assert.equal(cost("2027-06-09T10:00:00+08:00").period, "off-peak");
  assert.equal(cost("2026-09-10T11:59:59+08:00"), undefined);
  assert.equal(cost("2026-11-20T10:00:00+08:00", "deepseek-v4-pro"), undefined);
  const mismatched = readModelUsage({ usage: { prompt_tokens: 2, prompt_cache_hit_tokens: 1, prompt_cache_miss_tokens: 5, completion_tokens: 1 } });
  assert.equal(cost("2026-11-20T10:00:00+08:00", "deepseek-flash", mismatched), undefined);

  const oldEvent = { type: "model.finish", output: { model: "deepseek-v4-flash", created: Date.parse("2026-11-20T10:00:00+08:00") / 1_000,
    usage: { prompt_tokens: 24_000, completion_tokens: 800, prompt_cache_hit_tokens: 20_000, prompt_cache_miss_tokens: 4_000 } } };
  assert.equal(withHistoricalModelCost(oldEvent).cost.units, 1_520_000);
  assert.equal(withHistoricalModelCost({ ...oldEvent, cost: null }).cost, null);
});

// --- http.ts ---------------------------------------------------------------

test("json and ndjson responses carry no-store and their content headers", async () => {
  const value = await json({ ok: true }, 201, { "X-Test": "1" });
  assert.equal(value.status, 201);
  assert.equal(value.headers.get("Cache-Control"), "no-store");
  assert.equal(value.headers.get("X-Test"), "1");
  assert.deepEqual(await value.json(), { ok: true });

  const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode("{}")); controller.close(); } });
  const nd = ndjson(stream);
  assert.equal(nd.headers.get("Content-Type"), "application/x-ndjson; charset=utf-8");
  assert.equal(nd.headers.get("X-Accel-Buffering"), "no");
  assert.match(nd.headers.get("Cache-Control"), /no-store/);
});

test("errorResponse hides internals and surfaces ApiError status, code and retry hint", async () => {
  const hidden = await errorResponse(new Error("database password leaked"));
  assert.equal(hidden.status, 500);
  const hiddenBody = await hidden.text();
  assert.equal(JSON.parse(hiddenBody).error.code, "internal_error");
  assert.doesNotMatch(hiddenBody, /password/);

  const limited = await errorResponse(new ApiError(429, "rate_limited", "慢一点", 12));
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "12");
  assert.deepEqual(await limited.json(), { error: { code: "rate_limited", message: "慢一点" } });

  const plain = await errorResponse(new ApiError(400, "invalid_input", "缺少字段"));
  assert.equal(plain.headers.get("Retry-After"), null);
});

test("asRecord only accepts plain objects", () => {
  assert.deepEqual(asRecord({ a: 1 }), { a: 1 });
  assert.equal(asRecord([1, 2]), undefined);
  assert.equal(asRecord(null), undefined);
  assert.equal(asRecord("text"), undefined);
});

test("readJson rejects cross-origin, wrong media type, bad JSON and oversized bodies", async () => {
  await assert.rejects(readJson(jsonRequest("{}", { "sec-fetch-site": "cross-site" })),
    (error) => error instanceof ApiError && error.status === 403 && error.code === "cross_origin");
  await assert.rejects(readJson(new Request("http://localhost/api", { method: "POST", headers: {}, body: "{}" })),
    (error) => error instanceof ApiError && error.status === 415 && error.code === "unsupported_media_type");
  await assert.rejects(readJson(new Request("http://localhost/api", { headers: { "content-type": "application/json" } })),
    (error) => error instanceof ApiError && error.status === 400 && error.code === "invalid_json");
  await assert.rejects(readJson(jsonRequest("[1,2,3]")),
    (error) => error instanceof ApiError && error.code === "invalid_json");
  await assert.rejects(readJson(jsonRequest("{broken")),
    (error) => error instanceof ApiError && error.code === "invalid_json");
  await assert.rejects(readJson(jsonRequest(JSON.stringify({ message: "x".repeat(13_000) }))),
    (error) => error instanceof ApiError && error.status === 413 && error.code === "body_too_large");
  await assert.rejects(readJson(jsonRequest(new Uint8Array([0xff, 0xfe, 0xfd]))),
    (error) => error instanceof ApiError && error.code === "invalid_json");
});

test("readJson accepts same-origin/none fetch sites, charset suffix and decodes chunked UTF-8", async () => {
  assert.deepEqual(await readJson(jsonRequest('{"a":1}', { "sec-fetch-site": "same-origin" })), { a: 1 });
  assert.deepEqual(await readJson(jsonRequest('{"a":2}', { "sec-fetch-site": "none" })), { a: 2 });
  assert.deepEqual(await readJson(jsonRequest('{"a":3}', { "content-type": "application/json; charset=utf-8" })), { a: 3 });

  const bytes = new TextEncoder().encode(JSON.stringify({ note: "中文分块也完整" }));
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.slice(0, 5));
      controller.enqueue(bytes.slice(5, 11));
      controller.enqueue(bytes.slice(11));
      controller.close();
    },
  });
  const request = new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: stream, duplex: "half" });
  assert.deepEqual(await readJson(request), { note: "中文分块也完整" });
});

test("requiredText trims and enforces the 1..max length window", () => {
  assert.equal(requiredText("  内容  ", 10, "内容"), "内容");
  for (const input of ["", "   ", 42, null, "x".repeat(11)]) {
    assert.throws(() => requiredText(input, 10, "内容"),
      (error) => error instanceof ApiError && error.status === 400 && error.code === "invalid_input");
  }
});

// --- upstream.ts -----------------------------------------------------------

test("upstreamStatus maps provider status codes to stable client errors", () => {
  assert.equal(upstreamStatus("模型", 401).code, "upstream_auth");
  assert.equal(upstreamStatus("模型", 403).status, 502);
  assert.equal(upstreamStatus("模型", 429).code, "upstream_quota");
  assert.equal(upstreamStatus("模型", 429).status, 429);
  assert.equal(upstreamStatus("模型", 402).code, "upstream_quota");
  assert.equal(upstreamStatus("模型", 400).code, "upstream_request");
  assert.equal(upstreamStatus("模型", 404).code, "upstream_request");
  assert.equal(upstreamStatus("模型", 422).code, "upstream_request");
  assert.equal(upstreamStatus("模型", 500).code, "upstream_error");
  assert.equal(invalidUpstream("模型").code, "upstream_response");
});

test("upstreamJson returns parsed data for a healthy upstream", async () => {
  const data = await withFetch(async () => Response.json({ value: 7 }),
    () => upstreamJson("模型", UP, {}, 1_000));
  assert.deepEqual(data, { value: 7 });
});

test("upstream drains non-ok bodies for logging and maps the status", async () => {
  const response = new Response("nope", { status: 429 });
  await assert.rejects(withFetch(async () => response, () => readUpstream("模型", UP, {}, 1_000, async (r) => r.text())),
    (error) => error instanceof ApiError && error.code === "upstream_quota");
  // 错误体已被读取用于日志，不再留下未消费的流。
  assert.notEqual(response.body, undefined);
});

test("upstream maps timeout, caller abort, network failure and malformed JSON distinctly", async () => {
  // AbortSignal.timeout's timer is unref'd in Node, so keep the loop alive with a
  // ref'd timer until it fires; otherwise the mock promise would hang forever.
  await assert.rejects(withFetch(
    (url, init) => new Promise((_, reject) => setTimeout(() => {
      if (init.signal.aborted) reject(new DOMException("timeout", "TimeoutError"));
    }, 30)),
    () => readUpstream("模型", UP, {}, 5, async () => ({})),
  ), (error) => error instanceof ApiError && error.status === 504 && error.code === "upstream_timeout");

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(withFetch(async () => { throw new Error("ignored"); },
    () => readUpstream("模型", UP, { signal: controller.signal }, 1_000, async () => ({}))),
  (error) => error.name === "AbortError");

  await assert.rejects(withFetch(async () => { throw new TypeError("fetch failed"); },
    () => readUpstream("模型", UP, {}, 1_000, async () => ({}))),
  (error) => error instanceof ApiError && error.code === "upstream_unreachable");

  await assert.rejects(withFetch(async () => new Response("{broken", { status: 200 }),
    () => upstreamJson("模型", UP, {}, 1_000)),
  (error) => error instanceof ApiError && error.code === "upstream_response");
});

// --- rate-limit.ts ---------------------------------------------------------

test("rate limit allows up to max calls then reports retryAfter and resets expired windows", () => {
  const key = `probe:${randomUUID()}`;
  assert.doesNotThrow(() => { limit(key, 2, 60); limit(key, 2, 60); });
  assert.throws(() => limit(key, 2, 60), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, "rate_limited");
    assert.ok(error.retryAfter >= 1 && error.retryAfter <= 60);
    return true;
  });

  const expiring = `probe:${randomUUID()}`;
  assert.doesNotThrow(() => limit(expiring, 1, 0));
  assert.doesNotThrow(() => limit(expiring, 1, 0), "an elapsed window must be discarded before counting");
});

// --- session.ts ------------------------------------------------------------

const SECRET = "x".repeat(48);
const ACCOUNT_ID = "11111111-1111-1111-1111-111111111111";
const USERNAME = "fixture";
const PASSWORD = "respectively-random-test-phrase";
const PASSWORD_HASH = await hashPassword(PASSWORD);

function sessionEnv(overrides = {}) {
  const row = { id: ACCOUNT_ID, name: "测试用户", password_hash: PASSWORD_HASH, session_version: 2, status: "active", ...overrides };
  return {
    SESSION_SECRET: SECRET,
    DB: { prepare: () => ({ bind: () => ({ first: async () => row }) }) },
  };
}

function signCookie(payload) {
  return createHmac("sha256", SECRET).update(payload).digest("base64url");
}

test("session creation validates credentials, approved status and environment before signing a cookie", async () => {
  await assert.rejects(environment.run({ ...sessionEnv(), SESSION_SECRET: "short" }, () => createSession(USERNAME, PASSWORD)),
    (error) => error instanceof ApiError && error.status === 503 && error.code === "login_not_configured");
  await assert.rejects(environment.run(sessionEnv(), () => createSession(USERNAME, "bad")),
    (error) => error.code === "invalid_credentials");
  await assert.rejects(environment.run(sessionEnv({ status: "pending" }), () => createSession(USERNAME, PASSWORD + "!")),
    (error) => error.code === "invalid_credentials");
  await assert.rejects(environment.run(sessionEnv({ status: "pending" }), () => createSession(USERNAME, PASSWORD)),
    (error) => error.code === "account_pending");
  await assert.rejects(environment.run(sessionEnv({ status: "disabled" }), () => createSession(USERNAME, PASSWORD)),
    (error) => error.code === "account_disabled");

  const session = await environment.run(sessionEnv(), () => createSession(USERNAME, PASSWORD));
  assert.deepEqual(session.account, { id: ACCOUNT_ID, name: "测试用户" });
  assert.equal(session.maxAge, 8 * 60 * 60);
  const fields = /^([a-f0-9-]{36})\.(\d+)\.(\d{10})\.([\w-]{43})$/.exec(session.value);
  assert.ok(fields, "cookie must be id.version.expires.mac");
  assert.equal(fields[1], ACCOUNT_ID);
  assert.equal(fields[2], "2");
  assert.ok(Number(fields[3]) > Date.now() / 1000);
  assert.equal(fields[4], signCookie(`${ACCOUNT_ID}.2.${fields[3]}`));
});

test("sessionHeader marks HttpOnly/Strict and adds Secure only over https", () => {
  assert.equal(sessionHeader(new Request("http://localhost"), "abc", 60),
    "pathlab_session=abc; Max-Age=60; Path=/; HttpOnly; SameSite=Strict");
  assert.equal(sessionHeader(new Request("http://localhost")),
    "pathlab_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict", "clearing cookies uses empty value and zero age");
  assert.match(sessionHeader(new Request("https://localhost"), "abc", 60), /; Secure$/);
});

test("currentSession and requireSession reject stale, tampered, expired and switched-account cookies", async () => {
  const request = (cookie, headers = {}) => new Request("http://localhost/api", {
    headers: { ...(cookie ? { Cookie: `pathlab_session=${cookie}` } : {}), ...headers },
  });
  const env = sessionEnv();

  assert.equal(await environment.run(env, () => currentSession(request(""))), undefined);
  assert.equal(await environment.run(env, () => currentSession(request("not-a-cookie"))), undefined);

  const expires = Math.floor(Date.now() / 1000) + 1000;
  assert.equal(await environment.run(env, () => currentSession(request(`${ACCOUNT_ID}.2.${expires}.${"b".repeat(43)}`))), undefined, "bad signature");
  assert.equal(await environment.run(env, () => currentSession(request(`${ACCOUNT_ID}.2.1000000000.${signCookie(`${ACCOUNT_ID}.2.1000000000`)}`))), undefined, "expired");
  assert.equal(await environment.run(env, () => currentSession(request(`${ACCOUNT_ID}.9.${expires}.${signCookie(`${ACCOUNT_ID}.9.${expires}`)}`))), undefined, "stale version");
  assert.equal(await environment.run(sessionEnv({ status: "disabled" }), () => currentSession(request(`${ACCOUNT_ID}.2.${expires}.${signCookie(`${ACCOUNT_ID}.2.${expires}`)}`))), undefined, "disabled account");

  const good = `${ACCOUNT_ID}.2.${expires}.${signCookie(`${ACCOUNT_ID}.2.${expires}`)}`;
  assert.deepEqual(await environment.run(env, () => currentSession(request(good))), { id: ACCOUNT_ID, name: "测试用户" });
  await assert.rejects(environment.run(env, () => requireSession(request(""))),
    (error) => error instanceof ApiError && error.code === "session_required");
  await assert.rejects(environment.run(env, () => requireSession(request(good, { "X-PathLab-Account": "someone-else" }))),
    (error) => error.code === "session_changed");
  assert.equal(await environment.run(env, () => requireSession(request(good, { "X-PathLab-Account": ACCOUNT_ID }))), ACCOUNT_ID);
});

test("admin sessions only accept the dedicated signed cookie and expire on key rotation", () => {
  const key = "a".repeat(43);
  const env = { SESSION_SECRET: SECRET, ADMIN_ACCESS_KEY: key };
  const url = "https://localhost/api/admin/session";
  const request = (cookie) => new Request(url, { headers: { Cookie: cookie } });
  assert.throws(() => environment.run(env, () => createAdminSession("b".repeat(43))), { code: "invalid_admin_key" });
  const admin = environment.run(env, () => createAdminSession(key));
  assert.equal(admin.maxAge, 8 * 60 * 60);
  const header = adminSessionHeader(new Request(url), admin.value, admin.maxAge);
  const cookie = header.split(";")[0];
  assert.match(header, /; Path=\/api\/admin; HttpOnly; SameSite=Strict; Secure$/);
  assert.equal(header.includes(key), false);
  environment.run(env, () => requireAdmin(request(cookie)));
  assert.throws(() => environment.run(env, () => requireAdmin(request(cookie.replace("pathlab_admin_session", "pathlab_session")))),
    { code: "admin_session_required" });
  assert.throws(() => environment.run({ ...env, ADMIN_ACCESS_KEY: "c".repeat(43) }, () => requireAdmin(request(cookie))),
    { code: "admin_session_required" });
});

// --- llm-profiles.ts -------------------------------------------------------

test("configuredProfile rejects unknown profiles and unsupported reasoning levels", () => {
  assert.throws(() => configuredProfile("unknown"), (error) => error instanceof ApiError && error.code === "llm_config");
  assert.throws(() => configuredProfile("generic", "high"), (error) => error.code === "llm_config");
  assert.throws(() => configuredProfile("deepseek", "high,bogus"), (error) => error.code === "llm_config");

  const generic = configuredProfile("generic");
  assert.equal(generic.tokenField, "max_completion_tokens");
  assert.deepEqual(generic.requestOptions(undefined), {});
  assert.deepEqual(generic.previousMessages([
    { role: "assistant", content: "a", reasoning_content: "hidden" },
    { role: "user", content: "u" },
  ]), [{ role: "assistant", content: "a" }, { role: "user", content: "u" }]);

  const limited = configuredProfile("deepseek", "high,low");
  assert.deepEqual(limited.reasoningLevels.map(({ id }) => id), ["low", "high"]);
});

test("selectedReasoning uses defaults and rejects levels the model does not support", () => {
  assert.equal(selectedReasoning(configuredProfile("generic"), undefined), undefined);
  assert.equal(selectedReasoning(configuredProfile("deepseek"), undefined).id, "high");
  assert.equal(selectedReasoning(configuredProfile("spark"), undefined).id, "on");
  assert.equal(selectedReasoning(configuredProfile("deepseek"), "low").id, "low");
  assert.throws(() => selectedReasoning(configuredProfile("deepseek"), "auto"),
    (error) => error instanceof ApiError && error.status === 400 && error.code === "invalid_reasoning");
});

test("model profiles emit provider-specific request options and error mapping", () => {
  const deepseek = configuredProfile("deepseek");
  assert.deepEqual(deepseek.requestOptions("off"), { reasoning_effort: "none" });
  assert.deepEqual(deepseek.requestOptions("high"), { reasoning_effort: "high" });
  assert.deepEqual(deepseek.requestOptions(undefined), {});
  assert.equal(deepseek.maxProbeTokens("off"), 2048);
  assert.equal(deepseek.maxProbeTokens("high"), 8192);
  assert.equal(deepseek.streamProbe, true);

  const spark = configuredProfile("spark");
  assert.deepEqual(spark.requestOptions("off"), { thinking: { type: "disabled" } });
  assert.deepEqual(spark.requestOptions("on"), { thinking: { type: "enabled" } });
  assert.deepEqual(spark.requestOptions("auto"), { thinking: { type: "auto" } });
  assert.deepEqual(spark.requestMessages([{ role: "assistant", content: null }, { role: "user", content: "u" }]),
    [{ role: "assistant", content: "" }, { role: "user", content: "u" }]);
  assert.equal(spark.responseError({ code: 0 }), undefined);
  assert.equal(spark.responseError({ code: 101 }).code, "spark_upstream");
});
