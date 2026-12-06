import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "../lib/server/passwords.cjs";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { verifyDeletion } from "./deletion-fixture.mjs";
import { verifyRecovery, verifyResume } from "./recovery-fixture.mjs";
import { isCanvas, lastUser, quoteMark, seamText } from "./helpers/fixture-llm.mjs";
import { verifyExperiences } from "./experiences-fixture.mjs";
import { verifyInterview } from "./interview-fixture.mjs";
import { groupChatSeed, verifyGroupChat } from "./group-chat-fixture.mjs";
import { answers, createModelMock, noteDrafts, prompts, publicFactQuery } from "./helpers/smoke-mock-services.mjs";
import { createSmokeEnvironment } from "./helpers/smoke-environment.mjs";

const project = fileURLToPath(new URL("../", import.meta.url));
const startedAt = performance.now();
if (process.env.SMOKE_TIMING) {
  const log = console.log;
  console.log = (...args) => log(`[+${((performance.now() - startedAt) / 1_000).toFixed(2)}s]`, ...args);
}
const host = "127.0.0.1";
const testModel = "deepseek-flash";
const multi = process.argv.includes("--multi");
const deepseek = multi || process.argv.includes("--deepseek");
const { cli, d1, d1First, migrationKey, migrationCacheRoot, restoreDatabase, cacheDatabase, startApp, stopApp, mockBindings, accountFixture } = createSmokeEnvironment({
  project, host, testModel, multi, deepseek,
});

async function signIn(origin, account) {
  const login = await post(origin, "/api/session", { username: account.username, password: account.password });
  assert.equal(login.status, 200, await login.clone().text());
  assert.equal((await login.json()).account.id, account.id);
  const cookie = login.headers.getSetCookie().find((line) => line.startsWith("pathlab_session="))?.split(";", 1)[0];
  assert.ok(cookie);
  return cookie;
}

async function signInAdmin(origin, key) {
  const login = await post(origin, "/api/admin/session", { key });
  assert.equal(login.status, 200, await login.clone().text());
  const header = login.headers.getSetCookie().find((line) => line.startsWith("pathlab_admin_session="));
  assert.match(header, /; Path=\/api\/admin; HttpOnly; SameSite=Strict$/);
  return header.split(";", 1)[0];
}

async function checkApproval(origin, adminCookie, memberCookie) {
  const credentials = { username: "new-member", password: randomBytes(6).toString("base64url") };
  const apply = (name, credentials) => post(origin, "/api/applications", { ...credentials, name, role: "admin", status: "active" });
  assert.equal((await request(origin, "/api/admin/accounts")).status, 401);
  assert.equal((await request(origin, "/api/admin/accounts", memberCookie)).status, 401);
  assert.equal((await request(origin, "/api/admin/usage", memberCookie)).status, 401);
  assert.equal((await request(origin, "/api/conversations", adminCookie)).status, 401);
  const logout = await request(origin, "/api/admin/session", `${memberCookie}; ${adminCookie}`, "DELETE", {});
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get("Set-Cookie"), /^pathlab_admin_session=; Max-Age=0; Path=\/api\/admin;/);
  for (const password of ["short-7", "12345678"]) {
    const rejected = await apply("测试密码要求", { ...credentials, password });
    assert.equal(rejected.status, 400);
    assert.equal((await rejected.json()).error.code, "invalid_password");
  }
  assert.equal((await apply("待审核成员", credentials)).status, 201);
  assert.equal((await apply("重名申请", { ...credentials, username: credentials.username.toUpperCase() })).status, 409);
  const pending = await post(origin, "/api/session", credentials);
  assert.equal(pending.status, 403);
  assert.equal((await pending.json()).error.code, "account_pending");
  assert.equal(pending.headers.get("Set-Cookie"), null);
  assert.equal((await post(origin, "/api/probe", { mode: "experiences", message: "无法发起" })).status, 401);

  const list = async () => (await (await request(origin, "/api/admin/accounts", adminCookie)).json()).accounts;
  const member = (await list()).find(({ username }) => username === credentials.username);
  assert.equal(member.status, "pending");
  assert.equal(Object.hasOwn(member, "role"), false);
  assert.equal(Object.hasOwn(member, "password_hash"), false);
  const decide = (id, action, cookie = adminCookie) => post(origin, "/api/admin/accounts", { id, action }, cookie);
  assert.equal((await decide(member.id, "approve", memberCookie)).status, 401);
  assert.equal((await decide(member.id, "approve")).status, 200);
  assert.equal((await decide(member.id, "approve")).status, 409);
  const approved = await signIn(origin, { ...credentials, id: member.id });
  assert.equal((await list()).find(({ id }) => id === member.id).changedBy, "后台密钥");
  assert.equal((await request(origin, "/api/conversations", approved)).status, 200);
  assert.equal((await decide(member.id, "delete")).status, 409);
  assert.equal((await decide(member.id, "disable")).status, 200);
  assert.equal((await request(origin, "/api/conversations", approved)).status, 401);
  assert.equal((await post(origin, "/api/probe", { message: "停用后无法发起" }, approved)).status, 401);
  const disabled = await post(origin, "/api/session", credentials);
  assert.equal((await disabled.json()).error.code, "account_disabled");
  assert.equal((await decide(member.id, "delete")).status, 200);
  assert.equal((await decide(member.id, "delete")).status, 409);
  assert.equal((await list()).some(({ id }) => id === member.id), false);

  const rejected = { ...credentials, username: "rejected-member" };
  assert.equal((await apply("未通过成员", rejected)).status, 201);
  const application = (await list()).find(({ username }) => username === rejected.username);
  assert.equal((await decide(application.id, "reject")).status, 200);
  assert.equal((await (await post(origin, "/api/session", rejected)).json()).error.code, "account_rejected");
  console.log("PASS  网页申请、账号唯一性、管理员权限、通过与拒绝、停用撤销会话、删除停用账号");
}

async function checkLoginCooldown({ origin, account, expireCooldown }) {
  const login = (username, password) => post(origin, "/api/session", { username, password });
  const wrongPassword = "not-the-fixture-password";
  const expectInvalid = async () => {
    const response = await login(account.username, wrongPassword);
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, "invalid_credentials");
  };

  for (let attempt = 0; attempt < 4; attempt++) await expectInvalid();
  for (const seconds of [60, 120, 240, 480, 900, 900]) {
    const response = await login(account.username.toUpperCase(), wrongPassword);
    assert.equal(response.status, 429, await response.clone().text());
    assert.equal(response.headers.get("Retry-After"), String(seconds));
    assert.equal((await response.json()).error.code, "login_cooldown");

    const blocked = await login(account.username, account.password);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get("Set-Cookie"), null);
    assert.ok(Number(blocked.headers.get("Retry-After")) > 0 && Number(blocked.headers.get("Retry-After")) <= seconds);
    await expireCooldown();
  }
  await signIn(origin, account);
  await expectInvalid();
  console.log("PASS  成员登录连续失败、递增冷却及封顶、成功后重置");
}

