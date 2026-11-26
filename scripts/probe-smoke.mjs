import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "../lib/server/passwords.cjs";
import { once } from "node:events";
import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join, relative } from "node:path";
import { setImmediate, setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { deletionResponse, verifyDeletion } from "./deletion-fixture.mjs";
import { recoveryResponse, resumeQueries, verifyRecovery, verifyResume } from "./recovery-fixture.mjs";
import { canvasMark, isCanvas, isRuntimeUser, lastMessage, lastUser, seamText, toolCall, searchCall } from "./helpers/fixture-llm.mjs";
import { experiencesResponse, experienceSearchItems, verifyExperiences } from "./experiences-fixture.mjs";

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
const prompts = {
  stopModel: "测试中止模型",
  stopSearch: "测试中止搜索",
  success: "测试校园二手交易想法",
  followUp: "继续说说如何验证迁移意愿",
  degraded: "测试自习室预约想法",
  repeatedSearch: "测试同一轮继续检索",
  liveChunks: "测试逐段回复",
  brokenStream: "测试流式工具参数中断",
  rawToolCall: "测试正文里的工具调用",
  quotaBill: "测试共享额度结算",
};
const answers = {
  [prompts.stopModel]: "第一段已经收到。停止前的正文。",
  [prompts.stopSearch]: "搜索中止前已写入的问题卡仍保留。",
  [prompts.success]: "材料支持群消息不易查找，迁移意愿仍需验证。",
  [prompts.followUp]: "先试用一份可搜索的商品清单，记录主动从清单发起的询价。",
  [prompts.degraded]: "站内两次检索受限，预约需求仍需验证。",
  [prompts.repeatedSearch]: "已完成两批检索。",
  [prompts.liveChunks]: "第一段已经收到。第二段随后到达。",
  [prompts.rawToolCall]: "已改用正式工具调用写入问题卡。",
};
const questions = [
  { id: "direction", type: "single_choice", question: "想优先验证哪个问题？", options: ["商品难找", "交易缺少信任"] },
  { id: "audience", type: "multiple_choice", question: "想调查哪些人？", options: ["买家", "卖家", "群管理员"] },
  { id: "constraint", type: "text", question: "还有什么限制？" },
];
// 这些提示词由本文件的通用响应脚本负责；experiences-fixture 的 catch-all 分支不得接管。
const smokePrompts = new Set([...Object.values(prompts), "我想先知道下一步。"]);
function isSmokePrompt(input) {
  const user = lastUser(input.messages)?.content ?? "";
  const text = seamText(user);
  return smokePrompts.has(text) || text === "测试截断" || text.startsWith("测试星火业务错误")
    || text.startsWith("上条回复中的工具调用未被处理");
}

function modelResponse(input, index) {
  const spark = input.model === "spark-x2.6";
  const last = lastMessage(input.messages);
  const user = seamText(lastUser(input.messages).content);
  let calls = [];
  let rawToolMarkup;
  if (user === prompts.stopSearch && last.role === "user") {
    calls = [
      toolCall("keep-question", "edit_experiences", { questions }),
      searchCall("stop-search", "search_zhihu", prompts.stopSearch),
    ];
  } else if (user === prompts.brokenStream && last.role === "user") {
    calls = [toolCall("unfinished-edit", "edit_experiences", { questions })];
  } else if (user === prompts.success && last.role === "user") {
    calls = [searchCall("call-zhihu", "search_zhihu", "校园二手 微信群")];
  } else if (user === prompts.degraded && last.role === "user") {
    calls = [searchCall("call-empty", "search_zhihu", "自习室预约空结果")];
  } else if (user === prompts.degraded && last.tool_call_id === "call-empty") {
    calls = [searchCall("call-timeout", "search_zhihu", "自习室预约超时")];
  } else if (user === prompts.repeatedSearch && (last.role === "user" || last.tool_call_id === "search-5")) {
    const first = last.role === "user" ? 1 : 6;
    const count = last.role === "user" ? 5 : 12;
    calls = Array.from({ length: count }, (_, i) => {
      const number = first + i;
      return searchCall(`search-${number}`, "search_zhihu", `连续检索 ${number}`);
    });
  } else if (last.role === "user" && last.content.includes("上条回复中的工具调用未被处理")) {
    calls = [toolCall("reissued", "edit_experiences", { questions })];
  } else if (last.role === "user" && user === prompts.rawToolCall) {
    rawToolMarkup = '<| | DSML | | calls>\n<｜DSML｜ invoke name="edit_experiences">\n' +
      '<｜DSML｜ parameter name="questions" string="false">[{\"question\":\"先保留这条线索\"}]</｜DSML｜ parameter>\n' +
      '</｜DSML｜ invoke>\n</｜DSML｜ calls>';
  }
  const message = calls.length
    ? { role: "assistant", content: null, tool_calls: calls }
    : { role: "assistant", content: rawToolMarkup ?? answers[user] ?? "这是本地测试端点。" };
  if ((spark && input.thinking?.type !== "disabled") || (!spark && deepseek && input.reasoning_effort !== "none")) {
    message.reasoning_content = `fixture reasoning ${index}`;
  }
  const truncated = user === "测试截断";
  if (truncated) message.content = null;
  return {
    id: `chatcmpl-fixture-${index}`,
    object: "chat.completion",
    created: 1794660000,
    model: input.model,
    choices: [{ index: 0, message, finish_reason: truncated ? "length" : calls.length ? "tool_calls" : "stop" }],
    usage: { prompt_tokens: 42, completion_tokens: 18, total_tokens: 60 },
  };
}

async function sendModelStream(response, call) {
  const { input, output } = call;
  const prompt = seamText(lastUser(input.messages).content);
  const spark = input.model === "spark-x2.6";
  const { choices: [{ message, finish_reason }], usage, ...metadata } = output;
  const frame = (choices, extra) => `data: ${JSON.stringify({ ...metadata, ...extra,
    object: "chat.completion.chunk", choices })}\r\n\r\n`;
  const deltaFrame = (delta) => frame([{ index: 0, delta, finish_reason: null }]);
  response.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
  response.write(": keep-alive\r\n\r\n");
  response.write(deltaFrame({ role: "assistant" }));
  if (message.reasoning_content) {
    response.write(deltaFrame({ reasoning_content: message.reasoning_content.slice(0, 7) }));
    response.write(deltaFrame({ reasoning_content: message.reasoning_content.slice(7) }));
  }
  if (call.draftCheckpoint && message.content) response.write(deltaFrame({ content: message.content }));
  if (message.tool_calls) {
    const splitAt = ({ function: { arguments: args } }) => {
      if (!call.draftCheckpoint) return Math.ceil(args.length / 2);
      const secondPerson = args.indexOf('"sourceRef":"unretrieved"');
      const detail = secondPerson < 0 ? -1 : args.indexOf('"text":"', secondPerson);
      assert.ok(detail >= 0, "the draft checkpoint must be inside the second person's details");
      return detail + '"text":"'.length + 2;
    };
    const splits = message.tool_calls.map(splitAt);
    const initialSplits = call.draftCheckpoint ? message.tool_calls.map(({ function: { arguments: args } }) => {
      const detail = args.indexOf('"text":"');
      assert.ok(detail >= 0, "the first checkpoint must be inside the first person's details");
      return detail + '"text":"'.length + 2;
    }) : splits;
    const draftGate = call.draftCheckpoint ? Promise.withResolvers() : undefined;
    if (draftGate) call.releaseDraft = draftGate.resolve;
    const argumentsTail = message.tool_calls.map(({ function: fn }, index) => {
      return { index, function: { arguments: fn.arguments.slice(splits[index]) } };
    });
    response.write(deltaFrame({ tool_calls: message.tool_calls.map((tool, index) => ({
      ...tool, index, function: { name: tool.function.name, arguments: tool.function.arguments.slice(0, initialSplits[index]) },
    })) }));
    if (draftGate) {
      await Promise.race([once(response, "close"), delay(400, undefined, { ref: false })]);
      if (response.destroyed) return;
      response.write(deltaFrame({ tool_calls: message.tool_calls.map(({ function: fn }, index) => ({
        index, function: { arguments: fn.arguments.slice(initialSplits[index], splits[index]) },
      })) }));
      await Promise.race([draftGate.promise, once(response, "close"), delay(5000, undefined, { ref: false })]);
      if (response.destroyed) return;
    }
    if (prompt === prompts.brokenStream) return response.end();
    response.write(deltaFrame({ tool_calls: argumentsTail.reverse() }));
  }
  if (message.content && !call.draftCheckpoint) {
    const chars = Array.from(message.content);
    const first = chars.splice(0, 1).join("");
    const bytes = Buffer.from(deltaFrame({ content: first }));
    const split = bytes.indexOf(Buffer.from(first)) + 1;
    response.write(bytes.subarray(0, split));
    await setImmediate();
    if (prompt === prompts.liveChunks || call.holdStream) {
      const ready = new Promise((resolve) => { call.releaseStream = resolve; });
      response.write(bytes.subarray(split));
      await Promise.race([ready, once(response, "close")]);
      if (response.destroyed) return;
    } else {
      response.write(bytes.subarray(split));
    }
    if (prompt === prompts.stopModel) return;
    if (call.breakStream) return response.end();
    response.write(deltaFrame({ content: chars.join("") }));
  }
  response.write(frame([{ index: 0, delta: {}, finish_reason }], spark ? undefined : { usage }));
  if (spark) response.write(frame([], { usage }));
  response.end("data: [DONE]\r\n\r\n");
}

function createModelMock(calls, searches, resumeSearches) {
  let needsSearchRetry = true;
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname.startsWith("/zhihu/")) {
        searches.push(url.pathname);
        assert.equal(request.headers.authorization, "Bearer pathlab-test-zhihu");
        const query = url.searchParams.get("Query");
        if (query === "校园二手 微信群" && needsSearchRetry) {
          needsSearchRetry = false;
          response.writeHead(200, { "Content-Type": "application/json", "Retry-After": "0" });
          response.end(JSON.stringify({ Code: 30001 }));
          return;
        }
        if (query === resumeQueries.saved || query === resumeQueries.pending) {
          const repeated = resumeSearches.includes(query);
          resumeSearches.push(query);
          if (query === resumeQueries.pending && !repeated) return;
          response.writeHead(200, { "Content-Type": "application/json" });
          response.end(JSON.stringify({ Code: 0, Data: { Items: [{ Title: query, ContentText: "来源全文。",
            Url: `https://example.com/${query === resumeQueries.saved ? "saved" : "pending"}` }], HasMore: false } }));
          return;
        }
        if (query === "测试中止搜索" || query === "自习室预约超时") return;
        const items = query === "卡片样例 异地工作" ? experienceSearchItems : query === "测试坏搜索结果" ? [{}, {
          Title: "容错来源一", ContentText: "容错来源里两个人轮流见面。", Url: "https://example.com/resilience-one",
        }, null, {
          Title: "容错来源二", ContentText: "容错来源里的另一段经历。", Url: "https://example.com/resilience-two",
        }] : query === "校园二手 微信群" ? [{
          ContentID: "fixture-zhihu-1", Title: "群消息怎样才能更容易找到？",
          ContentText: "群消息难找，不能据此判断是否会迁移。", Url: "https://example.com/fixture-zhihu-1",
        }] : [];
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ Code: 0, Data: { Items: items, HasMore: false } }));
        return;
      }
      let body = "";
      for await (const chunk of request.setEncoding("utf8")) body += chunk;
      const input = JSON.parse(body);
      const spark = input.model === "spark-x2.6";
      assert.equal(request.url, spark ? "/v2/chat/completions" : "/v1/chat/completions");
      assert.equal(request.headers.authorization, spark ? "Bearer pathlab-test-spark" : "Bearer pathlab-test-llm");
      const prompt = seamText(lastUser(input.messages).content);
      // deletion/recovery 只认各自的前缀，其余返回 undefined；experiences-fixture 的
      // catch-all 分支必须放在最后，避免接管其他 fixture 的提示词。
      const simulated = isSmokePrompt(input) ? undefined : deletionResponse(input, calls.length, toolCall)
        ?? recoveryResponse(input, calls.length, toolCall, calls.some((call) => call.body === body))
        ?? experiencesResponse(input, calls.length, toolCall);
      const expectedStream = simulated || input.tools ? spark || deepseek : prompt === prompts.liveChunks;
      assert.equal(input.stream, expectedStream);
      if ((prompt === prompts.stopModel || simulated?.holdStream) && !input.stream) {
        // Keep the response open until the app aborts the upstream request.
        return;
      }
      if (spark && prompt.startsWith("测试星火业务错误")) {
        const body = JSON.stringify({ code: 101, message: "Fixture rejection" });
        const sse = prompt.endsWith("SSE");
        response.writeHead(200, { "Content-Type": sse ? "text/event-stream" : "application/json" });
        response.end(sse ? `data: ${body}\n\n` : body);
        return;
      }
      const output = simulated?.output ?? modelResponse(input, calls.length);
      if (prompt === prompts.quotaBill) {
        // Saturday off-peak price. This response costs ¥0.02.
        output.created = Date.parse("2026-11-14T12:00:00+08:00") / 1_000;
        output.usage = { prompt_tokens: 0, completion_tokens: 5_000 };
        await delay(500);
      }
      const call = { body, input, output, holdStream: simulated?.holdStream, breakStream: simulated?.breakStream,
        draftCheckpoint: simulated?.draftCheckpoint };
      calls.push(call);
      if (input.stream) {
        await sendModelStream(response, call);
        return;
      }
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(output));
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      response.writeHead(500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: { message: error.message } }));
    }
  });
}

