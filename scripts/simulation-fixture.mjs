import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const initial = "我拿到了想要的外地工作，但接下来一年我们只能异地。";
const correction = "我刚确认，对方两年内不能搬。";
const initialNote = "伴侣半年后可能搬到同一座城市。";
const initialProfile = initialNote + "\n入职日期最多可以推迟两个月。";
const latestNote = "伴侣两年内不能搬到同一座城市。";
const rootChoices = [
  { label: "接下 offer", preview: "对方希望你来一趟，恰好撞上你的项目机会。", query: "测试异地轮流见面" },
  { label: "留在本地", preview: "对方也接到外地机会，你们要重谈留下的意义。", query: "测试异地知乎超时" },
  { label: "争取推迟入职", preview: "多出的时间是准备异地，还是设定结束条件？", query: "测试异地两年" },
];

export const simulationFixture = { holdBranch: false };

export function simulationResponse(input, index, toolCall) {
  const system = input.messages[0]?.content ?? "";
  const last = input.messages.at(-1);
  const opening = { title: "周五前答复", scene: "周五下午，招聘方在等你答复。你得决定什么时候、用什么条件答应。", profile: initialProfile.replaceAll("\n", "\\n"), choices: rootChoices };
  const openingCall = (id, args) => toolCall(id, "start_simulation", args);
  let content = null;
  let calls = [];
  let hold = false;
  if (system.startsWith("你是 PathLab 的主对话助手")) {
    assert.deepEqual(input.tools.map(({ function: fn }) => fn.name).sort(),
      ["ask_user_questions", "read_path", "start_simulation", "update_context"]);
    if (last.role === "user" && last.content.startsWith(initial)) {
      calls = [toolCall("ask-relocation", "ask_user_questions", {
        questions: [
          { id: "relocation", type: "text", question: "未来有没有可能在同一个城市？" },
          { id: "flexibility", type: "text", question: "可以争取推迟多久入职？" },
        ],
      })];
    } else if (last.tool_call_id === "ask-relocation") {
      assert.deepEqual(JSON.parse(last.content).answers, { relocation: "半年后可能搬", flexibility: "最多两个月" });
      calls = [openingCall("bad-json", opening)];
      calls[0].function.arguments = JSON.stringify(opening).replace(opening.scene, '你说"这一年异地"让你为难。');
    } else if (last.tool_call_id === "bad-json") {
      const { error } = JSON.parse(last.content);
      assert.equal(error.code, "invalid_tool_json");
      assert.match(error.message, /JSON.*第 \d+ 个字符.*引号/);
      calls = [openingCall("wrong-shape", [])];
    } else if (last.tool_call_id === "wrong-shape") {
      assert.equal(JSON.parse(last.content).error.code, "invalid_tool_arguments");
      calls = [openingCall("bad-preview", { ...opening, choices: rootChoices.map((choice, index) => index === 1 ? { ...choice, preview: "" } : choice) })];
    } else if (last.tool_call_id === "bad-preview") {
      assert.match(JSON.parse(last.content).error.message, /choices\[1\]\.preview/);
      calls = [openingCall("open-story", JSON.stringify(opening))];
    } else if (last.role === "user" && last.content.startsWith(correction)) {
      assert.ok(last.content.includes(initialNote));
      calls = [toolCall("correct-note", "update_context", { scope: "global", audience: "both", text: latestNote })];
    } else {
      content = last.tool_call_id === "correct-note" ? "我已经按两年内不能搬更新了这次预演。" : "你可以先选一条路试试看。";
    }
  } else if (system.startsWith("你是 PathLab 的分支 Agent")) {
    assert.equal(input.tools, undefined);
    const choice = last.content.split("用户已经执行的行动\n")[1]?.split("\n")[0];
    assert.ok(choice);
    hold = simulationFixture.holdBranch && choice === "争取推迟入职";
    if (hold) simulationFixture.holdBranch = false;
    const refreshed = last.content.includes(latestNote);
    content = JSON.stringify({
      title: "走到下一步 · " + choice,
      scene: "你选了「" + choice + "」。" + (refreshed ? "两年内只能继续异地。" : "半年后仍可能搬到一起。"),
      choices: [
        { label: "先谈分工", preview: "你们开始按周分担奔波。", query: "测试异地轮流见面" },
        { label: "约定重谈日期", preview: "再过一个月，你们决定要不要调整目标。", query: "测试异地两年" },
        { label: "把新情况告诉对方", preview: "对方很意外，希望你先说清现在最看重什么。", query: "测试异地新的取舍" },
      ],
    });
  } else if (system.startsWith("你是 PathLab 的经历对比 Agent")) {
    assert.equal(input.tools, undefined);
    assert.ok(last.content.includes("原来两个人都想见面，却默认由同一个人坐车。"));
    content = JSON.stringify({
      transferable: "可以一起约定谁先来访。",
      limit: last.content.includes(latestNote) ? "对方两年内不能搬，这篇经历的前提不同。" : "仍需确认搬家的时间。",
    });
  } else {
    return;
  }
  const message = { role: "assistant", content, ...(calls.length && { tool_calls: calls }) };
  if (input.reasoning_effort && input.reasoning_effort !== "none" || input.thinking?.type === "enabled") {
    message.reasoning_content = "fixture simulation reasoning";
  }
  return { hold, output: {
    id: "simulation-" + index, object: "chat.completion", model: input.model,
    choices: [{ index: 0, message, finish_reason: calls.length ? "tool_calls" : "stop" }],
    ...(!last.content?.startsWith(correction) && {
      usage: { prompt_tokens: 146, prompt_cache_hit_tokens: 64, prompt_cache_miss_tokens: 82 },
    }),
  } };
}