async function checkAccountRecovery({ origin, account, other, cookie, dir, state }) {
  const operationId = randomUUID();
  const body = { message: "我想先知道下一步。", operationId };
  const stream = await post(origin, "/api/probe", body, cookie);
  assert.equal(stream.status, 200);
  // Recover without consuming the terminal notification from the response stream.
  const detail = "/api/conversations?id=" + operationId;
  let saved;
  for (let retry = 0; retry < 30; retry++) {
    const response = await request(origin, detail, cookie);
    if (response.ok) {
      const { conversation } = await response.json();
      if (conversation.status === "ready") { saved = conversation; break; }
    }
    await delay(100);
  }
  assert.ok(saved);
  await stream.body.cancel();
  assert.equal((await post(origin, "/api/probe", body, cookie)).status, 409);
  assert.equal(saved.turns.at(-1).events.at(-1).type, "run.end");
  const secondLogin = await signIn(origin, account);
  assert.deepEqual((await (await request(origin, detail, secondLogin)).json()).conversation, saved);
  const otherCookie = await signIn(origin, other);
  assert.equal((await request(origin, detail, otherCookie)).status, 404);
  assert.ok(!((await (await request(origin, "/api/conversations", otherCookie)).json()).conversations)
    .some(({ id }) => id === operationId), "Other accounts must not see this conversation");

  const replacement = randomBytes(32).toString("base64url");
  const hash = await hashPassword(replacement);
  await d1(dir, state,
    `UPDATE accounts SET password_hash = '${hash}', session_version = session_version + 1 WHERE id = '${account.id}'`);
  // 会话版本每次请求都从 D1 读取，无需重启进程即可让旧 Cookie 失效。
  assert.equal((await request(origin, "/api/session", cookie)).status, 401);
  assert.equal((await post(origin, "/api/session", { username: account.username, password: account.password })).status, 401);
  const rotated = await signIn(origin, { ...account, password: replacement });
  assert.deepEqual((await (await request(origin, detail, rotated)).json()).conversation, saved);
  const beforeDelete = (await (await request(origin, "/api/conversations", rotated)).json()).version;
  assert.equal((await request(origin, "/api/conversations", rotated, "DELETE", { id: operationId })).status, 200);
  const manifest = await (await request(origin, "/api/conversations", rotated)).json();
  assert.ok(manifest.version > beforeDelete);
  assert.ok(manifest.conversations.every(({ id }) => id !== operationId));
  assert.equal((await post(origin, "/api/probe", body, rotated)).status, 409, "删除后重试相同操作不能重新创建对话");
  console.log("PASS  未消费流的结果恢复、账号隔离、密码重置后的历史与删除版本、去重");
  return replacement;
}

async function checkDailyQuota({ origin, owner, cookie, dir, state, calls, adminCookie, conversationId }) {
  const readQuota = async (session) => {
    const response = await request(origin, "/api/quota", session);
    assert.equal(response.status, 200, response.ok ? "" : await response.text());
    return response.json();
  };
  const expectLimit = async (response) => {
    assert.equal(response.status, 429);
    assert.ok(Number(response.headers.get("Retry-After")) > 0);
    assert.equal((await response.json()).error.code, "daily_quota_exhausted");
  };
  const previousDay = "UPDATE daily_model_budget_calls SET day_start = day_start - 86400000";
  await d1(dir, state, previousDay);
  assert.equal((await request(origin, "/api/quota")).status, 401);
  const fresh = await readQuota(cookie);
  assert.deepEqual(Object.keys(fresh).sort(), ["remainingPercent", "resetAt", "status"]);
  assert.equal(fresh.remainingPercent, 100);
  assert.equal(fresh.status, "available");
  assert.equal(new Date(fresh.resetAt + 28_800_000).toISOString().slice(11), "00:00:00.000Z");

  const credentials = { username: "quota-member", password: randomBytes(12).toString("base64url"), name: "额度测试" };
  assert.equal((await post(origin, "/api/applications", credentials)).status, 201);
  const { accounts } = await (await request(origin, "/api/admin/accounts", adminCookie)).json();
  const { id } = accounts.find(({ username }) => username === credentials.username);
  const decide = (action) => post(origin, "/api/admin/accounts", { id, action }, adminCookie);
  assert.equal((await decide("approve")).status, 200);
  const newCookie = await signIn(origin, { ...credentials, id });
  const day = fresh.resetAt - 86_400_000;
  await d1(dir, state, `INSERT INTO daily_model_budget_calls (id, owner, day_start, units)
    VALUES ('quota-fixture', '${owner}', ${day}, 299000000), ('before-budget', '', ${day}, 300000000)`);
  assert.deepEqual(await readQuota(cookie), { ...fresh, remainingPercent: 1 });
  assert.deepEqual(await readQuota(newCookie), fresh);

  // Keep the winning upstream request open so the losing request sees the pending hold.
  const before = calls.length;
  const replies = [1, 2].map(() => post(origin, "/api/llm", { prompt: prompts.quotaBill }, cookie));
  const busyQuota = { ...fresh, remainingPercent: 0, status: "busy" };
  let otherAfterCall;
  try {
    const blocked = await Promise.race(replies);
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("Retry-After")) > 0);
    assert.match((await blocked.json()).error.code, /^daily_quota_(busy|exhausted)$/);
    assert.equal(calls.length, before + 1, "concurrent requests from the same account can claim the remainder only once");
    assert.deepEqual(await readQuota(cookie), busyQuota);
    assert.deepEqual(await readQuota(newCookie), fresh);
    assert.equal((await post(origin, "/api/llm", { prompt: prompts.followUp }, newCookie)).status, 200);
    otherAfterCall = await readQuota(newCookie);
    assert.equal(otherAfterCall.status, "available");
    assert.ok(otherAfterCall.remainingPercent < 100);
    assert.deepEqual(await readQuota(cookie), busyQuota);
  } finally {
    for (const { releaseQuota } of calls.slice(before)) releaseQuota?.();
  }
  assert.deepEqual((await Promise.all(replies)).map(({ status }) => status).sort(), [200, 429]);
  assert.equal((await d1First(state,
    `SELECT SUM(units) AS total FROM daily_model_budget_calls WHERE owner = '${owner}' AND day_start = ${day}`)).total,
    301_000_000, "use the existing pricing calculation once the provider returns usage");
  const exhausted = { ...busyQuota, status: "exhausted" };
  assert.deepEqual(await readQuota(cookie), exhausted);
  assert.deepEqual(await readQuota(newCookie), otherAfterCall);
  await expectLimit(await post(origin, "/api/llm", { prompt: prompts.quotaBill, stream: true }, cookie));
  await expectLimit(await post(origin, "/api/probe", { message: prompts.success }, cookie));
  await expectLimit(await post(origin, "/api/probe", { message: prompts.followUp, conversationId }, cookie));
  assert.equal((await request(origin, `/api/conversations?id=${conversationId}`, cookie)).status, 200);

  const previousDayForNewAccount = `${previousDay} WHERE owner = '${id}'`;
  await d1(dir, state, `${previousDayForNewAccount};
    INSERT INTO daily_model_budget_calls (id, owner, day_start, units) VALUES ('quota-probe', '${id}', ${day}, 299000000)`);
  const beforeProbe = calls.length;
  const interrupted = await readProbeStream(origin, newCookie, { message: prompts.success });
  assert.equal(interrupted.at(-1).error.code, "daily_quota_exhausted");
  assert.equal(calls.length, beforeProbe + 1, "the next model step is blocked within an accepted probe turn");
  const { conversationId: interruptedId, runId } = interrupted[0];
  await expectLimit(await post(origin, "/api/probe", { conversationId: interruptedId, resume: { runId } }, newCookie));
  await d1(dir, state, previousDayForNewAccount);
  assert.deepEqual(await readQuota(newCookie), fresh);
  const resumed = await readProbeStream(origin, newCookie, { conversationId: interruptedId, resume: { runId } });
  assert.equal(resumed.at(-1).type, "run.end");

  assert.equal((await decide("disable")).status, 200);
  assert.equal((await decide("delete")).status, 200);
  assert.equal((await d1First(state, `SELECT COUNT(*) AS count FROM daily_model_budget_calls WHERE owner = '${id}'`)).count, 0);
  assert.deepEqual(await readQuota(cookie), exhausted);
  console.log("PASS  账号每日额度隔离、同账号并发原子预留、按价结算、两种模型入口拦截、跨日恢复、删除账号清理额度");
}