const wrangler = join(project, "node_modules", "wrangler", "bin", "wrangler.js");
const wranglerEnv = {
  ...process.env, WRANGLER_WRITE_LOGS: "false", WRANGLER_SEND_METRICS: "false",
  CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false", CLOUDFLARE_INCLUDE_PROCESS_ENV: "false",
};

async function cli(dir, args) {
  const started = performance.now();
  const child = spawn(process.execPath, [wrangler, ...args], { cwd: dir, env: wranglerEnv, stdio: ["ignore", "inherit", "inherit"] });
  const [status] = await once(child, "exit");
  if (process.env.SMOKE_TIMING) console.log(`[timing] cli ${args.slice(0, 3).join(" ")} ${(performance.now() - started).toFixed(0)}ms`);
  assert.equal(status, 0, "Wrangler failed: " + args.slice(0, 3).join(" "));
}

// Wrangler 每条 d1 命令都要拉一次 workerd（数秒）。直接打开临时 D1 的 SQLite
// 文件执行固定 SQL，可把逐条更新降到毫秒级；Node 不带 node:sqlite 时仍回退到 CLI。
let databasePath;
async function findDatabase(state) {
  let entries;
  try {
    entries = await readdir(state, { recursive: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.endsWith(".sqlite") || entry.endsWith("metadata.sqlite")) continue;
    const file = join(state, entry);
    try {
      const { DatabaseSync } = await import("node:sqlite");
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'accounts'").get()) return file;
      } finally {
        db.close();
      }
    } catch {
      // Unrelated sqlite file, or a Node version without node:sqlite.
    }
  }
}

