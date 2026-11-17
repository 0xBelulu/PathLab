import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module, { createRequire } from "node:module";
import { resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const originalLoad = Module._load;
const extensions = [".ts", ".tsx"];
const originalExtensions = extensions.map((extension) => require.extensions[extension]);
Module._load = function (id, ...args) {
  return originalLoad.call(this, id.startsWith("@/") ? resolve(id.slice(2)) : id, ...args);
};
for (const extension of extensions) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, file);
}
const { environment } = require("../lib/server/environment.ts");
const { ApiError } = require("../lib/server/http.ts");
const { llmOptions, llmSettings } = require("../lib/server/llm.ts");
const { search } = require("../lib/server/zhihu.ts");
const { parseModelJson } = require("../lib/server/agent/model-json.ts");
const { callSimulationTool, newSimulation, parseScene, snapshot } = require("../lib/server/agent/simulation.ts");
const { parseQuestions, validateQuestionAnswers } = require("../lib/server/agent/tools.ts");
const { createConversation } = require("../lib/server/agent/conversations.ts");
const { expandChoice, compareExperience } = require("../lib/server/agent/simulation-jobs.ts");
const { runProbe } = require("../lib/server/agent/run.ts");
const { QuestionsForm } = require("../app/research-workspace.tsx");
const { ExperiencePanel } = require("../app/simulation-workspace.tsx");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
Module._load = originalLoad;
extensions.forEach((extension, index) => {
  if (originalExtensions[index]) require.extensions[extension] = originalExtensions[index];
  else delete require.extensions[extension];
});

const settings = {
  LLM_MODELS: "working", LLM_WORKING_API_KEY: "test-only-key", LLM_WORKING_MODEL: "fixture",
  LLM_WORKING_BASE_URL: "https://model.example/v1", ZHIHU_ACCESS_SECRET: "test-search-key",
};
const opening = { title: "开场", scene: "你打开一封邮件，准备作出决定。", profile: "已确认的情况", choices: [
  { label: "先谈安排", preview: "接下来要确认见面时间。", query: "异地见面安排" },
  { label: "推迟入职", preview: "招聘方等你提出日期。", query: "推迟入职" },
] };
const source = { id: "source", title: "相似经历", author: "作者", excerpt: "两个人轮流奔波。", url: "https://example.com/source" };
const searchOutput = { Code: 0, Data: { Items: [{ Title: source.title, ContentText: source.excerpt, Url: source.url }] } };

function completion(content, toolCalls) {
  return Response.json({ choices: [{ finish_reason: toolCalls ? "tool_calls" : "stop", message: {
    role: "assistant", content, reasoning_content: "fixture reasoning", ...(toolCalls && { tool_calls: toolCalls }),
  } }] });
}

function simulationConversation() {
  const conversation = createConversation("test-owner", crypto.randomUUID(), "用户原话", "simulation");
  callSimulationTool("start_simulation", conversation.simulation, opening);
  return conversation;
}

async function withFetch(fetch, callback, extra = {}) {
  const original = globalThis.fetch;
  globalThis.fetch = fetch;
  try { return await environment.run({ ...settings, ...extra }, callback); }
  finally { globalThis.fetch = original; }
}

test("a usable scene survives missing fields, duplicate actions and long confirmed facts", () => {
  const simulation = newSimulation("原始条件");
  const profile = "已确认的事实。".repeat(130);
  const result = callSimulationTool("start_simulation", simulation, { scene: opening.scene, profile, choices: [
    { label: "先谈安排" }, null, { label: "先谈安排！", preview: "重复行动" },
    { label: "推迟入职", preview: "同一个难题。", query: "推迟入职" },
    { label: "留在本地", preview: "同一个难题。", query: "本地工作" },
  ] });
  const root = simulation.nodes.get("root");
  assert.equal(root.choices.length, 3);
  assert.equal(root.choices[0].query, "先谈安排");
  assert.equal(root.choices[0].preview, "");
  assert.equal(snapshot(simulation).profile, profile);
  assert.ok(result.warnings.length);
  assert.equal(result.profile, profile);
  assert.equal(result.choices[0].preview, "");
  callSimulationTool("update_context", simulation, { scope: "global", audience: "both", text: profile + "还有一条。" });
  assert.equal(snapshot(simulation).profile, profile + "还有一条。");
  const empty = newSimulation("原话");
  assert.throws(() => callSimulationTool("start_simulation", empty, { scene: opening.scene, choices: [null, {}] }), { code: "invalid_choices" });
  assert.equal(empty.nodes.size, 0);
});

