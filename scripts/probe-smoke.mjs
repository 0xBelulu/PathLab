import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../", import.meta.url));
const host = "127.0.0.1";
const testModel = "ideaprobe-fixture";
const multi = process.argv.includes("--multi");
const deepseek = multi || process.argv.includes("--deepseek");
const prompts = {
  success: "测试校园二手交易想法",
  followUp: "继续说说如何验证迁移意愿",
  degraded: "测试自习室预约想法",
  budget: "测试并行检索与预算",
  research: "研究校内二手交易 App",
  researchFollowUp: "继续这份研究，怎么招募访谈对象？",
};
const answers = {
  [prompts.success]: "材料支持群消息不易查找，迁移意愿仍需验证。",
  [prompts.followUp]: "先试用一份可搜索的商品清单，记录主动从清单发起的询价。",
  [prompts.degraded]: "站内未找到材料，全网搜索超时。预约需求仍需验证。",
  [prompts.budget]: "已经用完搜索预算，现有材料不足。",
  [prompts.research]: "已按你的回答更新导图。",
  [prompts.researchFollowUp]: "可以从本校的二手交易群招募买家和卖家。",
};
const searchTools = ["search_web", "search_zhihu"];
const workspaceTools = ["ask_user_questions", "edit_canvas"];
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
    id: "searchability", parentId: "precedents", perspective: "experience",
    title: "群里找货费时", body: "群消息难找，迁移意愿仍待验证。",
  };
  if (last.role === "user") return [searchCall("research-search", "search_zhihu", "校园二手 微信群")];
  if (last.tool_call_id === "research-search") {
    const { ref } = JSON.parse(last.content).items[0];
    assert.ok(ref, "A retrieved source must expose its ref to the model");
    return [toolCall("unverified-source", "edit_canvas", { revision: 0, nodes: [
      { id: "temporary", parentId: "goal", title: "必须一起回滚" }, { ...node, sourceIds: ["made-up-source"] },
    ] })];
  }
  const search = input.messages.findLast(({ tool_call_id }) => tool_call_id === "research-search");
  const { ref } = JSON.parse(search.content).items[0];
  if (last.tool_call_id === "unverified-source") {
    assert.equal(JSON.parse(last.content).error.code, "invalid_source");
    return [
      toolCall("write-evidence", "edit_canvas", { revision: 0, nodes: [
        { ...node, sourceIds: [ref] },
        { id: "index", parentId: "directions", title: "做一个可搜索清单" },
      ], relations: [{ id: "evidence-direction", from: node.id, to: "index", kind: "inspires",
        reason: "群消息下沉后难找，值得验证索引能否缩短找货时间。" }] }),
      toolCall("ask-direction", "ask_user_questions", { questions, nodeId: "goal" }),
      toolCall("stale-edit", "edit_canvas", { revision: 0, nodes: [{ id: "index", title: "旧版本不会生效" }] }),
    ];
  }
  if (last.tool_call_id === "stale-edit") {
    assert.equal(JSON.parse(last.content).error.code, "canvas_conflict");
    const { answers: { direction, audience, constraint } } = JSON.parse(input.messages.at(-2).content);
    assert.ok(input.messages[0].content.includes(node.body), "Resuming must include the current canvas");
    return [toolCall("revise-canvas", "edit_canvas", { revision: 1, nodes: [
      { id: "goal-usability", parentId: "goal", title: direction.custom, body: constraint },
      { id: "index", title: "先做本校试用清单" },
      { id: "compare-flow", parentId: "validation", title: "回放找货路径",
        body: `访谈${audience.choices.join("和")}。${audience.custom}` },
    ] })];
  }
  return [];
}