async function localDatabase(state) {
  return databasePath ??= await findDatabase(state);
}

async function d1(dir, state, command) {
  const file = await localDatabase(state);
  if (!file) {
    await cli(dir, ["d1", "execute", "pathlab", "--local", "--persist-to", state, "--command", command]);
    return;
  }
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec(command);
  } finally {
    db.close();
  }
}

async function d1First(state, sql) {
  const file = await localDatabase(state);
  if (!file) return;
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    return db.prepare(sql).get();
  } finally {
    db.close();
  }
}

// 迁移结果与账号无关，可按迁移文件和 Wrangler 版本缓存，重复运行时省去一次
// 数秒的 CLI 启动。缓存只保存空库，账号和会话仍由每次运行写入临时目录。
const migrationCacheRoot = join(project, "node_modules", ".cache", "pathlab-smoke-d1");

async function migrationKey() {
  const hash = createHash("sha256");
  for (const entry of (await readdir(join(project, "migrations"))).filter((name) => name.endsWith(".sql")).sort()) {
    hash.update(entry);
    hash.update(await readFile(join(project, "migrations", entry)));
  }
  for (const file of ["wrangler.toml", "node_modules/wrangler/package.json", "node_modules/miniflare/package.json"]) {
    try {
      hash.update(await readFile(join(project, file)));
    } catch {
      // 可选文件缺失时只是少一段缓存键。
    }
  }
  return hash.digest("hex").slice(0, 20);
}