async function checkPublicQuota({ origin, dir, state, secret, privateCookie, calls, searches }) {
  const ids = [randomUUID(), randomUUID()];
  const publicCookies = ids.map((id) => {
    const payload = `${id}.1.${Math.floor(Date.now() / 1_000) + 1_800}`;
    return `pathlab_session=${payload}.${createHmac("sha256", secret).update(payload).digest("base64url")}`;
  });
  const readQuota = async (cookie) => {
    const response = await request(origin, "/api/quota", cookie);
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const expectExhausted = async (response, kind) => {
    assert.equal(response.status, 429, await response.clone().text());
    assert.ok(Number(response.headers.get("Retry-After")) > 0);
    assert.equal((await response.json()).error.code, `daily_quota_${kind}_exhausted`);
  };
  const day = (await readQuota(privateCookie)).resetAt - 86_400_000;
  await d1(dir, state, `INSERT INTO accounts (id, name, status, zhihu_subject)
    VALUES ('${ids[0]}', '公示访客一', 'active', 'fixture-public-one'),
      ('${ids[1]}', '公示访客二', 'active', 'fixture-public-two');
    INSERT INTO daily_model_budget_calls (id, day_start, units, public_pool) VALUES ('public-quota-fixture', ${day}, 1999000000, 1);
    INSERT INTO public_search_days (day_start, requests) VALUES (${day}, 2999)`);
  for (const cookie of publicCookies) {
    const response = await request(origin, "/api/session", cookie);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).modelCatalog.models.length, 1);
    assert.deepEqual((await readQuota(cookie)).shared, { remainingPercent: 1, status: "available", searchExhausted: false });
  }
  if (multi) {
    const response = await post(origin, "/api/llm", { prompt: prompts.followUp, modelId: "backup" }, publicCookies[0]);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "invalid_model");
  }

  const beforeCalls = calls.length;
  const replies = publicCookies.map((cookie) => post(origin, "/api/llm", { prompt: prompts.quotaBill }, cookie));
  try {
    const blocked = await Promise.race(replies);
    assert.equal(blocked.status, 429);
    assert.equal((await blocked.json()).error.code, "daily_quota_shared_busy");
    assert.equal((await readQuota(publicCookies[0])).shared.status, "busy");
    assert.equal((await readQuota(privateCookie)).shared, undefined);
    assert.equal((await post(origin, "/api/llm", { prompt: prompts.followUp }, privateCookie)).status, 200);
  } finally {
    for (const { releaseQuota } of calls.slice(beforeCalls)) releaseQuota?.();
  }
  assert.deepEqual((await Promise.all(replies)).map(({ status }) => status).sort(), [200, 429]);
  assert.equal((await d1First(state, `SELECT units FROM public_model_days WHERE day_start = ${day}`)).units, 2001000000);
  await expectExhausted(await post(origin, "/api/probe", { message: prompts.success }, publicCookies[0]), "shared");

  const beforeSearches = searches.length;
  const results = await Promise.all(publicCookies.map((cookie, index) =>
    post(origin, "/api/search", { scope: "zhihu", query: `公示搜索 ${index}` }, cookie)));
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 429]);
  await expectExhausted(results.find(({ status }) => status === 429), "search");
  assert.equal(searches.length, beforeSearches + 1);
  assert.equal((await readQuota(publicCookies[1])).shared.searchExhausted, true);
  const cachedQuery = `公示搜索 ${results.findIndex(({ status }) => status === 200)}`;
  assert.equal((await post(origin, "/api/search", { scope: "zhihu", query: cachedQuery }, publicCookies[1])).status, 200);
  assert.equal(searches.length, beforeSearches + 1);
  assert.equal((await post(origin, "/api/search", { scope: "zhihu", query: "密码账号搜索" }, privateCookie)).status, 200);
  console.log("PASS  公示模型与搜索共享额度、跨账号原子拦截、密码账号独立、搜索缓存复用");
}

function request(origin, path, cookie, method = "GET", body) {
  return fetch(new URL(path, origin), {
    method,
    headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...(cookie && { Cookie: cookie }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(55_000),
  });
}

function post(origin, path, body, cookie) {
  return request(origin, path, cookie, "POST", body);
}

async function readEvents(response, onEvent = () => {}) {
  assert.equal(response.status, 200, response.ok ? "" : await response.text());
  assert.match(response.headers.get("content-type"), /^application\/x-ndjson(?:;|$)/i);
  const events = [];
  let buffer = "";
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line);
      events.push(event);
      await onEvent(event);
    }
  }
  assert.equal(buffer.trim(), "", "NDJSON must terminate with a newline");
  return events;
}

async function readProbeStream(origin, cookie, input, onEvent, onHandoff) {
  return followProbe(origin, cookie, await post(origin, "/api/probe", input, cookie), onEvent, input.streamDetails, onHandoff);
}

async function followProbe(origin, cookie, response, onEvent, streamDetails, onHandoff) {
  const events = [];
  for (;;) {
    const slice = await readEvents(response, onEvent);
    events.push(...slice);
    const handoff = slice.at(-1);
    if (handoff?.type !== "run.handoff") return events;
    assert.equal(handoff.runId, slice[0].runId);
    assert.ok(events.filter(({ type }) => type === "run.handoff").length <= 40);
    await onHandoff?.(slice);
    response = await post(origin, "/api/probe", {
      conversationId: slice[0].conversationId, resume: { runId: handoff.runId }, operationId: randomUUID(), streamDetails,
    }, cookie);
  }
}

async function readProbe(origin, cookie, input, onEvent) {
  const events = await readProbeStream(origin, cookie, input, onEvent);
  assert.equal(events[0]?.type, "run.start");
  assert.ok(events[0].conversationId);
  assert.equal(events.at(-1)?.type, "run.end", JSON.stringify(events.at(-1)));
  assert.equal(events.filter(({ type }) => type === "assistant.delta").map(({ text }) => text).join(""), answers[input.message]);
  return events;
}

function assertPrefix(before, after, label) {
  assert.ok(after.length >= before.length, label + ": the next request must extend the previous one");
  before.forEach((message, index) => assert.deepEqual(after[index], message,
    label + ": message " + index + " must stay byte-identical for prompt caching"));
}

function checkTrace(events, calls) {
  const requests = events.filter(({ type }) => type === "model.start");
  assert.equal(requests.length, calls.length);
  for (let index = 1; index < calls.length; index++) {
    assertPrefix(calls[index - 1].input.messages, calls[index].input.messages, "call " + index);
  }
  requests.forEach(({ id, input, contextBytes }, index) => {
    const actual = calls[index];
    assert.deepEqual(input, actual.input, "Inspector model input must equal mock model's actual request");
    const jsonBytes = (value) => Buffer.byteLength(JSON.stringify(value));
    assert.ok(contextBytes.workbench >= 0);
    assert.equal(Object.values(contextBytes).reduce((sum, bytes) => sum + bytes, 0),
      input.messages.reduce((sum, message) => sum + jsonBytes(message), jsonBytes(input.tools)));
    const system = input.messages[0];
    assert.equal(system.role, "system");
    assert.ok(system.content.startsWith("你是 PathLab 的探索搭档"));
    assert.match(system.content, /\n当前北京时间日期：\d{4}-\d{2}-\d{2}$/);
    const toolNames = input.tools?.map((tool) => tool.function.name).sort();
    assert.deepEqual(toolNames, ["edit_canvas", "read_canvas", "search_web", "search_zhihu"]);
    const finish = events.find(({ type, id: otherId }) => type === "model.finish" && id === otherId);
    assert.deepEqual(finish?.output, actual.output, "Inspector must retain the full model response, including assembled deltas");
    assert.ok(finish.durationMs >= 0);
  });
  for (const tool of events.filter(({ type }) => type === "tool.start")) {
    const modelIndex = requests.findIndex(({ id }) => id === tool.modelId);
    assert.notEqual(modelIndex, -1, "Tool event must identify its originating model request");
    const requested = calls[modelIndex].output.choices[0].message.tool_calls.find(({ id }) => id === tool.callId);
    assert.equal(requested?.function.name, tool.name);
    assert.deepEqual(JSON.parse(requested.function.arguments), tool.input);
    const finished = events.find(({ type, id }) => type === "tool.finish" && id === tool.id);
    assert.ok(finished && finished.durationMs >= 0);
    const received = calls[modelIndex + 1].input.messages.findLast(
      ({ role, tool_call_id }) => role === "tool" && tool_call_id === tool.callId,
    );
    const expected = finished.error ? { error: finished.error } : finished.output;
    assert.deepEqual(JSON.parse(received.content), expected, "Tool output in trace must match the next model input");
  }
}

