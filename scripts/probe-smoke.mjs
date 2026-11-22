import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "../lib/server/passwords.cjs";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { setImmediate, setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { simulationResponse, verifyChoiceCounts, verifySimulation } from "./simulation-fixture.mjs";
import { recoveryResponse, verifyRecovery } from "./recovery-fixture.mjs";
import { resilienceResponse, verifyResilience } from "./resilience-fixture.mjs";
import { deletionResponse, verifyDeletion } from "./deletion-fixture.mjs";
import { experiencesResponse, experienceSearchItems, verifyExperiences } from "./experiences-fixture.mjs";

const project = fileURLToPath(new URL("../", import.meta.url));
const host = "127.0.0.1";
const testModel = "deepseek-flash";
const multi = process.argv.includes("--multi");
const deepseek = multi || process.argv.includes("--deepseek");
const simulation = process.argv.includes("--simulation");
const experiences = process.argv.includes("--experiences");
const prompts = {
  stopModel: "测试中止模型",
  stopSearch: "测试中止搜索",
  success: "测试校园二手交易想法",
  followUp: "继续说说如何验证迁移意愿",
  degraded: "测试自习室预约想法",
  repeatedSearch: "测试同一轮继续检索",
  research: "研究校内二手交易 App",
  researchFollowUp: "继续这份研究，怎么招募访谈对象？",
  rewrite: "推翻这张图，重做成访谈计划。",
  rawCanvasCall: "测试正文里的导图调用",
  partialCanvasCall: "测试截断的导图调用",
  liveChunks: "测试逐段回复",
  brokenStream: "测试流式工具参数中断",
};
const answers = {
  [prompts.success]: "材料支持群消息不易查找，迁移意愿仍需验证。",
  [prompts.followUp]: "先试用一份可搜索的商品清单，记录主动从清单发起的询价。",
  [prompts.degraded]: "站内未找到材料，全网搜索超时。预约需求仍需验证。",
  [prompts.repeatedSearch]: "已完成两批检索。",
  [prompts.research]: "已按你的回答更新导图。",
  [prompts.researchFollowUp]: "可以从本校的二手交易群招募买家和卖家。",
  [prompts.rewrite]: "已把导图重做成访谈计划。",
  [prompts.rawCanvasCall]: "已写入节点。",
  [prompts.partialCanvasCall]: "已重试并写入节点。",
  [prompts.liveChunks]: "第一段已经收到。第二段随后到达。",
};
const searchTools = ["search_web", "search_zhihu"];
const workspaceTools = ["ask_user_questions", "edit_canvas", "read_canvas", "rewrite_canvas"];
const questions = [
  { id: "direction", type: "single_choice", question: "想优先验证哪个问题？", options: ["商品难找", "交易缺少信任"] },
  { id: "audience", type: "multiple_choice", question: "想调查哪些人？", options: ["买家", "卖家", "群管理员"] },
  { id: "constraint", type: "text", question: "还有什么限制？" },
];

function toolCall(id, name, args) {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function searchCall(id, name, query) {
  return toolCall(id, name, { query });
}

function researchCalls(input, last) {
  const node = {
    op: "add_node", node_id: "searchability", parent_id: "index", perspective: "experience",
    title: "群里找货费时", body: "群消息难找，迁移意愿仍待验证。",
  };
  if (last.role === "user") return [searchCall("research-search", "search_zhihu", "校园二手 微信群")];
  if (last.tool_call_id === "research-search") {
    const { ref } = JSON.parse(last.content).items[0];
    assert.ok(ref, "A retrieved source must expose its ref to the model");
    return [toolCall("unverified-source", "edit_canvas", { ops: [
      { op: "unrecognized" },
      { ...node, source_ids: ["made-up-source", ref], extra: "应被忽略" },
    ] })];
  }
  if (last.tool_call_id === "unverified-source") {
    const { revision, warnings } = JSON.parse(last.content);
    assert.equal(revision, 1);
    assert.deepEqual(warnings.map(({ index, code }) => [index, code]),
      [[1, "invalid_canvas"], [2, "invalid_canvas"], [2, "invalid_source"]]);
    return [
      toolCall("write-evidence", "edit_canvas", { revision: 0, ops: [
        { op: "move_node", node_id: node.node_id, parent_id: node.parent_id },
        { op: "add_node", node_id: "index", parent_id: "root", title: "做一个可搜索清单", body: "试用清单\n清单便于搜索\n每周复查" },
        { op: "add_node", node_id: "empty", parent_id: "root", title: "待补约束" },
        { op: "add_node", node_id: "retire", parent_id: "root", title: "待清理的旧方向" },
        { op: "add_node", node_id: "keep", parent_id: "retire", title: "保留这个想法" },
        { op: "add_node", node_id: "discard", parent_id: "retire", title: "一同删除" },
        { op: "upsert_relation", relation_id: "evidence-direction", from: node.node_id, to: "index", kind: "解释需求",
          reason: "群消息下沉后难找，值得验证索引能否缩短找货时间。" },
        { op: "upsert_relation", relation_id: "old-link", from: "discard", to: "keep", kind: "启发", reason: "旧方向关联。" },
      ] }),
      toolCall("ask-direction", "ask_user_questions", { questions }),
      toolCall("stale-edit", "edit_canvas", { revision: 0, ops: [
        { op: "replace_lines", node_id: "index", start_line: 1, end_line: 1, text: "旧版本不会生效" },
      ] }),
    ];
  }
  if (last.tool_call_id === "stale-edit") {
    assert.equal(JSON.parse(last.content).error.code, "canvas_conflict");
    const { answers: { direction, audience, constraint } } = JSON.parse(input.messages.at(-2).content);
    assert.ok(input.messages[0].content.includes('"revision":2'));
    assert.ok(!input.messages[0].content.includes(node.body), "The current canvas body must stay out of the system prompt");
    const rename = { op: "update_node", node_id: "index", title: "先做本校试用清单" };
    const replace = (start_line, end_line, text) => ({ op: "replace_lines", node_id: "index", start_line, end_line, text });
    return [
      toolCall("canvas-index", "read_canvas", { offset: 2, limit: 1 }),
      toolCall("canvas-source", "read_canvas", { node_id: node.node_id }),
      toolCall("canvas-lines", "read_canvas", { node_id: "index", offset: 2, limit: 1 }),
      toolCall("missing-line", "edit_canvas", { revision: 2, ops: [rename, replace(5, 5, "清单支持筛选")] }),
      toolCall("invalid-move", "edit_canvas", { revision: 3, ops: [
        { op: "move_node", node_id: "index", parent_id: "searchability" },
      ] }),
      toolCall("invalid-link", "edit_canvas", { revision: 3, ops: [
        { op: "upsert_relation", relation_id: "bad-link", from: "index", to: "missing", kind: "支持", reason: "无效端点。" },
      ] }),
      toolCall("revise-canvas", "edit_canvas", { revision: 3, ops: [
        replace(2, 2, "清单支持筛选\n记录询价耗时"), replace(2, 3, "重叠的改动"),
        { op: "delete_lines", node_id: "index", start_line: 3, end_line: 3 },
        { op: "insert_lines", node_id: "index", after_line: 3, text: "周五复查" },
        { op: "insert_lines", node_id: "empty", after_line: 0, text: "  只访谈在校学生。\n" },
        { op: "add_node", node_id: "goal-usability", parent_id: "root", title: direction.custom, body: constraint },
        { op: "add_node", node_id: "compare-flow", parent_id: "index", title: "回放找货路径",
          body: `访谈${audience.choices.join("和")}。${audience.custom}` },
        { op: "delete_node", node_id: "retire" },
        { op: "move_node", node_id: "keep", parent_id: "root" },
      ] }),
    ];
  }
  return [];
}

function modelResponse(input, index) {
  const spark = input.model === "spark-x2.6";
  const last = input.messages.at(-1);
  const user = input.messages.findLast(({ role }) => role === "user").content;
  let calls = [];
  let rawCanvasCall;
  if (user === prompts.stopSearch && last.role === "user") {
    calls = [
      toolCall("keep-edit", "edit_canvas", { revision: 0, ops: [
        { op: "add_node", node_id: "kept", parent_id: "root", title: "已经写入" },
      ] }),
      searchCall("stop-search", "search_zhihu", prompts.stopSearch),
    ];
  } else if (user === prompts.brokenStream) {
    calls = [toolCall("unfinished-edit", "edit_canvas", { ops: [
      { op: "add_node", node_id: "unfinished", title: "中断的改动" },
    ] })];
  } else if (user === prompts.research || user.startsWith("我想做一个校内二手交易 App。")) {
    calls = researchCalls(input, last);
  } else if (user === prompts.researchFollowUp) {
    assert.ok(input.messages[0].content.includes('"focusNodeId":"searchability"'));
    assert.ok(input.messages.some(({ role, tool_call_id }) => role === "tool" && tool_call_id === "ask-direction"));
  } else if (user === prompts.rewrite && last.role === "user") {
    calls = [
      toolCall("invalid-rewrite", "rewrite_canvas", { revision: 4, title: "访谈计划",
        nodes: [{ id: "interview", parentId: "missing", title: "找学生访谈" }], relations: [] }),
      toolCall("rewrite-canvas", "rewrite_canvas", { revision: 4, title: "访谈计划",
        nodes: [{ id: "interview", parentId: "root", title: "找学生访谈" }], relations: [] }),
    ];
  } else if (last.role === "user" && [prompts.rawCanvasCall, prompts.partialCanvasCall].includes(user)) {
    const node = { op: "add_node", node_id: "recovered", title: "工具恢复", body: "节点正文" };
    if (input.messages[0].content.includes("上次回复里的导图调用没有提交")) {
      calls = [toolCall("reissued", "edit_canvas", { ops: node })];
    } else if (user === prompts.partialCanvasCall) {
      rawCanvasCall = '<｜DSML｜ calls>\n<｜DSML｜ invoke name="edit_canvas">';
    } else {
      rawCanvasCall = '<| | DSML | | calls>\n<｜DSML｜ invoke name="edit_canvas">\n' +
        `<｜DSML｜ parameter name="ops" string="false">${JSON.stringify([node])}</｜DSML｜ parameter>\n` +
        '</｜DSML｜ invoke>\n</｜DSML｜ calls>';
    }
  } else if (user === prompts.success && last.role === "user") {
    calls = [searchCall("call-zhihu", "search_zhihu", "校园二手 微信群")];
  } else if (user === prompts.degraded && last.role === "user") {
    calls = [searchCall("call-empty", "search_zhihu", "自习室预约空结果")];
  } else if (user === prompts.degraded && last.tool_call_id === "call-empty") {
    calls = [searchCall("call-timeout", "search_web", "自习室预约超时")];
  } else if (user === prompts.repeatedSearch && (last.role === "user" || last.tool_call_id === "search-5")) {
    const first = last.role === "user" ? 1 : 6;
    const count = last.role === "user" ? 5 : 12;
    calls = Array.from({ length: count }, (_, i) => {
      const number = first + i;
      return searchCall(`search-${number}`, "search_zhihu", `连续检索 ${number}`);
    });
  }
  const message = calls.length
    ? { role: "assistant", content: null, tool_calls: calls }
    : { role: "assistant", content: rawCanvasCall ?? answers[user] ??
      (user.startsWith("我想做一个校内二手交易 App。") ? answers[prompts.research] : "这是本地测试端点。") };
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
  const prompt = input.messages.at(-1).content;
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
      await Promise.race([once(response, "close"), delay(700, undefined, { ref: false })]);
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
    const tail = chars.join("");
    const parts = tail.includes("DSML") ? tail.match(/[^\r\n]{1,3}|[\r\n]/gu) : [tail];
    for (const content of parts ?? []) response.write(deltaFrame({ content }));
  }
  response.write(frame([{ index: 0, delta: {}, finish_reason }], spark ? undefined : { usage }));
  if (spark) response.write(frame([], { usage }));
  response.end("data: [DONE]\r\n\r\n");
}

function createModelMock(calls, searches) {
  let simulationTimeout = true;
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname.startsWith("/zhihu/")) {
        searches.push(url.pathname);
        assert.equal(request.headers.authorization, "Bearer pathlab-test-zhihu");
        const query = url.searchParams.get("Query");
        if (query === "测试中止搜索" || (query === "自习室预约超时" && url.pathname.endsWith("/global_search"))) return;
        if (query === "测试异地知乎超时" && simulationTimeout) {
          simulationTimeout = false;
          return;
        }
        const items = query === "卡片样例 异地工作" ? experienceSearchItems : query === "测试坏搜索结果" ? [{}, {
          Title: "容错来源一", ContentText: "容错来源里两个人轮流见面。", Url: "https://example.com/resilience-one",
        }, null, {
          Title: "容错来源二", ContentText: "容错来源里的另一段经历。", Url: "https://example.com/resilience-two",
        }] : query.startsWith("测试异地") ? [{
          ContentID: "fixture-long-distance", Title: "异地以后谁去见谁", AuthorName: "演示作者",
          ContentText: "原来两个人都想见面，却默认由同一个人坐车。", Url: "https://example.com/long-distance",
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
      const prompt = input.messages.at(-1).content;
      const simulated = experiencesResponse(input, calls.length, toolCall) ?? deletionResponse(input, calls.length, toolCall) ?? resilienceResponse(input, calls.length, toolCall) ?? recoveryResponse(input, calls.length, toolCall)
        ?? simulationResponse(input, calls.length, toolCall);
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
      const call = { input, output, holdStream: simulated?.holdStream, draftCheckpoint: simulated?.draftCheckpoint };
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
  const child = spawn(process.execPath, [wrangler, ...args], { cwd: dir, env: wranglerEnv, stdio: ["ignore", "inherit", "inherit"] });
  const [status] = await once(child, "exit");
  assert.equal(status, 0, "Wrangler failed: " + args.slice(0, 3).join(" "));
}

async function startApp(dir, state, bindings, port) {
  const app = spawn(process.execPath, [wrangler, "pages", "dev", "out", "--ip", host, "--port", String(port),
    "--persist-to", state, "--show-interactive-dev-session=false",
    ...Object.entries(bindings).flatMap(([key, value]) => ["--binding", `${key}=${value}`])],
  { cwd: dir, env: wranglerEnv, stdio: "inherit" });
  try {
    for (let attempt = 0; attempt < 150; attempt++) {
      if (app.exitCode !== null) throw new Error("Pages runtime exited before startup");
      const ready = await fetch(`http://${host}:${port}/api/session`, { signal: AbortSignal.timeout(800) })
        .then((response) => response.status === 401, () => false);
      if (ready) return app;
      await delay(200);
    }
    throw new Error("Pages runtime startup timed out");
  } catch (error) {
    await stopApp(app);
    throw error;
  }
}

async function stopApp(app) {
  if (!app?.pid || app.exitCode !== null || app.signalCode !== null) return;
  const exited = once(app, "exit");
  if (process.platform === "win32") {
    const cleanup = spawn("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" });
    await once(cleanup, "exit");
  } else app.kill();
  await exited;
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
    ZHIHU_ACCESS_SECRET: "pathlab-test-zhihu",
    ZHIHU_BASE_URL: `http://${host}:${modelPort}/zhihu/`,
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
  assert.equal((await decide(member.id, "disable")).status, 200);
  assert.equal((await request(origin, "/api/conversations", approved)).status, 401);
  assert.equal((await post(origin, "/api/probe", { message: "停用后无法发起" }, approved)).status, 401);
  const disabled = await post(origin, "/api/session", credentials);
  assert.equal((await disabled.json()).error.code, "account_disabled");

  const rejected = { ...credentials, username: "rejected-member" };
  assert.equal((await apply("未通过成员", rejected)).status, 201);
  const application = (await list()).find(({ username }) => username === rejected.username);
  assert.equal((await decide(application.id, "reject")).status, 200);
  assert.equal((await (await post(origin, "/api/session", rejected)).json()).error.code, "account_rejected");
  console.log("PASS  网页申请、账号唯一性、管理员权限、通过与拒绝、停用撤销会话");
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

async function checkAccountRecovery({ origin, account, other, cookie, restart, dir, state }) {
  const operationId = randomUUID();
  const body = { mode: "simulation", message: "我想先知道下一步。", operationId };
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
  assert.deepEqual((await (await request(origin, "/api/conversations", otherCookie)).json()).conversations, []);

  const replacement = randomBytes(32).toString("base64url");
  const hash = await hashPassword(replacement);
  await cli(dir, ["d1", "execute", "pathlab", "--local", "--persist-to", state, "--command",
    `UPDATE accounts SET password_hash = '${hash}', session_version = session_version + 1 WHERE id = '${account.id}'`]);
  await restart();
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
  console.log("PASS  未消费流的结果恢复、账号隔离、密码重置、跨重启历史、删除版本与去重");
  return replacement;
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
  return readEvents(await post(origin, "/api/probe", input, cookie), onEvent);
}

async function readProbe(origin, cookie, input, onEvent) {
  const events = await readProbeStream(origin, cookie, input, onEvent);
  assert.equal(events[0]?.type, "run.start");
  assert.ok(events[0].conversationId);
  assert.equal(events.at(-1)?.type, "run.end", JSON.stringify(events.at(-1)));
  assert.equal(events.filter(({ type }) => type === "assistant.delta").map(({ text }) => text).join(""), answers[input.message]);
  return events;
}

function checkTrace(events, calls, experienceMode = false) {
  const requests = events.filter(({ type }) => type === "model.start");
  assert.equal(requests.length, calls.length);
  requests.forEach(({ id, input, contextBytes }, index) => {
    const actual = calls[index];
    assert.deepEqual(input, actual.input, "Inspector model input must equal mock model's actual request");
    const jsonBytes = (value) => Buffer.byteLength(JSON.stringify(value));
    if (experienceMode) assert.ok(contextBytes.workbench > 0);
    else assert.equal(contextBytes.workbench, 0);
    assert.equal(Object.values(contextBytes).reduce((sum, bytes) => sum + bytes, 0),
      input.messages.reduce((sum, message) => sum + jsonBytes(message), jsonBytes(input.tools)));
    assert.ok(input.messages.some(({ role, content }) => role === "system" &&
      content.startsWith(experienceMode ? "你是 PathLab 的探索搭档" : "你是 PathLab 的研究搭档")));
    const toolNames = input.tools?.map((tool) => tool.function.name).sort();
    assert.deepEqual(toolNames, experienceMode ? ["edit_experiences", "offer_continuation", "read_experiences", "search_zhihu"] : [...searchTools, ...workspaceTools].sort());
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

async function checkResearch(origin, cookie, otherCookie, calls) {
  const history = "/api/conversations";
  const beforeAnswer = await readProbeStream(origin, cookie, {
    message: prompts.research,
    ...(deepseek && { reasoningLevel: "high" }),
  });
  const conversationId = beforeAnswer[0].conversationId;
  const waiting = beforeAnswer.at(-1);
  const questionTool = beforeAnswer.find(({ type, name }) => type === "tool.start" && name === "ask_user_questions");
  assert.equal(beforeAnswer[0].type, "run.start");
  assert.equal(waiting.type, "run.waiting", JSON.stringify(waiting));
  assert.deepEqual(waiting.questions, questions);
  assert.ok(waiting.id);
  assert.ok(questionTool, "The pending prompt must have an originating tool call");
  assert.equal(beforeAnswer.some(({ type, id }) => type === "tool.finish" && id === questionTool.id), false);
  assert.equal(beforeAnswer.some(({ type, callId }) => type === "tool.start" && callId === "stale-edit"), false);
  assert.equal(calls.length, 3, "Agent must pause before its next model call");

  const saved = beforeAnswer.filter(({ type }) => type === "canvas.update");
  assert.equal(saved.length, 2, "Valid edits should be saved even when other operations or citations fail");
  assert.equal(saved[0].canvas.nodes[0].parentId, "root");
  const initialCanvas = saved[1].canvas;
  assert.equal(initialCanvas.idea, prompts.research);
  assert.equal(initialCanvas.revision, 2);
  assert.equal(initialCanvas.nodes.length, 6);
  const [block] = initialCanvas.nodes;
  assert.equal(waiting.nodeId, "root");
  assert.equal(block.parentId, "index");
  assert.deepEqual(initialCanvas.relations.map(({ from, to, kind }) => [from, to, kind]),
    [["searchability", "index", "解释需求"], ["discard", "keep", "启发"]]);
  assert.equal(block.id, "searchability");
  assert.equal(block.sources[0].url, "https://example.com/fixture-zhihu-1");
  assert.equal(block.sources[0].title, "群消息怎样才能更容易找到？");
  assert.equal(block.sources[0].scope, "zhihu");

  const detailPath = `${history}?id=${encodeURIComponent(conversationId)}`;
  const listed = await request(origin, history, cookie);
  assert.equal(listed.status, 200);
  const summary = (await listed.json()).conversations.find(({ id }) => id === conversationId);
  assert.equal(summary?.status, "waiting");

  const reopened = await request(origin, detailPath, cookie);
  assert.equal(reopened.status, 200);
  const { conversation } = await reopened.json();
  assert.deepEqual(conversation.modelSelection, {
    modelId: multi ? "deepseek" : "legacy", reasoningLevel: deepseek ? "high" : null,
  });
  assert.deepEqual(conversation.canvas, initialCanvas);
  assert.deepEqual(conversation.turns[0].events.at(-1), waiting);
  assert.equal((await request(origin, detailPath, otherCookie)).status, 404);
  const foreignList = await request(origin, history, otherCookie);
  assert.equal(foreignList.status, 200);
  assert.ok(!(await foreignList.json()).conversations.some(({ id }) => id === conversationId));

  const reply = {
    conversationId, questionId: waiting.id,
    answers: {
      direction: { choices: [], custom: "只验证二手教材好不好找" },
      audience: { choices: ["买家", "卖家"], custom: "也问问旧书摊主" },
      constraint: "只调查本校学生。",
    },
  };
  assert.equal((await post(origin, "/api/probe", reply, otherCookie)).status, 404);
  assert.equal((await post(origin, "/api/probe", { ...reply, questionId: "stale-question" }, cookie)).status, 409);
  assert.equal((await post(origin, "/api/probe", {
    ...reply, answers: { ...reply.answers, direction: 42 },
  }, cookie)).status, 400);
  assert.equal(calls.length, 3, "Rejected replies must leave the run paused");

  const afterAnswer = await readProbeStream(origin, cookie, reply);
  assert.equal(afterAnswer.at(-1).type, "run.end", JSON.stringify(afterAnswer.at(-1)));
  assert.equal(calls.length, 5);
  const resumed = calls[3].input;
  assert.deepEqual(resumed.messages.filter(({ role }) => role === "user").map(({ content }) => content), [prompts.research]);
  assert.deepEqual(resumed.messages.slice(-3).map(({ role, tool_call_id }) => [role, tool_call_id]),
    [["tool", "write-evidence"], ["tool", questionTool.callId], ["tool", "stale-edit"]]);
  assert.deepEqual(JSON.parse(resumed.messages.at(-2).content), { questions, answers: reply.answers });
  if (deepseek) assert.equal(resumed.reasoning_effort, "high");
  checkTrace([...beforeAnswer, ...afterAnswer], calls.splice(0));
  assert.equal(afterAnswer.filter(({ type }) => type === "assistant.delta").map(({ text }) => text).join(""), answers[prompts.research]);
  const revisions = afterAnswer.filter(({ type }) => type === "canvas.update");
  assert.equal(revisions.length, 2, "A failed line edit should leave the other changes in the batch saved");
  assert.equal(revisions[0].canvas.nodes.find(({ id }) => id === "index").title, "先做本校试用清单");
  const updated = revisions[1].canvas;
  const result = (callId) => {
    const { id } = afterAnswer.find((event) => event.type === "tool.start" && event.callId === callId);
    return afterAnswer.find((event) => event.type === "tool.finish" && event.id === id);
  };
  assert.equal(result("canvas-index").output.outline, "│  └─ [searchability] 群里找货费时");
  assert.equal(result("canvas-index").output.next_offset, 3);
  assert.match(result("canvas-source").output.sources[0].ref, /^source_/);
  assert.equal(result("canvas-source").output.relations[0].id, "evidence-direction");
  assert.equal(result("canvas-lines").output.body, "2  清单便于搜索");
  assert.equal(result("canvas-lines").output.next_offset, 3);
  const [missingLine] = result("missing-line").output.warnings;
  assert.equal(missingLine.index, 2);
  assert.match(missingLine.message, /start_line.*1–3/);
  assert.equal(result("revise-canvas").output.warnings[0].code, "canvas_line_overlap");
  assert.match(result("invalid-move").error.message, /形成循环/);
  assert.match(result("invalid-link").error.message, /bad-link（index → missing）/);
  assert.equal(updated.revision, 4);
  assert.deepEqual(updated.nodes[0], block);
  assert.equal(updated.nodes.find(({ id }) => id === "index").title, "先做本校试用清单");
  assert.equal(updated.nodes.find(({ id }) => id === "index").body, "试用清单\n清单支持筛选\n记录询价耗时\n周五复查");
  assert.equal(updated.nodes.find(({ id }) => id === "empty").body, "  只访谈在校学生。\n");
  assert.equal(updated.nodes.find(({ id }) => id === "keep").parentId, "root");
  assert.ok(updated.nodes.every(({ id }) => id !== "retire" && id !== "discard"));
  assert.deepEqual(updated.relations.map(({ id }) => id), ["evidence-direction"]);
  assert.ok(updated.nodes.some(({ title }) => title === reply.answers.direction.custom));
  assert.ok(updated.nodes.some(({ body }) => body.includes(reply.answers.audience.custom)));
  assert.equal((await post(origin, "/api/probe", reply, cookie)).status, 409);

  const title = "校园二手 · 检索研究";
  assert.equal((await request(origin, history, otherCookie, "PATCH", { id: conversationId, title })).status, 404);
  assert.equal((await request(origin, history, otherCookie, "DELETE", { id: conversationId })).status, 404);
  const renamed = await request(origin, history, cookie, "PATCH", { id: conversationId, title });
  assert.ok(renamed.ok, await renamed.text());
  const afterRename = await request(origin, detailPath, cookie);
  assert.equal(afterRename.status, 200);
  const { conversation: research } = await afterRename.json();
  assert.deepEqual(research.modelSelection, conversation.modelSelection, "Answering keeps the original settings");
  assert.equal(research.title, title);
  assert.equal(research.status, "ready");
  assert.deepEqual(research.canvas, updated);
  assert.equal(research.turns.length, 1, "A reply to a tool must stay within its original turn");
  assert.equal(research.turns[0].events.at(-1).type, "run.end");

  assert.equal((await post(origin, "/api/probe", {
    conversationId: research.id, message: prompts.researchFollowUp, nodeId: "unknown",
  }, cookie)).status, 400);
  const followedUp = await readProbe(origin, cookie, {
    conversationId: research.id, message: prompts.researchFollowUp, nodeId: "searchability",
  });
  checkTrace(followedUp, calls.splice(0));
  const afterFollowUp = await request(origin, detailPath, cookie);
  assert.equal(afterFollowUp.status, 200);
  assert.deepEqual((await afterFollowUp.json()).conversation.turns.map(({ message }) => message),
    [prompts.research, prompts.researchFollowUp]);

  const rewritten = await readProbe(origin, cookie, { conversationId, message: prompts.rewrite });
  checkTrace(rewritten, calls.splice(0));
  const rewrittenCanvases = rewritten.filter(({ type }) => type === "canvas.update");
  assert.equal(rewritten.filter(({ type, error }) => type === "tool.finish" && error?.code === "invalid_canvas").length, 1);
  assert.equal(rewrittenCanvases.length, 1, "Only a valid rewrite may replace the canvas");
  const { canvas: rewrittenCanvas } = rewrittenCanvases[0];
  assert.equal(rewrittenCanvas.revision, 5);
  assert.equal(rewrittenCanvas.idea, "访谈计划");
  assert.deepEqual(rewrittenCanvas.nodes.map(({ id }) => id), ["interview"]);
  assert.deepEqual(rewrittenCanvas.relations, []);
  const afterRewrite = await request(origin, detailPath, cookie);
  assert.deepEqual((await afterRewrite.json()).conversation.canvas, rewrittenCanvas);

  const removed = await request(origin, history, cookie, "DELETE", { id: conversationId });
  assert.ok(removed.ok, await removed.text());
  assert.equal((await request(origin, detailPath, cookie)).status, 404);
  const remaining = await request(origin, history, cookie);
  assert.equal(remaining.status, 200);
  assert.ok(!(await remaining.json()).conversations.some(({ id }) => id === conversationId));
  console.log("PASS  自由分支、同枝连线、分页读图、按行批量编辑、跳过无效改动与整图重写");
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
    const started = events.find(({ type }) => type === "model.start");
    assert.ok(started.contextBytes.user > 0);
    assert.deepEqual(conversation.turns.at(-1).events.find(({ type }) => type === "model.start"), started);
    if (eventType === "tool.start") assert.equal(conversation.canvas.nodes[0].id, "kept");
    calls.length = 0;
    await readProbe(origin, cookie, { message: prompts.followUp, conversationId: target.conversationId });
    const nextMessages = calls[0].input.messages;
    assert.equal(nextMessages[1].content, message, "The next turn must retain the stopped user input");
    assert.ok(nextMessages.some(({ content }) => content?.includes("上轮运行未完成")));
    assert.equal(nextMessages.at(-1).content, prompts.followUp);
    calls.length = 0;
  }
  console.log("PASS  停止模型与搜索、保留已提交的导图改动，并立即允许发送新一轮");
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
  assert.ok(!broken.some(({ type }) => type === "tool.start" || type === "canvas.update"));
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
  const mock = createModelMock(calls, searches);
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
    const accounts = await Promise.all(Array.from({ length: 7 }, () => accountFixture()));
    const [account, other, extra, research, stop, resilience, deletion] = accounts;
    const seed = accounts.map(({ id, username, hash }, index) =>
      `INSERT INTO accounts (id, username, name, password_hash, status, created_at)
       VALUES ('${id}', '${username}', 'Fixture ${index + 1}', '${hash}', 'active', ${Date.now()});`).join("\n");
    await writeFile(join(dir, "accounts.sql"), seed);
    await cli(dir, ["d1", "migrations", "apply", "pathlab", "--local", "--persist-to", state]);
    await cli(dir, ["d1", "execute", "pathlab", "--local", "--persist-to", state, "--file", "accounts.sql"]);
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
    await restart();
    const unauthorized = await post(origin, "/api/probe", { message: prompts.success });
    assert.equal(unauthorized.status, 401);
    const cookie = await signIn(origin, account);
    if (experiences) {
      const oldKey = bindings.ADMIN_ACCESS_KEY;
      const adminCookie = await signInAdmin(origin, oldKey);
      await checkApproval(origin, adminCookie, cookie);
      await checkLoginCooldown({ origin, account, expireCooldown: () => cli(dir,
        ["d1", "execute", "pathlab", "--local", "--persist-to", state, "--command",
          `UPDATE login_cooldowns SET retry_at = 0 WHERE username = '${account.username}'`]),
      });
      await verifyExperiences({ origin, cookie, otherCookie: await signIn(origin, other), calls, searches, post, request, readEvents,
        multi, streaming: deepseek, restart, checkTrace, adminCookie });
      bindings.ADMIN_ACCESS_KEY = randomBytes(32).toString("base64url");
      await restart();
      assert.equal((await request(origin, "/api/admin/usage", adminCookie)).status, 401);
      assert.equal((await post(origin, "/api/admin/session", { key: oldKey })).status, 401);
      assert.equal((await request(origin, "/api/session", cookie)).status, 200);
      await signInAdmin(origin, bindings.ADMIN_ACCESS_KEY);
      console.log("PASS  后台密钥登录、独立会话与密钥轮换");
      if (process.argv.includes("--serve")) {
        console.log(`模拟演示地址 ${origin}，临时账号 ${account.username}，密码 ${account.password}`);
        console.log(`临时后台地址 ${origin}/admin，密钥 ${bindings.ADMIN_ACCESS_KEY}`);
        await once(process, "SIGINT");
      }
      return;
    }
    if (simulation) {
      await verifySimulation({ origin, cookie, calls, post, request, readEvents, readProbeStream, multi, restart });
      await verifyChoiceCounts({ origin, cookie: await signIn(origin, research), request, readEvents, post, readProbeStream });
      await verifyResilience({ origin, cookie: await signIn(origin, resilience), post, request, readEvents, readProbeStream, multi });
      await verifyDeletion({ origin, cookie: await signIn(origin, deletion), otherCookie: await signIn(origin, other),
        post, request, readEvents, readProbeStream, calls,
        initialize: (id) => cli(dir, ["d1", "execute", "pathlab", "--local", "--persist-to", state, "--command",
          `INSERT INTO conversations (id, owner, title, updated_at, active_run, lease_until) VALUES ('${id}', '${deletion.id}', 'Initializing', ${Date.now()}, '${randomUUID()}', ${Date.now() + 240000})`]),
      });
      await verifyRecovery({ origin, cookie: await signIn(origin, extra), calls, post, request, readEvents, readProbeStream, multi, restart,
        shortenLease: (id) => cli(dir, ["d1", "execute", "pathlab", "--local", "--persist-to", state, "--command",
          `UPDATE conversations SET lease_until = (CAST(strftime('%s','now') AS INTEGER) + 5) * 1000 WHERE id = '${id}'`]),
        expire: (id) => cli(dir, ["d1", "execute", "pathlab", "--local", "--persist-to", state, "--command",
          `UPDATE conversations SET lease_until = 1 WHERE id = '${id}'`]),
      });
      await checkStop(origin, await signIn(origin, stop), await signIn(origin, other), calls);
      const servePassword = await checkAccountRecovery({ origin, account, other, cookie, restart, dir, state });
      if (process.argv.includes("--serve")) {
        console.log(`模拟演示地址 ${origin}，临时账号 ${account.username}，密码 ${servePassword}`);
        await once(process, "SIGINT");
      }
      return;
    }

    const invalid = await post(origin, "/api/probe", { message: prompts.success, reasoningLevel: "unsupported" }, cookie);
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, "invalid_reasoning");
    assert.equal(calls.length, 0);

    const normal = await readProbe(origin, cookie, {
      message: prompts.success,
      ...(deepseek && { reasoningLevel: "high" }),
    });
    const firstHistory = calls.map(({ output }) => output.choices[0].message.reasoning_content);
    if (deepseek) {
      assert.ok(calls.every(({ input }) => input.reasoning_effort === "high" && input.max_tokens === 8192));
      assert.equal(calls[1].input.messages.find(({ role }) => role === "assistant").reasoning_content, firstHistory[0]);
      assert.ok(normal.filter(({ type }) => type === "model.start").every(({ reasoning }) => reasoning.id === "high"));
    } else {
      assert.ok(calls.every(({ input }) => !("reasoning_effort" in input) && input.max_completion_tokens === 2048));
    }
    checkTrace(normal, calls.splice(0));
    const tool = normal.find(({ type }) => type === "tool.start");
    assert.equal(tool?.name, "search_zhihu");
    assert.deepEqual(tool.input, { query: "校园二手 微信群" });
    const result = normal.find(({ type, id }) => type === "tool.finish" && id === tool.id);
    assert.equal(result?.output?.items?.[0]?.id, "fixture-zhihu-1");
    console.log("PASS  工具成功；检查器的模型输入和响应与模拟端点一致");

    const continued = await readProbe(origin, cookie, {
      message: prompts.followUp,
      conversationId: normal[0].conversationId,
      ...(deepseek && { reasoningLevel: "max" }),
    });
    assert.equal(continued[0].conversationId, normal[0].conversationId);
    assert.deepEqual(
      calls[0].input.messages.filter(({ role }) => role === "user").map(({ content }) => content),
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
    checkTrace(continued, calls.splice(0));
    console.log("PASS  追问沿用先前会话；其他登录会话无法访问");

    let sawPendingTimeout = false;
    const degraded = await readProbe(origin, cookie, { message: prompts.degraded }, (event) => {
      if (event.type === "tool.start" && event.name === "search_web") {
        assert.equal(calls.length, 2, "New tool call should arrive before the final model call");
        sawPendingTimeout = true;
      }
    });
    assert.ok(sawPendingTimeout);
    checkTrace(degraded, calls.splice(0));
    const tools = degraded.filter(({ type }) => type === "tool.start");
    assert.deepEqual(tools.map(({ name, input }) => [name, input.query]), [
      ["search_zhihu", "自习室预约空结果"], ["search_web", "自习室预约超时"],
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
      for (const [reasoningLevel, effort, tokens] of [["off", "none", 2048], ["low", "low", 8192], [undefined, "high", 8192]]) {
        const events = await readProbe(origin, otherCookie, { message: prompts.followUp, reasoningLevel });
        assert.equal(calls[0].input.reasoning_effort, effort);
        assert.equal("reasoning_effort" in calls[0].input, effort !== undefined);
        assert.equal(calls[0].input.max_tokens, tokens);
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

      const recovered = await readProbe(origin, otherCookie, { message: prompts.rawCanvasCall });
      assert.equal(calls.length, 2);
      assert.deepEqual(recovered.find(({ type }) => type === "model.finish").output, calls[0].output);
      const tool = recovered.find(({ type }) => type === "tool.start");
      const [assistantRequest, toolResponse] = calls[1].input.messages.slice(-2);
      assert.equal(tool.name, "edit_canvas");
      assert.equal(assistantRequest.content, null);
      assert.equal(assistantRequest.tool_calls[0].id, tool.callId);
      assert.equal(toolResponse.tool_call_id, tool.callId);
      assert.equal(recovered.find(({ type }) => type === "canvas.update").canvas.nodes[0].id, "recovered");
      calls.splice(0);

      const retried = await readProbe(origin, otherCookie, { message: prompts.partialCanvasCall });
      assert.equal(calls.length, 3);
      assert.equal(retried.find(({ type }) => type === "model.finish").error.code, "llm_tool_format");
      assert.equal(retried.filter(({ type }) => type === "tool.start").length, 1);
      assert.equal(retried.find(({ type }) => type === "canvas.update").canvas.nodes[0].id, "recovered");
      checkTrace(retried, calls.splice(0));
      console.log("PASS  正文中的完整导图调用可恢复，截断的调用可重试");
    }

    if (multi) {
      const config = await request(origin, "/api/session", cookie);
      assert.equal(config.status, 200);
      const { modelCatalog } = await config.json();
      assert.equal(modelCatalog.defaultId, "deepseek");
      assert.equal(modelCatalog.models.find(({ id }) => id === "spark").name, "讯飞星火 X2.6");
      assert.doesNotMatch(JSON.stringify(modelCatalog), /pathlab-test-(?:spark|llm)/);
      const extraCookie = await signIn(origin, extra);
      const invalidModel = await post(origin, "/api/probe", { message: prompts.success, modelId: "unknown" }, extraCookie);
      assert.equal(invalidModel.status, 400);
      assert.equal((await invalidModel.json()).error.code, "invalid_model");
      const spark = await readProbe(origin, cookie, {
        message: prompts.success, modelId: "spark", reasoningLevel: "auto", conversationId: normal[0].conversationId,
      });
      assert.equal(calls.length, 2);
      assert.ok(calls.every(({ input }) => input.model === "spark-x2.6" && input.thinking.type === "auto"
        && input.max_completion_tokens === 8192 && !("reasoning_effort" in input)));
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

    const researchCookie = await signIn(origin, research);
    await checkResearch(origin, researchCookie, otherCookie, calls);
    const stopCookie = await signIn(origin, stop);
    await checkStop(origin, stopCookie, otherCookie, calls);

    if (process.argv.includes("--serve")) {
      console.log(`模拟演示地址 ${origin}，临时账号 ${account.username}，密码 ${account.password}`);
      await once(process, "SIGINT");
    }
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