async function restoreDatabase(cacheDir, state) {
  const file = await findDatabase(cacheDir);
  if (!file) return false;
  const target = join(state, relative(cacheDir, file));
  await mkdir(dirname(target), { recursive: true });
  await copyFile(file, target);
  return true;
}

async function cacheDatabase(state, cacheDir) {
  const file = await findDatabase(state);
  if (!file) return;
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
  const target = join(cacheDir, relative(state, file));
  await rm(cacheDir, { recursive: true, force: true });
  await mkdir(dirname(target), { recursive: true });
  await copyFile(file, target);
  // 检查点没写回完整 schema 时不留下不可用的缓存。
  if (!await findDatabase(cacheDir)) await rm(cacheDir, { recursive: true, force: true });
}

async function startApp(dir, state, bindings, port) {
  const started = performance.now();
  const app = spawn(process.execPath, [wrangler, "pages", "dev", "out", "--ip", host, "--port", String(port),
    "--persist-to", state, "--show-interactive-dev-session=false",
    ...Object.entries(bindings).flatMap(([key, value]) => ["--binding", `${key}=${value}`])],
  { cwd: dir, env: wranglerEnv, stdio: "inherit" });
  try {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (app.exitCode !== null) throw new Error("Pages runtime exited before startup");
      const ready = await fetch(`http://${host}:${port}/api/session`, { signal: AbortSignal.timeout(800) })
        .then((response) => response.status === 401, () => false);
      if (ready) {
        if (process.env.SMOKE_TIMING) console.log(`[timing] startApp ${(performance.now() - started).toFixed(0)}ms`);
        return app;
      }
      await delay(50);
    }
    throw new Error("Pages runtime startup timed out");
  } catch (error) {
    await stopApp(app);
    throw error;
  }
}