function modelResponse(input, index) {
  const spark = input.model === "spark-x2.6";
  const last = input.messages.at(-1);
  const user = input.messages.findLast(({ role }) => role === "user").content;
  let calls = [];
  if (user === prompts.research || user.startsWith("我想做一个校内二手交易 App。")) {
    calls = researchCalls(input, last);
  } else if (user === prompts.researchFollowUp) {
    assert.ok(input.messages[0].content.includes("只验证二手教材好不好找"));
    assert.ok(input.messages[0].content.includes('"focusNodeId":"searchability"'));
    assert.ok(input.messages.some(({ role, tool_call_id }) => role === "tool" && tool_call_id === "ask-direction"));
  } else if (user === prompts.success && last.role === "user") {
    calls = [searchCall("call-zhihu", "search_zhihu", "校园二手 微信群")];
  } else if (user === prompts.degraded && last.role === "user") {
    calls = [searchCall("call-empty", "search_zhihu", "自习室预约空结果")];
  } else if (user === prompts.degraded && last.tool_call_id === "call-empty") {
    calls = [searchCall("call-timeout", "search_web", "自习室预约超时")];
  } else if (user === prompts.budget && last.role === "user") {
    calls = [1, 2, 3, 4, 5].map((index) => searchCall(`call-${index}`, "search_zhihu", `预算测试 ${index}`));
  }
  const message = calls.length
    ? { role: "assistant", content: null, tool_calls: calls }
    : { role: "assistant", content: answers[user] ??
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

function createModelMock(calls) {
  return createServer(async (request, response) => {
    try {
      let body = "";
      for await (const chunk of request.setEncoding("utf8")) body += chunk;
      const input = JSON.parse(body);
      const spark = input.model === "spark-x2.6";
      assert.equal(request.url, spark ? "/v2/chat/completions" : "/v1/chat/completions");
      assert.equal(request.headers.authorization, spark ? "Bearer ideaprobe-test-spark" : "Bearer ideaprobe-test-llm");
      if (spark && input.messages.at(-1).content === "测试星火业务错误") {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ code: 101, message: "Fixture rejection" }));
        return;
      }
      const output = modelResponse(input, calls.length);
      calls.push({ input, output });
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(output));
    } catch (error) {
      response.writeHead(500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: { message: error.message } }));
    }
  });
}