test("question normalization keeps usable questions and lets users answer partially or skip", () => {
  const questions = parseQuestions({ questions: [
    { id: "q", question: "已知什么？", type: "text", options: [] },
    { id: "q", question: "还有什么？", type: "single_choice", options: [" A ", "A", null] },
    { question: "暂时不知道的条件？", options: null }, {},
  ] });
  assert.equal(questions.length, 3);
  assert.equal(new Set(questions.map(({ id }) => id)).size, 3);
  assert.equal(questions[0].type, "text");
  assert.deepEqual(questions[1].options, ["A"]);
  const answers = validateQuestionAnswers({ q: "已知事实" }, questions);
  assert.equal(answers.q, "已知事实");
  assert.equal(answers[questions[1].id], null);
  assert.ok(Object.values(validateQuestionAnswers({}, questions)).every((value) => value === null));
  assert.deepEqual(validateQuestionAnswers({ [questions[1].id]: "自己的选项" }, [questions[1]]), {
    [questions[1].id]: { choices: [], custom: "自己的选项" },
  });
});

test("model JSON accepts wrappers and encoded objects while rejecting truncated objects", () => {
  for (const input of ['前面有说明。\n{"scene":"带有 } 和 { 的正文"}\n完成。', '```json\n{"a":1}\n```', JSON.stringify('{"a":1}')]) {
    assert.equal(typeof parseModelJson(input), "object");
  }
  assert.throws(() => parseModelJson('{"a":{"b":1}'));
});

test("one broken model and an unavailable default leave healthy models callable", () => environment.run({
  ...settings, LLM_MODELS: "broken,working,working, bad alias,", LLM_DEFAULT_MODEL: "broken",
}, () => {
  const catalog = llmOptions();
  assert.deepEqual(catalog.models.map(({ id }) => id), ["working"]);
  assert.equal(catalog.defaultId, "working");
  assert.ok(catalog.warnings.some((text) => text.includes("broken")));
  assert.equal(llmSettings().id, "working");
  assert.equal(llmSettings("working").id, "working");
  assert.throws(() => llmSettings("broken"), { code: "llm_not_configured" });
  assert.ok(!JSON.stringify(catalog).includes(settings.LLM_WORKING_API_KEY));
}));

test("a malformed Zhihu item does not discard valid items later in the list", async () => {
  await withFetch(async () => Response.json({ Code: 0, Data: { Items: [null, {},
    { Title: "一", ContentText: "摘录", Url: source.url }, { Title: "二", ContentText: "摘录", Url: source.url },
  ] } }), async () => {
    const result = await search("zhihu", "mixed-fixture", 2);
    assert.deepEqual(result.items.map(({ title }) => title), ["一", "二"]);
    assert.ok(result.warnings.length);
  });
});

test("branch generation repairs once, preserves reasoning and commits a single scene", async () => {
  let calls = 0;
  const conversation = simulationConversation();
  const root = conversation.simulation.nodes.get("root");
  await withFetch(async (url, init) => {
    if (new URL(url).hostname === "developer.zhihu.com") return Response.json(searchOutput);
    const input = JSON.parse(init.body);
    calls++;
    if (calls === 1) return completion('{"scene":');
    assert.ok(input.messages.some(({ reasoning_content }) => reasoning_content === "fixture reasoning"));
    assert.ok(input.messages.at(-1).content.includes("JSON"));
    return completion("下面是场景。\n" + JSON.stringify(opening));
  }, async () => {
    const job = expandChoice(conversation, "root", root.choices[0].id, llmSettings());
    await job.scene;
    await job.done;
    assert.equal(calls, 2);
    assert.equal(conversation.simulation.nodes.size, 2);
    assert.equal(conversation.simulation.traces.filter(({ role, error }) => role === "branch" && error).length, 1);
  }, { LLM_WORKING_PROFILE: "deepseek" });
});

test("comparison repair merges valid portions and incomplete comparisons remain retryable", async () => {
  const conversation = simulationConversation();
  conversation.simulation.nodes.get("root").experiences.push(source);
  let calls = 0;
  await withFetch(async () => {
    calls++;
    return completion(JSON.stringify(calls === 1 ? { transferable: "轮流奔波。" } : { limit: "城市和预算不同。" }));
  }, async () => {
    await compareExperience(conversation, "root", source.id, llmSettings());
    const comparison = snapshot(conversation.simulation).nodes[0].experiences[0].comparison;
    assert.deepEqual(comparison, { transferable: "轮流奔波。", limit: "城市和预算不同。" });
    await compareExperience(conversation, "root", source.id, llmSettings());
    assert.equal(calls, 2);
  });
  conversation.simulation.comparisons.clear();
  calls = 0;
  await withFetch(async () => {
    calls++;
    return completion(JSON.stringify(calls <= 2 ? { transferable: "已生成的内容。" } : { limit: "完整限制。" }));
  }, async () => {
    await compareExperience(conversation, "root", source.id, llmSettings());
    assert.equal(snapshot(conversation.simulation).nodes[0].experiences[0].comparison.incomplete, true);
    await compareExperience(conversation, "root", source.id, llmSettings());
    assert.equal(snapshot(conversation.simulation).nodes[0].experiences[0].comparison.incomplete, undefined);
    assert.equal(snapshot(conversation.simulation).nodes[0].experiences[0].comparison.transferable, "已生成的内容。");
    assert.equal(calls, 3);
  });
});