async function stopApp(app) {
  if (!app?.pid || app.exitCode !== null || app.signalCode !== null) return;
  const started = performance.now();
  const exited = once(app, "exit");
  if (process.platform === "win32") {
    const cleanup = spawn("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" });
    await once(cleanup, "exit");
  } else app.kill();
  await exited;
  if (process.env.SMOKE_TIMING) console.log(`[timing] stopApp ${(performance.now() - started).toFixed(0)}ms`);
}

function mockBindings(modelPort) {
  return {
    SESSION_SECRET: randomBytes(32).toString("hex"),
    ADMIN_ACCESS_KEY: randomBytes(32).toString("base64url"),
    LLM_API_KEY: "pathlab-test-llm",
    LLM_BASE_URL: `http://${host}:${modelPort}/v1`,
    LLM_MODEL: testModel,
    LLM_PROFILE: deepseek ? "deepseek" : "generic",
    LLM_MODELS: multi ? "spark,broken,deepseek,broken,," : "",
    LLM_BROKEN_MODEL: "missing-key", LLM_BROKEN_API_KEY: "",
    LLM_DEFAULT_MODEL: multi ? "deepseek" : "",
    LLM_DEEPSEEK_NAME: "DeepSeek 测试模型",
    LLM_DEEPSEEK_PROFILE: "deepseek",
    LLM_DEEPSEEK_API_KEY: "pathlab-test-llm",
    LLM_DEEPSEEK_BASE_URL: `http://${host}:${modelPort}/v1`,
    LLM_DEEPSEEK_MODEL: testModel,
    LLM_SPARK_NAME: "讯飞星火 X2.6",
    LLM_SPARK_PROFILE: "spark",
    LLM_SPARK_API_KEY: "pathlab-test-spark",
    LLM_SPARK_BASE_URL: `http://${host}:${modelPort}/v2/chat/completions`,
    LLM_SPARK_MODEL: "spark-x2.6",
    DAILY_MODEL_BUDGET_CNY: "100",
    ZHIHU_ACCESS_SECRET: "pathlab-test-zhihu",
    ZHIHU_BASE_URL: `http://${host}:${modelPort}/zhihu/`,
    ZHIHU_SEARCH_INTERVAL_MS: "0",
    ZHIHU_TIMEOUT_MS: "300",
  };
}