async function startApp(dir, modelPort, code) {
  await Promise.all(["app", "lib", "package.json", "tsconfig.json"].map(
    (entry) => cp(join(project, entry), join(dir, entry), { recursive: true }),
  ));
  await writeFile(join(dir, "test-server.cjs"), `
    const { createServer } = require("node:http");
    const next = require("next");
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.origin !== "https://developer.zhihu.com" || !url.pathname.startsWith("/api/v1/content/")) {
        if (url.hostname !== "127.0.0.1") throw new Error("External fetch blocked in probe smoke test");
        return realFetch(input, init);
      }
      if (init.headers.Authorization !== "Bearer ideaprobe-test-zhihu") throw new Error("Unexpected test credential");
      const query = url.searchParams.get("Query");
      if (query === "自习室预约超时" && url.pathname.endsWith("/global_search")) {
        // Reject on the Zhihu adapter's own timeout.
        return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }));
      }
      if (!url.pathname.endsWith("/zhihu_search")) return Response.json({ Code: 404 });
      const Items = query === "校园二手 微信群" ? [{
        ContentID: "fixture-zhihu-1",
        Title: "群消息怎样才能更容易找到？",
        ContentText: "群消息难找，不能据此判断是否会迁移。",
        Url: "https://example.com/fixture-zhihu-1",
      }] : [];
      return Response.json({ Code: 0, Data: { Items, HasMore: false } });
    };
    const server = createServer();
    server.listen(0, "127.0.0.1", async () => {
      try {
        const port = server.address().port;
        const app = next({ dev: true, webpack: true, dir: process.cwd(), hostname: "127.0.0.1", port });
        await app.prepare();
        server.on("request", app.getRequestHandler());
        process.send(port);
      } catch (error) {
        console.error(error);
        process.exitCode = 1;
        server.close();
      }
    });
  `);
  return spawn(process.execPath, ["test-server.cjs"], {
    cwd: dir,
    env: {
      ...process.env,
      NODE_OPTIONS: "",
      NODE_ENV: "development",
      NEXT_TELEMETRY_DISABLED: "1",
      DEMO_ACCESS_CODE: code,
      SESSION_SECRET: randomBytes(32).toString("hex"),
      LLM_API_KEY: "ideaprobe-test-llm",
      LLM_BASE_URL: `http://${host}:${modelPort}/v1`,
      LLM_MODEL: testModel,
      LLM_PROFILE: deepseek ? "deepseek" : "generic",
      LLM_MODELS: multi ? "spark,deepseek" : "",
      LLM_DEFAULT_MODEL: multi ? "deepseek" : "",
      LLM_DEEPSEEK_NAME: "DeepSeek 测试模型",
      LLM_DEEPSEEK_PROFILE: "deepseek",
      LLM_DEEPSEEK_API_KEY: "ideaprobe-test-llm",
      LLM_DEEPSEEK_BASE_URL: `http://${host}:${modelPort}/v1`,
      LLM_DEEPSEEK_MODEL: testModel,
      LLM_DEEPSEEK_REASONING_LEVELS: "",
      LLM_DEEPSEEK_TOKEN_LIMIT_FIELD: "",
      LLM_SPARK_NAME: "讯飞星火 X2.6",
      LLM_SPARK_PROFILE: "spark",
      LLM_SPARK_API_KEY: "ideaprobe-test-spark",
      LLM_SPARK_BASE_URL: `http://${host}:${modelPort}/v2/chat/completions`,
      LLM_SPARK_MODEL: "spark-x2.6",
      LLM_SPARK_REASONING_LEVELS: "",
      LLM_SPARK_TOKEN_LIMIT_FIELD: "",
      LLM_TOKEN_LIMIT_FIELD: "",
      LLM_REASONING_LEVELS: "",
      ZHIHU_ACCESS_SECRET: "ideaprobe-test-zhihu",
    },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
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

async function readProbeStream(origin, cookie, input, onEvent = () => {}) {
  const response = await post(origin, "/api/probe", input, cookie);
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
      onEvent(event);
    }
  }
  assert.equal(buffer.trim(), "", "NDJSON must terminate with a newline");
  return events;
}

async function readProbe(origin, cookie, input, onEvent) {
  const events = await readProbeStream(origin, cookie, input, onEvent);
  assert.equal(events[0]?.type, "run.start");
  assert.ok(events[0].conversationId);
  assert.equal(events.at(-1)?.type, "run.end", JSON.stringify(events.at(-1)));
  assert.equal(events.filter(({ type }) => type === "assistant.delta").map(({ text }) => text).join(""), answers[input.message]);
  return events;
}

function checkTrace(events, calls) {
  const requests = events.filter(({ type }) => type === "model.start");
  assert.equal(requests.length, calls.length);
  requests.forEach(({ id, input }, index) => {
    const actual = calls[index];
    assert.deepEqual(input, actual.input, "Inspector model input must equal mock model's actual request");
    assert.ok(input.messages.some(({ role, content }) => role === "system" &&
      content.startsWith("你是 IdeaProbe 的研究搭档")));
    const toolNames = input.tools?.map((tool) => tool.function.name).sort();
    assert.deepEqual(toolNames, (toolNames.includes("search_zhihu") ? [...searchTools, ...workspaceTools] : workspaceTools).sort());
    const finish = events.find(({ type, id: otherId }) => type === "model.finish" && id === otherId);
    assert.deepEqual(finish?.output, actual.output, "Inspector model response must equal mock model's actual response");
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
  assert.equal(saved.length, 1, "Rejected citations must roll back the whole edit");
  const initialCanvas = saved[0].canvas;
  assert.equal(initialCanvas.idea, prompts.research);
  assert.equal(initialCanvas.revision, 1);
  assert.equal(initialCanvas.nodes.length, 2);
  const [block] = initialCanvas.nodes;
  assert.equal(waiting.nodeId, "goal");
  assert.deepEqual(initialCanvas.relations.map(({ from, to }) => [from, to]), [["searchability", "index"]]);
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
  assert.equal((await post(origin, "/api/probe", { conversationId, message: "尝试跳过等待" }, cookie)).status, 409);
  assert.equal((await post(origin, "/api/probe", { ...reply, questionId: "stale-question" }, cookie)).status, 409);
  assert.equal((await post(origin, "/api/probe", {
    ...reply, answers: { ...reply.answers, direction: "任意选项" },
  }, cookie)).status, 400);
  assert.equal(calls.length, 3, "Rejected replies must leave the run paused");

  const afterAnswer = await readProbeStream(origin, cookie, reply);
  assert.equal(afterAnswer.at(-1).type, "run.end", JSON.stringify(afterAnswer.at(-1)));
  assert.equal(calls.length, 5);
  const resumed = calls[3].input;
  assert.deepEqual(resumed.messages.filter(({ role }) => role === "user").map(({ content }) => content), [prompts.research]);
  assert.deepEqual(resumed.messages.slice(-3).map(({ role, tool_call_id }) => [role, tool_call_id]),
    [["tool", "write-evidence"], ["tool", questionTool.callId], ["tool", "stale-edit"]]);
  assert.deepEqual(JSON.parse(resumed.messages.at(-2).content), { answers: reply.answers });
  if (deepseek) assert.equal(resumed.reasoning_effort, "high");
  checkTrace([...beforeAnswer, ...afterAnswer], calls.splice(0));
  assert.equal(afterAnswer.filter(({ type }) => type === "assistant.delta").map(({ text }) => text).join(""), answers[prompts.research]);
  const updated = afterAnswer.find(({ type }) => type === "canvas.update").canvas;
  assert.equal(updated.revision, 2);
  assert.deepEqual(updated.nodes[0], block);
  assert.equal(updated.nodes.find(({ id }) => id === "index").title, "先做本校试用清单");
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

  const removed = await request(origin, history, cookie, "DELETE", { id: conversationId });
  assert.ok(removed.ok, await removed.text());
  assert.equal((await request(origin, detailPath, cookie)).status, 404);
  const remaining = await request(origin, history, cookie);
  assert.equal(remaining.status, 200);
  assert.ok(!(await remaining.json()).conversations.some(({ id }) => id === conversationId));
  console.log("PASS  导图事务、跨枝关系、原工具调用恢复、自定义答案、节点聚焦与历史管理");
}

async function main() {
  // Node resolves the workspace dependencies from this isolated child directory.
  const dir = await mkdtemp(join(project, "node_modules", ".ideaprobe-smoke-"));
  const calls = [];
  const mock = createModelMock(calls);
  let app;
  const boot = new AbortController();
  try {
    mock.listen(0, host);
    await once(mock, "listening");
    const code = randomBytes(16).toString("hex");
    app = await startApp(dir, mock.address().port, code);
    const timer = setTimeout(() => boot.abort(new Error("Next.js test server startup timed out")), 35_000);
    const [port] = await Promise.race([
      once(app, "message", { signal: boot.signal }),
      once(app, "exit", { signal: boot.signal }).then(([exitCode]) => {
        throw new Error(`Next.js test server exited before startup (${exitCode})`);
      }),
    ]).finally(() => clearTimeout(timer));
    const origin = `http://${host}:${port}`;
    const unauthorized = await post(origin, "/api/probe", { message: prompts.success });
    assert.equal(unauthorized.status, 401);
    const login = await post(origin, "/api/session", { code });
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie().find((line) => line.startsWith("ideabreaker_session="))?.split(";", 1)[0];
    assert.ok(cookie);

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
    const otherLogin = await post(origin, "/api/session", { code });
    assert.equal(otherLogin.status, 200);
    const otherCookie = otherLogin.headers.getSetCookie()[0]?.split(";", 1)[0];
    assert.ok(otherCookie);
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

    const budget = await readProbe(origin, cookie, { message: prompts.budget });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].input.tools.map(({ function: { name } }) => name).sort(), [...searchTools, ...workspaceTools].sort());
    assert.deepEqual(calls[1].input.tools.map(({ function: { name } }) => name).sort(), [...workspaceTools].sort());
    checkTrace(budget, calls.splice(0));
    const budgetResults = budget.filter(({ type }) => type === "tool.finish");
    assert.equal(budgetResults.filter(({ output }) => output).length, 4);
    assert.equal(budgetResults.filter(({ error }) => error?.code === "search_budget").length, 1);
    console.log("PASS  并行查询超出预算时只执行前四次，模型使用已有结果收尾");

    if (deepseek) {
      for (const [reasoningLevel, effort, tokens] of [["off", "none", 2048], ["low", "low", 8192], [undefined, undefined, 8192]]) {
        const events = await readProbe(origin, otherCookie, { message: prompts.followUp, reasoningLevel });
        assert.equal(calls[0].input.reasoning_effort, effort);
        assert.equal("reasoning_effort" in calls[0].input, effort !== undefined);
        assert.equal(calls[0].input.max_tokens, tokens);
        assert.equal(events.find(({ type }) => type === "model.start").reasoning.id, reasoningLevel ?? "default");
        checkTrace(events, calls.splice(0));
      }
      console.log("PASS  DeepSeek 各档位、恢复默认、同轮及跨轮推理上下文");

      const truncated = await post(origin, "/api/probe", { message: "测试截断", reasoningLevel: "max" }, otherCookie);
      assert.equal(truncated.status, 200);
      const events = (await truncated.text()).trim().split("\n").map((line) => JSON.parse(line));
      assert.equal(events.find(({ type }) => type === "model.finish").finishReason, "length");
      assert.equal(events.at(-1).error.code, "llm_length");
      checkTrace(events, calls.splice(0));
      console.log("PASS  模型达到长度上限时保留结束原因和响应");
    }

    if (multi) {
      const page = await fetch(origin, { headers: { Cookie: cookie } });
      assert.equal(page.status, 200);
      const html = await page.text();
      assert.match(html, /<select[^>]+aria-label="选择模型"[^>]*>/);
      assert.match(html, /<option value="spark">讯飞星火 X2\.6<\/option>/);
      assert.match(html, /<option value="deepseek" selected="">DeepSeek 测试模型<\/option>/);
      assert.doesNotMatch(html, /ideaprobe-test-(?:spark|llm)/);

      const extraLogin = await post(origin, "/api/session", { code });
      const extraCookie = extraLogin.headers.getSetCookie()[0]?.split(";", 1)[0];
      assert.ok(extraCookie);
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

      const failure = await post(origin, "/api/probe", { message: "测试星火业务错误", modelId: "spark" }, extraCookie);
      const events = (await failure.text()).trim().split("\n").map((line) => JSON.parse(line));
      assert.equal(events.find(({ type }) => type === "model.finish").httpStatus, 200);
      assert.equal(events.at(-1).error.code, "spark_upstream");
      console.log("PASS  多模型路由、各自 API Key、星火思考和工具、跨模型追问、业务错误轨迹");
    }

    const researchLogin = await post(origin, "/api/session", { code });
    assert.equal(researchLogin.status, 200);
    const researchCookie = researchLogin.headers.getSetCookie()[0]?.split(";", 1)[0];
    assert.ok(researchCookie);
    await checkResearch(origin, researchCookie, otherCookie, calls);

    if (process.argv.includes("--serve")) {
      console.log(`模拟演示地址 ${origin}，临时访问码 ${code}`);
      await once(process, "SIGINT");
    }
  } finally {
    boot.abort();
    if (app?.pid && app.exitCode === null && app.signalCode === null) {
      const exited = once(app, "exit");
      app.kill();
      await exited;
    }
    await new Promise((resolve) => mock.close(resolve));
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