function checkContext(events, providerCalls) {
  const requests = events.filter(({ type }) => type === "model.start");
  assert.equal(requests.length, providerCalls.length);
  const jsonBytes = (value) => Buffer.byteLength(JSON.stringify(value));
  const messageBytes = (messages) => messages.reduce((sum, message) => sum + jsonBytes(message), 0);
  for (const [index, { input, contextBytes }] of requests.entries()) {
    assert.deepEqual(input, providerCalls[index].input, "The snapshot must match the actual provider request");
    const { messages, tools } = providerCalls[index].input;
    const userIndex = messages.findLastIndex(({ role }) => role === "user");
    const userMessage = messages[userIndex];
    const [userText] = userMessage.content.split("\n\n本轮工作台状态\n");
    const user = jsonBytes({ ...userMessage, content: userText });
    assert.deepEqual(contextBytes, {
      system: jsonBytes(messages[0]),
      history: messageBytes(messages.slice(1, userIndex)),
      user,
      workbench: jsonBytes(userMessage) - user,
      exchange: messageBytes(messages.slice(userIndex + 1)),
      tools: jsonBytes(tools),
    });
    assert.ok(contextBytes.workbench > 0);
  }
  for (const tool of events.filter(({ type }) => type === "tool.start")) {
    const origin = requests.findIndex(({ id }) => id === tool.modelId);
    assert.notEqual(origin, -1);
    const previous = providerCalls[origin].output.choices[0].message.tool_calls;
    assert.ok(previous.some(({ id, function: fn }) => id === tool.callId && fn.name === tool.name));
    const finish = events.find(({ type, id }) => type === "tool.finish" && id === tool.id);
    const result = requests[origin + 1].input.messages.findLast(({ role, tool_call_id }) =>
      role === "tool" && tool_call_id === tool.callId);
    assert.deepEqual(JSON.parse(result.content), finish.error ? { error: finish.error } : finish.output);
  }
}