async function checkStop(origin, cookie, otherCookie, calls) {
  for (const [message, eventType] of [[prompts.stopModel, deepseek ? "assistant.delta" : "model.start"],
    [prompts.stopSearch, "tool.start"]]) {
    let target;
    let sent = false;
    const events = await readProbeStream(origin, cookie, { message }, async (event) => {
      if (event.type === "run.start") target = { conversationId: event.conversationId, runId: event.runId };
      if (event.type !== eventType || (eventType === "tool.start" && event.name !== "search_zhihu")) return;
      assert.ok(target.runId);
      const detail = `/api/conversations?id=${target.conversationId}`;
      const { conversation } = await (await request(origin, detail, cookie)).json();
      assert.equal(conversation.activeRunId, target.runId);
      assert.equal((await request(origin, "/api/probe", otherCookie, "DELETE", target)).status, 404);
      assert.equal((await request(origin, "/api/probe", cookie, "DELETE", { ...target, runId: "stale" })).status, 200);
      const current = (await (await request(origin, detail, cookie)).json()).conversation;
      assert.equal(current.status, "running", "An unrelated run ID cannot stop the active request");
      assert.equal((await request(origin, "/api/probe", cookie, "DELETE", target)).status, 200);
      sent = true;
    });
    assert.ok(sent);
    assert.equal(events.at(-1).type, "run.stopped");
    assert.ok(!events.some(({ type }) => type === "run.error" || type === "run.end"));
    const getDetail = () => request(origin, `/api/conversations?id=${target.conversationId}`, cookie);
    const { conversation } = await (await getDetail()).json();
    assert.equal(conversation.status, "ready");
    assert.equal(conversation.activeRunId, undefined);
    assert.equal(conversation.turns.at(-1).events.at(-1).type, "run.stopped");
    assert.equal(conversation.resumableRunId, target.runId);
    const { conversations } = await (await request(origin, "/api/conversations", cookie)).json();
    const location = conversations.find(({ id }) => id === target.conversationId);
    assert.equal(location.status, "ready");
    assert.equal(location.atlas?.question, message, "stopping before any card write preserves the map location");
    const started = events.find(({ type }) => type === "model.start");
    assert.ok(started.contextBytes.user > 0);
    assert.deepEqual(conversation.turns.at(-1).events.find(({ type }) => type === "model.start"), started);
    if (eventType === "tool.start") {
      assert.equal(conversation.experiences.notes.length, noteDrafts.length, "Writes committed before the stop stay saved");
    }
    calls.length = 0;
    await readProbe(origin, cookie, { message: prompts.followUp, conversationId: target.conversationId });
    const nextMessages = calls[0].input.messages;
    assert.equal(seamText(nextMessages[1].content), message, "The next turn must retain the stopped user input");
    assert.ok(nextMessages.some(({ content }) => content?.includes("上轮运行未完成")));
    assert.equal(seamText(lastUser(nextMessages).content), prompts.followUp);
    calls.length = 0;
  }
  console.log("PASS  停止模型与搜索、保留已提交的画布写入，并立即允许发送新一轮");

  const slice = await readEvents(await post(origin, "/api/probe", { message: prompts.stopSearch }, cookie));
  const { conversationId, runId } = slice[0];
  assert.deepEqual(slice.at(-1), { type: "run.handoff", runId, elapsedMs: slice.at(-1).elapsedMs });
  assert.ok(slice.some(({ type }) => type === "model.finish"));
  assert.ok(!slice.some(({ type }) => type === "tool.start"), "checkpoint B must defer the edit");
  const path = `/api/conversations?id=${conversationId}`;
  const beforeStop = (await (await request(origin, path, cookie)).json()).conversation;
  assert.equal(beforeStop.resumableRunId, runId);
  assert.equal(beforeStop.experiences.notes?.length ?? 0, 0);
  assert.equal((await request(origin, "/api/probe", cookie, "DELETE", { conversationId, runId })).status, 200);
  const afterStop = (await (await request(origin, path, cookie)).json()).conversation;
  assert.equal(afterStop.resumableRunId, runId);
  assert.deepEqual(afterStop.turns[0].events.at(-1), { type: "run.stopped", elapsedMs: slice.at(-1).elapsedMs });
  const { runs } = await (await request(origin, path + "&replay=1", cookie)).json();
  assert.equal(runs[0].frames.at(-1).event.type, "run.stopped");
  assert.equal(calls.splice(0).length, 1);
  console.log("PASS  画布写入前释放租约，片间停止保存到历史和回放");
}

async function checkAtlasGrowth(origin, cookie) {
  const history = async () => (await (await request(origin, "/api/conversations", cookie)).json()).conversations;
  const [{ conversationId: chatId }] = await readProbe(origin, cookie, { mode: "experiences", message: prompts.followUp });
  const [chat] = await history();
  assert.equal(chat.id, chatId);
  assert.deepEqual(chat.atlas, { slot: 0, question: prompts.followUp }, "text-only conversations appear on the map");
  const explore = (conversationId) => readProbe(origin, cookie, { mode: "experiences", message: prompts.atlasCards, conversationId });
  const streams = await Promise.all([explore(chatId), explore()]);
  assert.notEqual(streams[0][0].conversationId, streams[1][0].conversationId);
  const [first, second] = (await history()).sort((a, b) => a.atlas.slot - b.atlas.slot);
  assert.deepEqual([first.atlas, second.atlas], [
    { slot: 0, question: prompts.followUp }, { slot: 1, question: prompts.atlasCards },
  ]);
  assert.equal((await request(origin, "/api/conversations", cookie, "DELETE", { id: first.id })).status, 200);
  const [{ conversationId }] = await explore();
  const remaining = await history();
  assert.deepEqual(remaining.map(({ id }) => id).sort(), [second.id, conversationId].sort());
  assert.equal(remaining.find(({ id }) => id === second.id).atlas.slot, 1);
  assert.equal(remaining.find(({ id }) => id === conversationId).atlas.slot, 2);
  console.log("PASS  首条消息同步进入记录和地图，后续写卡、并行提交及删除后槽位稳定");
}