async function accountFixture() {
  const id = randomUUID();
  const username = "fixture-" + id.slice(0, 8);
  const password = randomBytes(24).toString("base64url");
  return { id, username, password, hash: await hashPassword(password) };
}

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

async function checkDailyQuota({ origin, cookie, dir, state, calls, adminCookie, conversationId }) {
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
  assert.equal(new Date(fresh.resetAt + 28_800_000).toISOString().slice(11), "00:00:00.000Z");

  const credentials = { username: "quota-member", password: randomBytes(12).toString("base64url"), name: "额度测试" };
  assert.equal((await post(origin, "/api/applications", credentials)).status, 201);
  const { accounts } = await (await request(origin, "/api/admin/accounts", adminCookie)).json();
  const { id } = accounts.find(({ username }) => username === credentials.username);
  assert.equal((await post(origin, "/api/admin/accounts", { id, action: "approve" }, adminCookie)).status, 200);
  const newCookie = await signIn(origin, { ...credentials, id });
  const day = fresh.resetAt - 86_400_000;
  await d1(dir, state, `INSERT INTO daily_model_budget_calls (id, day_start, units) VALUES ('quota-fixture', ${day}, 299000000)`);
  assert.deepEqual(await readQuota(newCookie), await readQuota(cookie));
  const before = calls.length;
  const replies = await Promise.all([cookie, newCookie].map((session) =>
    post(origin, "/api/llm", { prompt: prompts.quotaBill }, session)));
  assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 429]);
  assert.match((await replies.find(({ ok }) => !ok).json()).error.code, /^daily_quota_(busy|exhausted)$/);
  assert.equal(calls.length, before + 1, "concurrent requests from distinct accounts can claim the remainder only once");
  assert.equal((await d1First(state, `SELECT SUM(units) AS total FROM daily_model_budget_calls WHERE day_start = ${day}`)).total,
    301_000_000, "use the existing pricing calculation once the provider returns usage");
  assert.equal((await readQuota(newCookie)).remainingPercent, 0);
  await expectLimit(await post(origin, "/api/llm", { prompt: prompts.quotaBill, stream: true }, newCookie));
  await expectLimit(await post(origin, "/api/probe", { message: prompts.success }, newCookie));
  await expectLimit(await post(origin, "/api/probe", { message: prompts.followUp, conversationId }, cookie));
  assert.equal((await request(origin, `/api/conversations?id=${conversationId}`, cookie)).status, 200);

  await d1(dir, state, previousDay);
  await d1(dir, state, `INSERT INTO daily_model_budget_calls (id, day_start, units) VALUES ('quota-probe', ${day}, 299000000)`);
  const interrupted = await readProbeStream(origin, newCookie, { message: prompts.success });
  assert.equal(interrupted.at(-1).error.code, "daily_quota_exhausted");
  assert.equal(calls.length, before + 2, "the next model step is blocked within an accepted probe turn");
  const { conversationId: interruptedId, runId } = interrupted[0];
  await expectLimit(await post(origin, "/api/probe", { conversationId: interruptedId, resume: { runId } }, newCookie));
  await d1(dir, state, previousDay);
  assert.equal((await readQuota(newCookie)).remainingPercent, 100);
  const resumed = await readProbeStream(origin, newCookie, { conversationId: interruptedId, resume: { runId } });
  assert.equal(resumed.at(-1).type, "run.end");
  console.log("PASS  新旧账号共享额度、并发原子预留、按价结算、两种模型入口拦截、跨日恢复探索");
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