export async function verifySimulation({ origin, cookie, calls, post, request, readEvents, readProbeStream, multi }) {
  const waiting = await readProbeStream(origin, cookie, { mode: "simulation", message: initial });
  assert.equal(waiting.at(-1).type, "run.waiting");
  assert.equal(waiting.at(-1).questions.length, 2);
  assert.deepEqual(waiting.find(({ type }) => type === "simulation.update").simulation.nodes, []);
  assert.equal(waiting.find(({ type }) => type === "simulation.update").simulation.profile, undefined);
  assert.equal(waiting.find(({ type }) => type === "model.start").role, "main");
  const conversationId = waiting[0].conversationId;
  const payload = { conversationId };
  const simulation = (events) => events.findLast(({ type }) => type === "simulation.update").simulation;
  const initialSetup = await readProbeStream(origin, cookie, {
    ...payload, questionId: waiting.at(-1).id, answers: { relocation: "半年后可能搬", flexibility: "最多两个月" },
  });
  assert.equal(initialSetup.at(-1).type, "run.end");
  const syntaxCall = initialSetup.find(({ type, callId }) => type === "tool.start" && callId === "bad-json");
  assert.match(syntaxCall.input, /"这一年异地"/, "The trace should retain the malformed raw input");
  assert.equal(initialSetup.find(({ type, id }) => type === "tool.finish" && id === syntaxCall.id).error.code, "invalid_tool_json");
  const opened = simulation(initialSetup);
  const root = opened.nodes[0];
  assert.equal(opened.profile, initialProfile);
  assert.equal(initialSetup.filter((event) => event.simulation?.profile).length, 1);
  assert.deepEqual(root.choices.map(({ label, preview, query }) => ({ label, preview, query })), rootChoices);
  const [first, second, third] = root.choices;
  const startExpansion = (nodeId, choiceId) => post(origin, "/api/probe/expand", { ...payload, nodeId, choiceId }, cookie).then(readEvents);
  const startComparison = (nodeId, experienceId) => post(origin, "/api/probe/compare", { ...payload, nodeId, experienceId }, cookie);

  const unauthorized = await post(origin, "/api/probe/expand", { ...payload, nodeId: "root", choiceId: first.id });
  assert.equal(unauthorized.status, 401);
  const invalid = await post(origin, "/api/probe/expand", { ...payload, nodeId: "root", choiceId: "foreign" }, cookie);
  assert.equal(invalid.status, 404);

  const [one, duplicate, two] = await Promise.all([
    startExpansion("root", first.id), startExpansion("root", first.id), startExpansion("root", second.id),
  ]);
  assert.equal(duplicate.at(-1).type, "run.end");
  assert.equal(two.at(-1).type, "run.end");
  const firstNode = simulation(one).nodes.find(({ id }) => id === first.id);
  const secondNode = simulation(two).nodes.find(({ id }) => id === second.id);
  assert.equal(firstNode.parentId, "root");
  assert.equal(secondNode.parentId, "root");
  assert.equal(secondNode.search, "error");
  assert.ok(two.some((event) => event.simulation?.nodes.some(({ id, search }) => id === second.id && search === "searching")));
  const searchRetry = await readEvents(await post(origin, "/api/probe/expand", { ...payload, nodeId: second.id, action: "search" }, cookie));
  assert.equal(simulation(searchRetry).nodes.find(({ id }) => id === second.id).search, "ready");
  assert.equal(calls.filter(({ input }) => input.messages[0].content.startsWith("你是 PathLab 的分支")).length, 2);
  assert.equal(firstNode.experiences.length, 1);
  const source = firstNode.experiences[0];
  assert.equal(source.author, "演示作者");
  assert.match(source.url, /^https:/);
  assert.equal(source.comparison, undefined);

  const firstCompare = await startComparison(first.id, source.id);
  assert.equal(firstCompare.status, 200);
  const compared = (await firstCompare.json()).simulation;
  assert.equal(compared.nodes.find(({ id }) => id === first.id).experiences[0].comparison.limit, "仍需确认搬家的时间。");
  const comparedAgain = await startComparison(first.id, source.id);
  assert.equal(comparedAgain.status, 200);
  await comparedAgain.json();
  assert.equal(calls.filter(({ input }) => input.messages[0].content.startsWith("你是 PathLab 的经历对比")).length, 1);

  simulationFixture.holdBranch = true;
  const stale = startExpansion("root", third.id);
  let blocked;
  for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
    blocked = calls.find(({ releaseSimulation }) => releaseSimulation);
    if (!blocked) await delay(40);
  }
  assert.ok(blocked, "The branch request should be in flight before the profile update");
  let updated;
  try {
    updated = await readProbeStream(origin, cookie, { ...payload, message: correction, ...(multi && { modelId: "spark" }) });
    assert.equal(updated.at(-1).type, "run.end");
    assert.equal(simulation(updated).profile, latestNote);
    assert.equal(simulation(updated).nodes[0].scene, root.scene);
    assert.equal(simulation(updated).nodes.find(({ id }) => id === first.id).experiences[0].comparison, undefined);
  } finally {
    blocked.releaseSimulation();
  }
  const rejected = await stale;
  assert.equal(rejected.at(-1).error.code, "context_changed");
  assert.equal(simulation(rejected).nodes.some(({ id }) => id === third.id), false);

  const [retried, next, recalculated] = await Promise.all([
    startExpansion("root", third.id), startExpansion(first.id, firstNode.choices[0].id), startComparison(first.id, source.id),
  ]);
  assert.equal(retried.at(-1).type, "run.end");
  assert.equal(next.at(-1).type, "run.end");
  assert.match(simulation(retried).nodes.find(({ id }) => id === third.id).scene, /两年/);
  const nextState = simulation(next);
  assert.equal(nextState.nodes.find(({ id }) => id === firstNode.choices[0].id).parentId, first.id);
  assert.deepEqual(nextState.traces.find(({ role, cache }) => role === "branch" && cache).cache, { hit: 64, miss: 82 });
  assert.equal(recalculated.status, 200);
  const rechecked = (await recalculated.json()).simulation.nodes.find(({ id }) => id === first.id);
  assert.match(rechecked.experiences[0].comparison.limit, /两年/);
  assert.equal(rechecked.scene, firstNode.scene);

  const reopened = await request(origin, "/api/conversations?id=" + conversationId, cookie);
  const { conversation } = await reopened.json();
  assert.equal(conversation.simulation.nodes.length, 5);
  const mainCalls = calls.filter(({ input }) => input.messages[0].content.startsWith("你是 PathLab 的主对话"));
  assert.equal(new Set(mainCalls.map(({ input }) => input.messages[0].content)).size, 1);
  const allEvents = [...waiting, ...initialSetup, ...updated];
  checkContext(allEvents, mainCalls);
  const requests = (events) => events.filter(({ type }) => type === "model.start");
  assert.deepEqual(requests(conversation.turns.flatMap(({ events }) => events)), requests(allEvents));
  const resumes = requests(initialSetup);
  assert.ok(resumes.every(({ contextBytes }) => contextBytes.history === 0 && contextBytes.exchange > 0));
  const followup = requests(updated)[0];
  assert.ok(followup.contextBytes.history > 0);
  if (multi) {
    assert.equal(followup.model, "spark-x2.6");
    assert.deepEqual(followup.input.messages.slice(1, -1).map(({ role }) => role), ["user", "assistant"]);
  }
  assert.equal(updated.find(({ type }) => type === "model.finish").output.usage, undefined);
  assert.equal(updated.findLast(({ type }) => type === "model.finish").output.usage.prompt_tokens, 146);
  console.log("PASS  预演开局询问、并行分叉和去重、知乎超时和重试、延迟对比与上下文更新");
  console.log("PASS  实际请求和分段字节、工具结果、供应商用量与历史回放");
}