async function checkMessageBranches(origin, cookie, calls) {
  const opening = await readProbe(origin, cookie, { message: prompts.followUp });
  const id = opening[0].conversationId;
  const excerpt = opening.find((event) => event.type === "assistant.delta");
  const quotes = [{ source: `reply:${excerpt.id}`, text: answers[prompts.followUp], comment: "请展开这段。" }];
  const modelQuotes = ({ content }) => JSON.parse(content.split(quoteMark + "\n")[1].split("\n")[0]);
  const detailPath = `/api/conversations?id=${id}`;
  const detail = async () => (await (await request(origin, detailPath, cookie)).json()).conversation;
  const tape = async (branchId) => {
    const response = await request(origin, detailPath + "&replay=1&branchId=" + branchId, cookie);
    assert.equal(response.status, 200);
    return (await response.json()).runs.map(({ runId, turnIndex }) => [runId, turnIndex]);
  };
  const choose = async (branchId, revision) => {
    const response = await post(origin, "/api/conversations", { id, revision, branchId }, cookie);
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).conversation;
  };
  const quoted = await readProbe(origin, cookie, { conversationId: id, message: prompts.atlasCards, quotes });
  assert.deepEqual(quoted[0].quotes, quotes);
  const quotedInput = lastUser(calls.at(-1).input.messages);
  assert.deepEqual(modelQuotes(quotedInput), quotes);
  await readProbe(origin, cookie, { conversationId: id, message: prompts.followUp });
  assert.deepEqual(calls.at(-1).input.messages.find(({ content }) => content === quotedInput.content), quotedInput);
  const original = await detail();
  const originalTape = await tape(original.branchId);
  assert.ok(original.experiences.notes.length > 0);
  assert.equal(original.turns.length, 3);
  assert.ok(originalTape.some(([, index]) => index === 2));

  const edit = { conversationId: id, branchId: original.branchId, edit: { turnIndex: 1, revision: original.revision } };
  const unchanged = await post(origin, "/api/probe", { ...edit, message: prompts.atlasCards }, cookie);
  assert.equal(unchanged.status, 400);
  calls.length = 0;
  const [started] = await readProbe(origin, cookie, { ...edit, message: prompts.followUp });
  const edited = await detail();
  assert.equal(started.fork.branchId, edited.branchId);
  assert.deepEqual(started.quotes, quotes);
  assert.deepEqual(edited.turns.map(({ message }) => message), [prompts.followUp, prompts.followUp]);
  assert.deepEqual(edited.turnVersions[1], { index: 1, ids: [original.branchId, edited.branchId] });
  assert.equal(edited.experiences.notes?.length ?? 0, 0);
  assert.deepEqual(calls[0].input.messages.filter(({ role }) => role === "user").map(({ content }) => seamText(content)),
    [prompts.followUp, prompts.followUp]);
  assert.deepEqual(modelQuotes(lastUser(calls[0].input.messages)), quotes);
  assert.deepEqual(await tape(edited.branchId), [originalTape[0], [started.runId, 1]]);
  assert.equal((await request(origin, detailPath + "&replay=1&branchId=" + original.branchId, cookie)).status, 409);
  assert.equal((await post(origin, "/api/probe", { conversationId: id, branchId: original.branchId, message: prompts.followUp }, cookie)).status, 409);

  const restored = await choose(original.branchId, edited.revision);
  assert.deepEqual(restored.experiences, original.experiences);
  assert.deepEqual(restored.turns, original.turns);
  assert.deepEqual(await tape(original.branchId), originalTape);
  const thirdEdit = { ...edit, edit: { ...edit.edit, revision: restored.revision }, message: prompts.publicFact };
  await readProbe(origin, cookie, thirdEdit);
  const third = await detail();
  assert.deepEqual(third.turnVersions[1], { index: 2, ids: [original.branchId, edited.branchId, third.branchId] });
  const reverted = await post(origin, "/api/conversations", { id, revision: third.revision, targetTurnIndex: 1 }, cookie);
  assert.equal(reverted.status, 200, await reverted.clone().text());
  const { conversation, input } = await reverted.json();
  assert.deepEqual(input, { message: prompts.publicFact, quotes });
  assert.deepEqual(conversation.turns.map(({ message }) => message), [prompts.followUp]);
  assert.deepEqual(new Set(conversation.otherBranches.map(({ id }) => id)), new Set([original.branchId, edited.branchId]));
  const reopened = await choose(edited.branchId, conversation.revision);
  assert.equal((await detail()).branchId, reopened.branchId);
  assert.deepEqual(reopened.turns, edited.turns);
  assert.deepEqual(await tape(edited.branchId), [originalTape[0], [started.runId, 1]]);
  const invalidQuote = await post(origin, "/api/probe", { conversationId: id, quotes: [{ source: "draft", start: 0, text: "草稿" }] }, cookie);
  assert.equal(invalidQuote.status, 400);
  const onlyQuote = [{ source: quotes[0].source, text: quotes[0].text }];
  const only = await readProbeStream(origin, cookie, { conversationId: id, quotes: onlyQuote });
  assert.equal(only.at(-1).type, "run.end");
  assert.equal(only[0].message, "");
  assert.deepEqual(only[0].quotes, onlyQuote);
  assert.deepEqual(modelQuotes(lastUser(calls.at(-1).input.messages)), onlyQuote);
  const persisted = await detail();
  assert.equal(persisted.turns.at(-1).message, "");
  assert.deepEqual(persisted.turns.at(-1).events[0].quotes, onlyQuote);
  const replay = await request(origin, detailPath + "&replay=1&branchId=" + reopened.branchId, cookie);
  assert.equal(replay.status, 200, await replay.clone().text());
  const { runs } = await replay.json();
  const frames = runs.find(({ runId }) => runId === only[0].runId)?.frames;
  assert.ok(frames, "the quote-only submission has a recording for its starting slice");
  assert.deepEqual(frames[0].body.quotes, onlyQuote);
  assert.deepEqual(frames.find(({ event }) => event?.type === "run.start").event.quotes, onlyQuote);
  assert.equal((await request(origin, "/api/conversations", cookie, "DELETE", { id })).status, 200);
  calls.length = 0;
  console.log("PASS  编辑保留多个版本、对话和画布同步切换、分支回放、撤回后保留其他分支");
  console.log("PASS  探索引用可独立发送并进入模型上下文，后续轮次保留原消息，编辑、撤回和回放保留引用");
}

async function checkStreaming(origin, cookie, calls) {
  const prompt = prompts.liveChunks;
  for (const modelId of ["deepseek", "backup"]) {
    const releaseOnFirstDelta = ({ type, text }) => {
      if (type === "assistant.delta" && calls[0].releaseStream) {
        assert.equal(text, answers[prompt][0]);
        calls[0].releaseStream();
        delete calls[0].releaseStream;
      }
    };
    const probe = await readProbe(origin, cookie, { message: prompt, modelId }, releaseOnFirstDelta);
    assert.equal(probe.filter(({ type }) => type === "assistant.delta").length, 2);
    checkTrace(probe, calls.splice(0));

    const response = await post(origin, "/api/llm", { prompt, modelId, stream: true }, cookie);
    assert.deepEqual(await readEvents(response, releaseOnFirstDelta), [
      { type: "assistant.delta", text: answers[prompt][0] },
      { type: "assistant.delta", text: answers[prompt].slice(1) },
      { type: "llm.end", model: calls[0].input.model },
    ]);
    calls.length = 0;
  }

  const json = await post(origin, "/api/llm", { prompt: prompts.followUp, modelId: "generic" }, cookie);
  assert.equal(json.status, 200);
  assert.deepEqual(await json.json(), { model: "generic-chat", text: answers[prompts.followUp] });
  calls.length = 0;

  const broken = await readProbeStream(origin, cookie, { message: prompts.brokenStream, modelId: "backup" });
  assert.equal(broken.at(-1).type, "run.error");
  assert.equal(broken.at(-1).error.code, "upstream_response");
  assert.ok(!broken.some(({ type }) => type === "tool.start"));
  calls.length = 0;
  console.log("PASS  多模型别名均在流结束前推送正文，且中断的工具调用不会执行");
}