test("context changes during a branch trigger regeneration against the latest notes", async () => {
  const conversation = simulationConversation();
  let calls = 0;
  await withFetch(async (url, init) => {
    if (new URL(url).hostname === "developer.zhihu.com") return Response.json(searchOutput);
    calls++;
    if (calls === 1) callSimulationTool("update_context", conversation.simulation, { scope: "global", audience: "both", text: "最新确认只能异地两个月。" });
    else assert.ok(JSON.parse(init.body).messages[1].content.includes("最新确认只能异地两个月"));
    return completion(JSON.stringify({ ...opening, scene: calls === 1 ? "旧条件" : "新条件" }));
  }, async () => {
    const job = expandChoice(conversation, "root", conversation.simulation.nodes.get("root").choices[0].id, llmSettings());
    await job.scene;
    await job.done;
    assert.equal(calls, 2);
    assert.equal([...conversation.simulation.nodes.values()][1].scene, "新条件");
  });
});

test("stopping a branch suppresses automatic retries and prevents a scene commit", async () => {
  const conversation = simulationConversation();
  let stopped = false;
  let calls = 0;
  await withFetch(async (url) => {
    if (new URL(url).hostname === "developer.zhihu.com") return Response.json(searchOutput);
    calls++;
    stopped = true;
    return completion('{"scene":');
  }, async () => {
    const job = expandChoice(conversation, "root", conversation.simulation.nodes.get("root").choices[0].id, llmSettings(), undefined,
      async () => { if (stopped) throw new ApiError(409, "operation_interrupted", "已停止"); });
    await assert.rejects(job.scene, { code: "operation_interrupted" });
    await job.done;
    assert.equal(calls, 1);
    assert.equal(conversation.simulation.nodes.size, 1);
  });
});

test("an unreadable comparison retry still preserves the first valid portion", async () => {
  const conversation = simulationConversation();
  conversation.simulation.nodes.get("root").experiences.push(source);
  let calls = 0;
  await withFetch(async () => completion(++calls === 1 ? JSON.stringify({ transferable: "已经生成的做法。" }) : '{"broken":'), async () => {
    await compareExperience(conversation, "root", source.id, llmSettings());
    const comparison = snapshot(conversation.simulation).nodes[0].experiences[0].comparison;
    assert.equal(comparison.transferable, "已经生成的做法。");
    assert.equal(comparison.incomplete, true);
    assert.equal(calls, 2);
  });
});

test("a failed opening cannot finish with a misleading instruction to select a path", async () => {
  const conversation = createConversation("owner", "new", "用户想开始", "simulation");
  const run = { modelId: "working", modelCalls: 0, messages: [{ role: "user", content: "用户想开始" }] };
  conversation.history.push({ message: "用户想开始", events: [] });
  let calls = 0;
  await withFetch(async () => {
    calls++;
    if (calls === 1) return completion("选择一条路吧。");
    if (calls === 2) return completion(null, [{ id: "open", type: "function", function: { name: "start_simulation", arguments: JSON.stringify(opening) } }]);
    return completion("现在可以选择了。");
  }, async () => {
    assert.equal(await runProbe(conversation, run, llmSettings(), () => {}, new AbortController().signal,
      async () => {}, async () => {}, async () => {}), "done");
    assert.equal(conversation.simulation.nodes.size, 1);
    assert.equal(calls, 3);
  });
});

test("question forms expose skipping and incomplete comparison panels retain generated text", () => {
  const form = renderToStaticMarkup(React.createElement(QuestionsForm, { pending: { id: "q", questions: [
    { id: "one", type: "text", question: "已知条件" }, { id: "two", type: "text", question: "未知条件" },
  ] }, submitting: false, error: "", onAnswer() {} }));
  assert.ok(form.includes("暂时跳过，继续"));
  assert.ok(!form.includes("required="));
  const panel = renderToStaticMarkup(React.createElement(ExperiencePanel, { experience: {
    ...source, comparison: { transferable: "已保留的做法", limit: "", incomplete: true },
  }, pending: false, onRetry() {} }));
  assert.ok(panel.includes("已保留的做法"));
  assert.ok(panel.includes("补全对比"));
});