async function readProbeStream(origin, cookie, input, onEvent) {
  return followProbe(origin, cookie, await post(origin, "/api/probe", input, cookie), onEvent, input.streamDetails);
}

async function followProbe(origin, cookie, response, onEvent, streamDetails) {
  const events = [];
  for (;;) {
    const slice = await readEvents(response, onEvent);
    events.push(...slice);
    const handoff = slice.at(-1);
    if (handoff?.type !== "run.handoff") return events;
    assert.equal(handoff.runId, slice[0].runId);
    assert.ok(events.filter(({ type }) => type === "run.handoff").length <= 40);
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
    assert.ok(input.messages.some(({ role, content }) => role === "system" &&
      content.startsWith("你是 PathLab 的探索搭档")));
    const toolNames = input.tools?.map((tool) => tool.function.name).sort();
    assert.deepEqual(toolNames, ["edit_experiences", "offer_continuation", "read_experiences", "search_zhihu"]);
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
    assert.equal(location.atlas.question, message);
    const started = events.find(({ type }) => type === "model.start");
    assert.ok(started.contextBytes.user > 0);
    assert.deepEqual(conversation.turns.at(-1).events.find(({ type }) => type === "model.start"), started);
    if (eventType === "tool.start") {
      assert.equal(conversation.experiences.questions.length, questions.length, "Writes committed before the stop stay saved");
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
  assert.equal(beforeStop.experiences.questions?.length ?? 0, 0);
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
  const explore = () => readProbe(origin, cookie, { mode: "experiences", message: prompts.followUp });
  const streams = await Promise.all([explore(), explore()]);
  assert.notEqual(streams[0][0].conversationId, streams[1][0].conversationId);
  const [first, second] = (await history()).sort((a, b) => a.atlas.slot - b.atlas.slot);
  assert.deepEqual([first.atlas, second.atlas], [
    { slot: 0, question: prompts.followUp }, { slot: 1, question: prompts.followUp },
  ]);
  assert.equal((await request(origin, "/api/conversations", cookie, "DELETE", { id: first.id })).status, 200);
  const [{ conversationId }] = await explore();
  const remaining = await history();
  assert.deepEqual(remaining.map(({ id }) => id).sort(), [second.id, conversationId].sort());
  assert.equal(remaining.find(({ id }) => id === second.id).atlas.slot, 1);
  assert.equal(remaining.find(({ id }) => id === conversationId).atlas.slot, 2);
  console.log("PASS  同时新建的探索获得不同地点，删除后其余地点保持原位");
}

async function checkStreaming(origin, cookie, calls) {
  const prompt = prompts.liveChunks;
  for (const modelId of ["deepseek", "spark"]) {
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

  const json = await post(origin, "/api/llm", { prompt: prompts.followUp, modelId: "spark" }, cookie);
  assert.equal(json.status, 200);
  assert.deepEqual(await json.json(), { model: "spark-x2.6", text: answers[prompts.followUp] });
  calls.length = 0;

  const broken = await readProbeStream(origin, cookie, { message: prompts.brokenStream, modelId: "spark" });
  assert.equal(broken.at(-1).type, "run.error");
  assert.equal(broken.at(-1).error.code, "upstream_response");
  assert.ok(!broken.some(({ type }) => type === "tool.start"));
  calls.length = 0;
  console.log("PASS  两家模型均在流结束前推送正文，且中断的工具调用不会执行");
}

async function main() {
  const buildDir = join(project, ".next");
  await mkdir(buildDir, { recursive: true });
  const dir = await mkdtemp(join(buildDir, "pathlab-smoke-"));
  const state = join(dir, ".d1");
  const calls = [];
  const searches = [];
  const resumeSearches = [];
  const mock = createModelMock(calls, searches, resumeSearches);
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
    const accountsReady = Promise.all(Array.from({ length: 7 }, () => accountFixture()));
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
    const [account, other, extra, stop, recovery, deletion, resume] = accounts;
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
    const verifyPersisted = await verifyExperiences({ origin, cookie, otherCookie: await signIn(origin, other),
      thoughtCookie: extraCookie, continuationCookie: stopCookie, seedLegacyShare,
      calls, searches, post, request, readProbeStream, followProbe, multi, streaming: deepseek, checkTrace, adminCookie,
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
      assert.equal(retriedDetail.conversation.experiences.questions.length, questions.length);
      checkTrace(retried, calls.splice(0));
      console.log("PASS  正文里的工具调用被拒绝后自动纠正重试，画布只保留正式写入");
    }

    if (multi) {
      const config = await request(origin, "/api/session", cookie);
      assert.equal(config.status, 200);
      const { modelCatalog } = await config.json();
      assert.equal(modelCatalog.defaultId, "deepseek");
      assert.equal(modelCatalog.models.find(({ id }) => id === "spark").name, "讯飞星火 X2.6");
      assert.doesNotMatch(JSON.stringify(modelCatalog), /pathlab-test-(?:spark|llm)/);
      const invalidModel = await post(origin, "/api/probe", { message: prompts.success, modelId: "unknown" }, extraCookie);
      assert.equal(invalidModel.status, 400);
      assert.equal((await invalidModel.json()).error.code, "invalid_model");
      const spark = await readProbe(origin, cookie, {
        message: prompts.success, modelId: "spark", reasoningLevel: "auto", conversationId: normal[0].conversationId,
      });
      assert.equal(calls.length, 2);
      assert.ok(calls.every(({ input }) => input.model === "spark-x2.6" && input.thinking.type === "auto"
        && !("max_completion_tokens" in input) && !("reasoning_effort" in input)));
      const prior = calls[0].input.messages.slice(1, -1);
      assert.deepEqual(prior.map(({ role }) => role), ["user", "assistant", "user", "assistant"]);
      assert.ok(prior.every((message) => !("reasoning_content" in message) && !("tool_calls" in message)));
      assert.equal(calls[1].input.messages.at(-2).content, "");
      assert.ok(calls[1].input.messages.at(-2).reasoning_content);
      checkTrace(spark, calls.splice(0));

      for (const format of ["JSON", "SSE"]) {
        const events = await readProbeStream(origin, extraCookie, { message: `测试星火业务错误 ${format}`, modelId: "spark" });
        const finish = events.find(({ type }) => type === "model.finish");
        assert.equal(finish.httpStatus, 200);
        assert.equal(finish.output.code, 101);
        assert.equal(events.at(-1).error.code, "spark_upstream");
      }
      console.log("PASS  多模型路由、各自 API Key、星火思考和工具、跨模型追问、业务错误轨迹");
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
        `UPDATE conversations SET lease_until = (CAST(strftime('%s','now') AS INTEGER) + 22) * 1000 WHERE id = '${id}'`),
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
    await checkDailyQuota({ origin, cookie: quotaCookie, dir, state, calls,
      adminCookie: quotaAdminCookie,
      conversationId: continued[0].conversationId });
    assert.equal((await request(origin, "/api/admin/diagnostics", quotaCookie)).status, 401);
    assert.equal((await post(origin, "/api/diagnostics", {
      code: "stream_closed", message: "连接已中断", conversationId: continued[0].conversationId,
      runId: "smoke-client-run", status: 200, elapsedMs: 1200, sinceLastReceivedMs: 300,
    }, quotaCookie)).status, 200);
    const { diagnostics } = await (await request(origin, "/api/admin/diagnostics", quotaAdminCookie)).json();
    assert.ok(diagnostics.some(({ source, code, runId }) => source === "client" && code === "stream_closed" && runId === "smoke-client-run"));
    assert.ok(diagnostics.some(({ source, code, d1Queries }) => source === "server" && code === "daily_quota_exhausted" && d1Queries > 0));
    console.log("PASS  轻量状态同步接口与服务端/浏览器断连诊断持久化、后台鉴权查询");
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