async function main() {
  const buildDir = join(project, ".next");
  await mkdir(buildDir, { recursive: true });
  const dir = await mkdtemp(join(buildDir, "pathlab-smoke-"));
  const state = join(dir, ".d1");
  const calls = [];
  const searches = [];
  const resumeSearches = [];
  const mock = createModelMock({ calls, searches, resumeSearches, deepseek });
  let app;
  try {
    const files = ["functions", "lib", "migrations", "tsconfig.json", "wrangler.toml"];
    if (process.argv.includes("--serve")) files.push("out");
    await Promise.all(files.map((entry) => cp(join(project, entry), join(dir, entry), { recursive: true })));
    await writeFile(join(dir, ".dev.vars"), "# Mock bindings are supplied through the Pages dev command.\n");
    if (!process.argv.includes("--serve")) {
      await mkdir(join(dir, "out"));
      await writeFile(join(dir, "out", "index.html"), "<!doctype html><title>PathLab fixture</title>");
      await cp(join(project, "public", "_routes.json"), join(dir, "out", "_routes.json"));
    }
    const accountsReady = Promise.all(Array.from({ length: 8 }, () => accountFixture()));
    mock.listen(0, host);
    await once(mock, "listening");
    const reservation = createServer().listen(0, host);
    await once(reservation, "listening");
    const port = reservation.address().port;
    await new Promise((resolve) => reservation.close(resolve));
    const bindings = mockBindings(mock.address().port);
    const origin = `http://${host}:${port}`;
    const restart = async () => {
      await stopApp(app);
      app = await startApp(dir, state, bindings, port);
    };
    const cacheDir = join(migrationCacheRoot, await migrationKey());
    const warm = await restoreDatabase(cacheDir, state);
    if (process.env.SMOKE_TIMING) console.log(`[timing] d1 cache ${warm ? "hit" : "miss"}`);
    // 迁移、启动和账号口令散列互不依赖（就绪探针在无 Cookie 时不会查询 D1），并行执行。
    await Promise.all([
      startApp(dir, state, bindings, port).then((started) => { app = started; }),
      ...warm ? [] : [cli(dir, ["d1", "migrations", "apply", "pathlab", "--local", "--persist-to", state])],
      accountsReady,
    ]);
    if (!warm) await cacheDatabase(state, cacheDir);
    const accounts = await accountsReady;
    const [account, other, extra, stop, recovery, deletion, resume, branching] = accounts;
    const seed = accounts.map(({ id, username, hash }, index) =>
      `INSERT INTO accounts (id, username, name, password_hash, status, created_at)
       VALUES ('${id}', '${username}', 'Fixture ${index + 1}', '${hash}', 'active', ${Date.now()});`).join("\n");
    await d1(dir, state, seed);
    const unauthorized = await post(origin, "/api/probe", { message: prompts.success });
    assert.equal(unauthorized.status, 401);
    const cookie = await signIn(origin, account);
    const adminCookie = await signInAdmin(origin, bindings.ADMIN_ACCESS_KEY);
    await checkApproval(origin, adminCookie, cookie);
    await checkLoginCooldown({ origin, account, expireCooldown: () => d1(dir, state,
      `UPDATE login_cooldowns SET retry_at = 0 WHERE username = '${account.username}'`),
    });
    const extraCookie = await signIn(origin, extra);
    const stopCookie = await signIn(origin, stop);
    async function seedLegacyShare(id, revision, { title, experiences }) {
      const token = randomUUID();
      const createdAt = 1;
      const sql = (value) => "'" + value.replaceAll("'", "''") + "'";
      await d1(dir, state, `INSERT INTO canvas_shares (token, conversation_id, revision, title, created_at)
        VALUES (${sql(token)}, ${sql(id)}, ${revision}, ${sql(title)}, ${createdAt});
        INSERT INTO canvas_share_parts (token, chunk, body) VALUES (${sql(token)}, 0, ${sql(JSON.stringify(experiences))});`);
      return { token, title, createdAt };
    }
    const archivedCalls = new Set(["canvas-first", "canvas-experiment", "continue-weekend", "continue-new"]);
    async function archiveFixtureBatch(slice) {
      const model = slice.findLast(({ type }) => type === "model.finish");
      if (!model?.output?.choices?.[0]?.message?.tool_calls?.some(({ id }) => archivedCalls.has(id))) return;
      // Model these fixtures as batches saved before the tool contract was versioned.
      await d1(dir, state, `UPDATE conversation_parts SET body = json_remove(body, '$.toolBatch.canvasToolVersion')
        WHERE conversation_id = '${slice[0].conversationId}' AND section = 'run' AND ordinal = 0 AND chunk = 0
          AND json_extract(body, '$.toolBatch.modelId') = '${model.id}'`);
    }
    const verifyPersisted = await verifyExperiences({ origin, cookie, otherCookie: await signIn(origin, other),
      thoughtCookie: extraCookie, continuationCookie: stopCookie, seedLegacyShare,
      calls, searches, post, request, multi, streaming: deepseek, checkTrace, adminCookie,
      consultationUsage: (id) => d1First(state, `SELECT m.model, m.input_tokens AS input, m.output_tokens AS output,
        m.cost_units AS cost, q.units AS quota, q.pending_until AS pending FROM model_usage_calls m
        LEFT JOIN daily_model_budget_calls q ON q.id = m.id AND q.owner = m.owner
        WHERE m.id = '${id}' AND m.owner = '${account.id}'`),
      readProbeStream: (origin, cookie, input, onEvent) => readProbeStream(origin, cookie, input, onEvent, archiveFixtureBatch),
      followProbe: (origin, cookie, response, onEvent, streamDetails) => followProbe(origin, cookie, response, onEvent, streamDetails, archiveFixtureBatch),
      removeSnapshot: (id, index) => d1(dir, state,
        `DELETE FROM conversation_parts WHERE conversation_id = '${id}' AND section = 'snapshot' AND ordinal = ${index}`),
      runState: (id) => d1First(state, `WITH checkpoint AS (
        SELECT group_concat(body, '') AS body FROM (
          SELECT body FROM conversation_parts WHERE conversation_id = '${id}' AND section = 'run' ORDER BY chunk))
        SELECT active_run, lease_until,
          json_extract(body, '$.handoffs') AS handoffs, json_type(body, '$.toolBatch') AS toolBatch,
          (SELECT COUNT(*) FROM operations WHERE conversation_id = conversations.id AND submitted_at IS NOT NULL) AS submitted,
          (SELECT COUNT(*) FROM probe_diagnostics WHERE conversation_id = conversations.id) AS diagnostics
        FROM conversations, checkpoint WHERE id = '${id}'`),
    });
    calls.length = 0;
    const oldAdminKey = bindings.ADMIN_ACCESS_KEY;
    bindings.ADMIN_ACCESS_KEY = randomBytes(32).toString("base64url");
    await restart();
    const rotatedAdminCookie = await signInAdmin(origin, bindings.ADMIN_ACCESS_KEY);
    await verifyPersisted(rotatedAdminCookie);
    assert.equal((await request(origin, "/api/admin/usage", adminCookie)).status, 401);
    assert.equal((await post(origin, "/api/admin/session", { key: oldAdminKey })).status, 401);
    assert.equal((await request(origin, "/api/session", cookie)).status, 200);
    console.log("PASS  后台密钥登录、独立会话与密钥轮换");
    if (process.argv.includes("--serve")) {
      await d1(dir, state, groupChatSeed(account.id).command);
      console.log(`模拟工作台地址 ${origin}/app，临时账号 ${account.username}，密码 ${account.password}`);
      console.log(`临时后台地址 ${origin}/admin，密钥 ${bindings.ADMIN_ACCESS_KEY}`);
      await once(process, "SIGINT");
      return;
    }

    const invalid = await post(origin, "/api/probe", { message: prompts.success, reasoningLevel: "unsupported" }, cookie);
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, "invalid_reasoning");
    assert.equal(calls.length, 0);

    const searchesBeforeNormal = searches.length;
    const normal = await readProbe(origin, cookie, {
      message: prompts.success,
      ...(deepseek && { reasoningLevel: "high" }),
    });
    const firstHistory = calls.map(({ output }) => output.choices[0].message.reasoning_content);
    if (deepseek) {
      assert.ok(calls.every(({ input }) => input.reasoning_effort === "high"));
      assert.equal(calls[1].input.messages.find(({ role }) => role === "assistant").reasoning_content, firstHistory[0]);
      assert.ok(normal.filter(({ type }) => type === "model.start").every(({ reasoning }) => reasoning.id === "high"));
    } else {
      assert.ok(calls.every(({ input }) => !("reasoning_effort" in input) &&
        !("max_tokens" in input) && !("max_completion_tokens" in input)));
    }
    const normalCalls = calls.splice(0);
    assert.equal(normal.filter(({ type }) => type === "run.start").length, 1, "light search and reply fit one request");
    checkTrace(normal, normalCalls);
    const tool = normal.find(({ type }) => type === "tool.start");
    assert.equal(tool?.name, "search_zhihu");
    assert.deepEqual(tool.input, { query: "校园二手 微信群" });
    assert.equal(searches.length - searchesBeforeNormal, 2, "one search retries once upstream");
    const finishedTools = normal.filter(({ type }) => type === "tool.finish");
    assert.equal(finishedTools.length, 1);
    const [result] = finishedTools;
    assert.equal(result?.id, tool.id);
    assert.equal(result?.output?.items?.[0]?.id, "fixture-zhihu-1");
    const modelToolResults = normalCalls[1].input.messages.filter(({ role }) => role === "tool");
    assert.equal(modelToolResults.length, 1);
    assert.deepEqual(JSON.parse(modelToolResults[0].content), result.output);
    const statusCheck = await (await request(origin, `/api/conversations?id=${normal[0].conversationId}&status=1`, cookie)).json();
    assert.equal(statusCheck.conversation.status, "ready");
    assert.ok(Number.isInteger(statusCheck.conversation.revision));
    console.log("PASS  知乎限流后自动重试，模型只收到一次成功结果，检查器与模拟端点一致");

    const continued = await readProbe(origin, cookie, {
      message: prompts.followUp,
      conversationId: normal[0].conversationId,
      ...(deepseek && { reasoningLevel: "max" }),
    });
    assert.equal(continued[0].conversationId, normal[0].conversationId);
    assert.deepEqual(
      calls[0].input.messages.filter((message) => message.role === "user" && !isCanvas(message))
        .map(({ content }) => seamText(content)),
      [prompts.success, prompts.followUp],
    );
    if (deepseek) {
      assert.equal(calls[0].input.reasoning_effort, "max");
      assert.deepEqual(calls[0].input.messages.filter(({ role }) => role === "assistant")
        .map(({ reasoning_content }) => reasoning_content), firstHistory);
    }
    const otherCookie = await signIn(origin, other);
    const foreign = await post(origin, "/api/probe", {
      message: prompts.followUp,
      conversationId: normal[0].conversationId,
    }, otherCookie);
    assert.equal(foreign.status, 404);
    const continuedCalls = calls.splice(0);
    assertPrefix(normalCalls.at(-1).input.messages, continuedCalls[0].input.messages, "follow-up turn");
    checkTrace(continued, continuedCalls);
    console.log("PASS  追问沿用先前会话；其他登录会话无法访问");

    const searchesBeforeFact = searches.length;
    const fact = await readProbe(origin, cookie, { message: prompts.publicFact });
    checkTrace(fact, calls.splice(0));
    assert.deepEqual(searches.slice(searchesBeforeFact), ["/zhihu/global_search"]);
    assert.deepEqual(fact.filter(({ type }) => type === "tool.start").map(({ name, input }) => [name, input]),
      [["search_web", { query: publicFactQuery }]]);
    const factResult = fact.findIndex(({ type }) => type === "tool.finish");
    assert.ok(factResult >= 0 && factResult < fact.findIndex(({ type }) => type === "assistant.delta"));
    const { scope, items: [factSource] } = fact[factResult].output;
    assert.equal(scope, "web");
    assert.equal(factSource.id, "fixture-web-1");
    assert.ok(factSource.ref && factSource.author);
    const { conversationId: factId } = fact[0];
    const factPreview = await request(origin, `/api/shares?conversationId=${factId}`, cookie);
    assert.equal(factPreview.status, 200);
    const { revision: factRevision } = await factPreview.json();
    const factShare = await post(origin, "/api/shares", { conversationId: factId, revision: factRevision }, cookie);
    assert.equal(factShare.status, 200);
    const { share: { token: factToken } } = await factShare.json();
    const sharedFact = await request(origin, `/api/shared-canvas?token=${factToken}`);
    assert.equal(sharedFact.status, 200);
    const { snapshot: { turns: [sharedTurn] } } = await sharedFact.json();
    const { input: sharedInput, output: sharedOutput } = sharedTurn.entries.find(({ name }) => name === "search_web");
    const { title, url, summary } = factSource;
    assert.deepEqual(sharedInput, { query: publicFactQuery });
    assert.deepEqual(sharedOutput, { items: [{ title, url, summary }] });
    console.log("PASS  首轮纯文字核查调用全网搜索，公开分享仅展示检索词和结果摘要");

    let sawPendingTimeout = false;
    const degraded = await readProbe(origin, cookie, { message: prompts.degraded }, (event) => {
      if (event.type === "tool.start" && event.name === "search_zhihu" && event.callId === "call-timeout") {
        assert.equal(calls.length, 2, "New tool call should arrive before the final model call");
        sawPendingTimeout = true;
      }
    });
    assert.ok(sawPendingTimeout);
    checkTrace(degraded, calls.splice(0));
    const tools = degraded.filter(({ type }) => type === "tool.start");
    assert.deepEqual(tools.map(({ name, input }) => [name, input.query]), [
      ["search_zhihu", "自习室预约空结果"], ["search_zhihu", "自习室预约超时"],
    ]);
    const [empty, failed] = degraded.filter(({ type }) => type === "tool.finish");
    assert.equal(empty.id, tools[0].id);
    assert.deepEqual(empty.output?.items, []);
    assert.equal(failed.id, tools[1].id);
    assert.equal(failed.error?.code, "upstream_timeout");
    console.log("PASS  搜空 → 换词 → 超时 → 收尾；超时前可看到调用已发出");

    const repeatedSearch = await readProbe(origin, cookie, { message: prompts.repeatedSearch });
    assert.equal(calls.length, 3);
    checkTrace(repeatedSearch, calls.splice(0));
    const searchResults = repeatedSearch.filter(({ type }) => type === "tool.finish");
    assert.equal(searchResults.length, 17);
    assert.ok(searchResults.every(({ output, error }) => Array.isArray(output?.items) && !error));
    console.log("PASS  同一轮两批共 17 次搜索均成功，搜索工具持续可用");

    if (deepseek) {
      for (const [reasoningLevel, effort] of [["off", "none"], ["low", "low"], [undefined, "high"]]) {
        const events = await readProbe(origin, otherCookie, { message: prompts.followUp, reasoningLevel });
        assert.equal(calls[0].input.reasoning_effort, effort);
        assert.equal("reasoning_effort" in calls[0].input, effort !== undefined);
        assert.ok(!("max_tokens" in calls[0].input) && !("max_completion_tokens" in calls[0].input));
        assert.equal(events.find(({ type }) => type === "model.start").reasoning.id, reasoningLevel ?? "high");
        checkTrace(events, calls.splice(0));
      }
      console.log("PASS  DeepSeek 具体档位、同轮及跨轮推理上下文");

      const truncated = await post(origin, "/api/probe", { message: "测试截断", reasoningLevel: "max" }, otherCookie);
      assert.equal(truncated.status, 200);
      const events = (await truncated.text()).trim().split("\n").map((line) => JSON.parse(line));
      assert.equal(events.find(({ type }) => type === "model.finish").finishReason, "length");
      assert.equal(events.at(-1).error.code, "llm_length");
      checkTrace(events, calls.splice(0));
      console.log("PASS  模型达到长度上限时保留结束原因和响应");

      const retried = await readProbe(origin, otherCookie, { message: prompts.rawToolCall, reasoningLevel: "high" });
      assert.equal(calls.length, 3);
      assert.equal(retried.find(({ type }) => type === "model.finish").error.code, "llm_tool_format");
      assert.equal(retried.filter(({ type }) => type === "tool.start").length, 1);
      assert.equal(retried.at(-1).type, "run.end");
      assert.equal(calls[1].input.messages.at(-1).content.includes("上条回复中的工具调用未被处理"), true);
      const retriedDetail = await (await request(origin, `/api/conversations?id=${retried[0].conversationId}`, otherCookie)).json();
      assert.equal(retriedDetail.conversation.experiences.notes.length, noteDrafts.length);
      checkTrace(retried, calls.splice(0));
      console.log("PASS  正文里的工具调用被拒绝后自动纠正重试，画布只保留正式写入");
    }

    if (multi) {
      const config = await request(origin, "/api/session", cookie);
      assert.equal(config.status, 200);
      const { modelCatalog } = await config.json();
      assert.equal(modelCatalog.defaultId, "deepseek");
      assert.equal(modelCatalog.models.find(({ id }) => id === "backup").name, "备用深度模型");
      assert.equal(modelCatalog.models.find(({ id }) => id === "generic").name, "通用兼容模型");
      assert.doesNotMatch(JSON.stringify(modelCatalog), /pathlab-test-(?:backup|llm)/);
      const invalidModel = await post(origin, "/api/probe", { message: prompts.success, modelId: "unknown" }, extraCookie);
      assert.equal(invalidModel.status, 400);
      assert.equal((await invalidModel.json()).error.code, "invalid_model");
      const genericReply = await readProbe(origin, cookie, {
        message: prompts.success, modelId: "generic", conversationId: normal[0].conversationId,
      });
      assert.equal(calls.length, 2);
      assert.ok(calls.every(({ input }) => input.model === "generic-chat"
        && !("max_completion_tokens" in input) && !("reasoning_effort" in input)));
      const prior = calls[0].input.messages.slice(1, -1);
      assert.deepEqual(prior.map(({ role }) => role), ["user", "assistant", "user", "assistant"]);
      assert.ok(prior.every((message) => !("reasoning_content" in message) && !("tool_calls" in message)));
      assert.equal(calls[1].input.messages.at(-2).content, null);
      assert.ok(!("reasoning_content" in calls[1].input.messages.at(-2)));
      checkTrace(genericReply, calls.splice(0));
      console.log("PASS  多模型路由、各自 API Key、generic/deepseek 档位、跨模型追问、轨迹一致");
      await checkStreaming(origin, extraCookie, calls);
    }

    const deletionCookie = await signIn(origin, deletion);
    await verifyDeletion({ origin, cookie: deletionCookie, otherCookie, post, request, readProbeStream, calls,
      initialize: (id) => d1(dir, state,
        `INSERT INTO conversations (id, owner, title, updated_at, active_run, lease_until) VALUES ('${id}', '${deletion.id}', 'Initializing', ${Date.now()}, '${randomUUID()}', ${Date.now() + 240000})`),
    });
    const expire = (id) => d1(dir, state, `UPDATE conversations SET lease_until = 1 WHERE id = '${id}'`);
    await verifyRecovery({ origin, cookie: await signIn(origin, recovery), calls, post, request, readEvents, readProbeStream, multi, restart, expire,
      shortenLease: (id) => d1(dir, state,
        `UPDATE conversations SET lease_until = (CAST(strftime('%s','now') AS INTEGER) + 12) * 1000 WHERE id = '${id}'`),
      leaseRemaining: async (id) => (await d1First(state,
        `SELECT lease_until FROM conversations WHERE id = '${id}'`))?.lease_until,
    });
    await verifyResume({ origin, cookie: await signIn(origin, resume), otherCookie, calls, resumeSearches,
      post, request, readEvents, readProbeStream, streaming: deepseek, multi, restart, expire,
      submittedCount: async (id) => (await d1First(state,
        `SELECT COUNT(*) AS count FROM operations WHERE conversation_id = '${id}' AND submitted_at IS NOT NULL`)).count,
    });
    await checkStop(origin, stopCookie, otherCookie, calls);
    const replacement = await checkAccountRecovery({ origin, account, other, cookie, dir, state });
    await checkAtlasGrowth(origin, deletionCookie);
    delete bindings.DAILY_MODEL_BUDGET_CNY;
    await restart();
    const quotaAdminCookie = await signInAdmin(origin, bindings.ADMIN_ACCESS_KEY);
    const quotaCookie = await signIn(origin, { ...account, password: replacement });
    await checkDailyQuota({ origin, owner: account.id, cookie: quotaCookie, dir, state, calls,
      adminCookie: quotaAdminCookie,
      conversationId: continued[0].conversationId });
    await checkPublicQuota({ origin, dir, state, secret: bindings.SESSION_SECRET, privateCookie: otherCookie, calls, searches });
    assert.equal((await request(origin, "/api/admin/diagnostics", quotaCookie)).status, 401);
    assert.equal((await post(origin, "/api/diagnostics", {
      code: "stream_closed", message: "连接已中断", conversationId: continued[0].conversationId,
      runId: "smoke-client-run", status: 200, elapsedMs: 1200, sinceLastReceivedMs: 300,
    }, quotaCookie)).status, 200);
    const { diagnostics } = await (await request(origin, "/api/admin/diagnostics", quotaAdminCookie)).json();
    assert.ok(diagnostics.some(({ source, code, runId }) => source === "client" && code === "stream_closed" && runId === "smoke-client-run"));
    assert.ok(diagnostics.some(({ source, code, d1Queries }) => source === "server" && code === "daily_quota_exhausted" && d1Queries > 0));
    console.log("PASS  轻量状态同步接口与服务端/浏览器断连诊断持久化、后台鉴权查询");
    const branchingCookie = await signIn(origin, branching);
    await checkMessageBranches(origin, branchingCookie, calls);
    await verifyInterview({
      origin, cookie: extraCookie, otherCookie, directionCookie: branchingCookie, signInAgain: () => signIn(origin, extra),
      request, post, calls, searches, multi,
      saveLegacyFeedback: (revision) => d1(dir, state, `UPDATE atlas_interviews SET phase = 'feedback' WHERE owner = '${extra.id}';
        UPDATE atlas_interview_turns SET body = json_set(body, '$.reply.text', json_extract(body, '$.reply.text') || '符合你的预期吗？')
        WHERE owner = '${extra.id}' AND revision = ${revision};`),
    });
    if (multi) await verifyGroupChat({ origin, cookie: branchingCookie, otherCookie, calls, post, request,
      seed: async () => {
        const fixture = groupChatSeed(branching.id, true);
        await d1(dir, state, fixture.command);
        return fixture.people;
      },
      clearSpeechWork: (roomId, seq) => d1(dir, state, `UPDATE group_chat_messages SET body = json_remove(body, '$.work')
        WHERE owner = '${branching.id}' AND room_id = '${roomId}' AND seq = ${seq}`),
      billing: () => d1First(state, `SELECT COUNT(*) AS count, COALESCE(SUM(m.cost_units), 0) AS cost,
        COALESCE(SUM(CASE WHEN q.pending_until = 0 THEN 1 ELSE 0 END), 0) AS settled
        FROM model_usage_calls m LEFT JOIN daily_model_budget_calls q ON q.id = m.id AND q.owner = m.owner
        WHERE m.owner = '${branching.id}'`),
    });
  } finally {
    await stopApp(app);
    mock.closeAllConnections();
    await new Promise((resolve) => mock.close(resolve));
    // Failing to remove the scratch directory must not fail an otherwise
    // passing smoke run; it is disposable output under .next/.
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
      .catch((error) => console.warn(`WARN  无法清理临时目录 ${dir}：${error.message}`));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
