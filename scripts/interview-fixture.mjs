import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { toolCall } from "./helpers/fixture-llm.mjs";

const path = "/api/atlas/interview";
const early = "测试采访提前写卡";
const hold = "测试采访处理中重置";
const design = "想试试设计";
const correction = "我想做网页，不是做海报";
const sameDirection = "还是想做一个个人网页";
const liveAnswer = "每周能留三个小时";
const plainAnswer = "平时看过教程，还没做过作品";
const thought = "先看你能安排的时间，再选一个够小、可以动手的起点。";
const opening = "你想让小山先认识你的哪一面？";
const openingQuestions = new Map([
  ["我走过的路", "回头看，有没有一件事让你后来走上了一条不一样的路？"],
  ["我喜欢做的事", "最近有没有一件事，没人催你，你还是愿意花时间做？"],
  ["我做选择时在意的事", "上次你在两件事之间拿不定主意，最后是什么让你选定的？"],
  ["我接下来想试的事", "有没有一件事，你已经想了几次，最近想试上一小步？"],
]);
const questions = [
  { text: "你希望先做出一个小作品，还是想先看看别人怎么开始？", options: ["先完成一个小作品", "先看看别人的经历"] },
  { text: "你一周大概能给这件事留多少时间？", options: ["一小时左右", "三小时左右", "还不确定"] },
  { text: "你已经试过些什么？", options: ["只看过一些介绍", "动手做过一点", "还没开始"] },
  { text: "接下来想先试哪个方向？", options: ["做点设计", "试着写作", "把一门课学好"] },
];

export function interviewResponse(input, index) {
  const system = input.messages[0]?.content;
  if (!system?.startsWith("你是 PathLab 地图上的小山。")) return;
  const userMessages = input.messages.filter(({ role }) => role === "user");
  const repairedModel = userMessages.at(-1).content.startsWith("上次");
  const toolResult = input.messages.findLast(({ role }) => role === "tool");
  const transcript = userMessages[0].content.startsWith("{") ? JSON.parse(userMessages[0].content) : undefined;
  const answers = transcript ? [...transcript.history, transcript.current].map(({ answer }) => answer)
    : userMessages.filter(({ content }) => /^第 \d+ 轮的回答\n/.test(content))
      .map(({ content }) => content.split("\n").slice(1).join("\n"));
  const latest = answers.at(-1);
  const rounds = answers.length;
  const openingQuestion = rounds === 1 ? openingQuestions.get(latest) : undefined;
  assert.equal(transcript ? transcript.opening : input.messages[1].content, opening);
  if (openingQuestion) {
    assert.ok(system.includes(`用户选了开场方向「${latest}」`));
    assert.ok(system.includes(openingQuestion));
  } else if (rounds === 1) {
    assert.match(system, /用户自行填写了开场回答/);
  } else {
    assert.doesNotMatch(system, /用户选了开场方向|用户自行填写了开场回答/);
  }
  const alreadyRecommended = system.includes("已有题卡：");
  const force = !alreadyRecommended && rounds === 5;
  const thinking = ["low", "high", "max"].includes(input.reasoning_effort);
  assert.equal(typeof input.stream, "boolean");
  const liveInterview = input.stream && latest === liveAnswer;
  if (rounds < 3) assert.equal(input.tools, undefined);
  else assert.deepEqual(input.tools?.map(({ function: { name } }) => name), ["recommend_next_stops"]);
  if (thinking && input.tools) {
    assert.equal(input.tool_choice, "auto");
    assert.equal(input.max_tokens, undefined);
    assert.deepEqual(input.messages.slice(0, 2).map(({ role }) => role), ["system", "user"]);
    if (toolResult) assert.ok(input.messages.at(-2).reasoning_content);
  }
  if (force && !thinking) assert.deepEqual(input.tool_choice, { type: "function", function: { name: "recommend_next_stops" } });

  const personalPage = latest === correction || latest === sameDirection;
  const recommend = latest === early || personalPage || (!alreadyRecommended && (force || rounds === 3 && answers[0] === design));
  const recommendation = { recommendations: [{
    question: personalPage ? "每周三小时，怎么开始做一个个人网页？" : "每周三小时，可以从什么设计小项目开始？",
    reason: "把第一次尝试控制在你能安排的时间内。", sourceTurns: latest === correction && !toolResult ? [999] : rounds === 1 ? [1] : [1, rounds],
  }] };
  if (latest === correction && toolResult) assert.match(toolResult.content, /sourceTurns/);
  let message = recommend ? {
    role: "assistant", ...(force && thinking ? { content: JSON.stringify(recommendation) }
      : { content: null, tool_calls: [toolCall("next-stop", "recommend_next_stops", recommendation)] }),
  } : { role: "assistant", content: alreadyRecommended ? "好，想继续时再来跟我聊。" : JSON.stringify(questions[Math.min(rounds, questions.length) - 1]) };
  if (openingQuestion) message = { role: "assistant", content: openingQuestion };
  if (latest === plainAnswer) message = { role: "assistant", content: repairedModel
    ? questions[1].text + "\n快捷选项：选项格式有误" : " " };
  if (thinking || liveInterview) message.reasoning_content = thought;
  return { holdInterview: latest === hold, liveInterview, output: { id: `interview-${index}`, model: input.model,
    choices: [{ message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }], usage: { prompt_tokens: 30, completion_tokens: 10 } } };
}

export async function verifyInterview({ origin, cookie, otherCookie, signInAgain, request, post, calls, multi, saveLegacyFeedback }) {
  async function data(response, status = 200) {
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }
  const read = (session = cookie) => request(origin, path, session).then(data);
  const submit = (revision, text, model, session = cookie) =>
    post(origin, path, { revision, operationId: randomUUID(), action: "answer", text, ...model }, session);
  const revert = (revision, targetTurnId, session = cookie) =>
    post(origin, path, { revision, action: "revert", targetTurnId }, session);
  const reset = (revision, session = cookie) => request(origin, path, session, "DELETE", { revision }).then(data);
  function empty(snapshot) {
    assert.equal(snapshot.rounds, 0);
    assert.equal(snapshot.phase, "interview");
    assert.deepEqual(snapshot.turns, []);
    assert.deepEqual(snapshot.recommendations, []);
  }

  assert.equal((await request(origin, path)).status, 401);
  empty(await read());
  assert.equal((await data(await submit(0, early), 502)).error.code, "tool_batch_limit");
  empty(await read());
  if (multi) {
    const beforeInvalid = calls.length;
    assert.equal((await data(await submit(0, design, { modelId: "missing" }), 400)).error.code, "invalid_model");
    assert.equal((await data(await submit(0, design, { modelId: "generic", reasoningLevel: "max" }), 400)).error.code, "invalid_reasoning");
    assert.equal(calls.length, beforeInvalid);
  }
  let snapshot = await data(await submit(0, design, multi ? { modelId: "backup", reasoningLevel: "low" } : undefined));
  assert.equal(snapshot.rounds, 1);
  assert.deepEqual(snapshot.recommendations, []);
  assert.ok(snapshot.turns.at(-1).reply.options.length);
  assert.equal(snapshot.turns[0].work.openingText, opening);
  if (multi) {
    assert.equal(calls.at(-1).input.model, "deepseek-alt");
    assert.equal(calls.at(-1).input.reasoning_effort, "low");
    assert.deepEqual(snapshot.turns.at(-1).work.modelSelection, { modelId: "backup", reasoningLevel: "low" });
  }
  snapshot = await data(await submit(snapshot.revision, plainAnswer, multi ? { modelId: "generic" } : undefined));
  assert.equal(snapshot.rounds, 2);
  assert.deepEqual(snapshot.recommendations, []);
  assert.deepEqual(snapshot.turns.at(-1).reply, { text: questions[1].text, options: [] });
  const repaired = snapshot.turns.at(-1).work.events;
  assert.deepEqual(repaired.map(({ type }) => type), ["model.start", "model.finish", "model.start", "model.finish"]);
  assert.equal(repaired[1].error.code, "upstream_response");
  assert.equal(repaired[3].error, undefined);
  assert.equal(repaired[2].input.messages[repaired[2].historyLength + 1].content, plainAnswer);
  if (multi) {
    assert.equal(calls.at(-1).input.model, "generic-chat");
    assert.equal(calls.at(-1).input.reasoning_effort, undefined);
    assert.deepEqual(snapshot.turns.at(-1).work.modelSelection, { modelId: "generic", reasoningLevel: null });
  }
  const third = { revision: snapshot.revision, operationId: randomUUID(), action: "answer", text: liveAnswer, stream: true,
    ...(multi && { modelId: "deepseek", reasoningLevel: "high" }) };
  const response = await post(origin, path, third, cookie);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /application\/x-ndjson/);
  const lines = createInterface({ input: Readable.fromWeb(response.body), crlfDelay: Infinity });
  const events = lines[Symbol.asyncIterator]();
  async function nextEvent(matches) {
    for (;;) {
      const { value: line, done } = await events.next();
      assert.ok(!done, "Missing interview stream event");
      if (!line.trim()) continue;
      const event = JSON.parse(line);
      assert.notEqual(event.type, "interview.error", JSON.stringify(event));
      if (matches(event)) return event;
      assert.notEqual(event.type, "interview.end", "A live event must arrive before the turn ends");
    }
  }
  try {
    const started = await nextEvent(({ type }) => type === "model.start");
    const thinking = await nextEvent(({ type, update }) => type === "model.stream" && update.kind === "reasoning");
    assert.equal(thinking.update.text, thought.slice(0, 7));
    assert.equal(started.input.messages[0].content, calls.at(-1).input.messages[0].content);
    assert.deepEqual(await read(), snapshot);
    calls.at(-1).releaseInterviewThought();
    await nextEvent(({ type, update }) => type === "model.stream" && update.kind === "phase" && update.phase === "tool_arguments");
    assert.deepEqual(await read(), snapshot);
    calls.at(-1).releaseInterviewTool();
    const tool = await nextEvent(({ type }) => type === "tool.start");
    assert.equal(tool.name, "recommend_next_stops");
    assert.equal((await nextEvent(({ type }) => type === "tool.finish")).id, tool.id);
    snapshot = (await nextEvent(({ type }) => type === "interview.end")).snapshot;
  } finally {
    calls.at(-1)?.releaseInterviewThought?.();
    calls.at(-1)?.releaseInterviewTool?.();
    lines.close();
  }
  assert.equal(snapshot.rounds, 3);
  assert.equal(snapshot.phase, "recommended");
  assert.equal(snapshot.recommendations[0].question, "每周三小时，可以从什么设计小项目开始？");
  assert.deepEqual(snapshot.turns.at(-1).reply, { text: "我把适合你的「下一站」放到右边了。", options: [] });
  assert.equal(snapshot.turns.at(-1).work.events.find(({ type }) => type === "model.finish").output.choices[0].message.reasoning_content, thought);
  assert.deepEqual(snapshot.turns.at(-1).work.recommendations, snapshot.recommendations);
  if (multi) {
    assert.equal(calls.at(-1).input.reasoning_effort, "high");
    assert.deepEqual(snapshot.turns.at(-1).work.modelSelection, { modelId: "deepseek", reasoningLevel: "high" });
  }
  const beforeDuplicate = calls.length;
  assert.deepEqual(await data(await post(origin, path, third, cookie)), snapshot);
  assert.equal(calls.length, beforeDuplicate);
  assert.deepEqual(await read(await signInAgain()), snapshot);
  let other = await read(otherCookie);
  empty(other);
  for (const [direction, question] of openingQuestions) {
    other = await data(await submit(other.revision, direction, undefined, otherCookie));
    assert.equal(other.rounds, 1);
    assert.equal(other.turns[0].answer, direction);
    assert.deepEqual(other.turns[0].reply, { text: question, options: [] });
    assert.equal(other.turns[0].work.openingText, opening);
    assert.equal(other.turns[0].work.events[0].input.messages[0].content, calls.at(-1).input.messages[0].content);
    assert.deepEqual(other.recommendations, []);
    other = await data(await revert(other.revision, other.turns[0].id, otherCookie));
    empty(other);
  }

  await saveLegacyFeedback(snapshot.revision);
  assert.deepEqual(await read(), snapshot);
  const initialRecommendations = snapshot.recommendations;
  snapshot = await data(await submit(snapshot.revision, "谢谢，先这样"));
  assert.equal(snapshot.phase, "recommended");
  assert.equal(snapshot.rounds, 3);
  assert.deepEqual(snapshot.recommendations, initialRecommendations);
  snapshot = await data(await submit(snapshot.revision, correction));
  assert.equal(snapshot.phase, "recommended");
  assert.match(snapshot.recommendations[0].question, /个人网页/);
  assert.equal(snapshot.turns.at(-1).answer, correction);
  assert.deepEqual(snapshot.turns.at(-1).reply, { text: "我调整了右边的「下一站」。", options: [] });
  const toolReceipts = snapshot.turns.at(-1).work.events.filter(({ type }) => type === "tool.finish");
  assert.match(toolReceipts[0].error.message, /sourceTurns/);
  assert.deepEqual(toolReceipts[1].output.recommendations, snapshot.recommendations);
  const recommendations = snapshot.recommendations;
  snapshot = await data(await submit(snapshot.revision, sameDirection));
  assert.deepEqual(snapshot.recommendations, recommendations);
  assert.equal(snapshot.phase, "recommended");
  assert.equal(snapshot.turns.at(-1).work.recommendationUnchanged, true);
  assert.deepEqual(snapshot.turns.at(-1).reply, { text: "眼下的题目还能从这个方向继续。", options: [] });
  const [first, second, thirdTurn, chatted, adjusted, continued] = snapshot.turns;
  assert.equal((await data(await revert(snapshot.revision - 1, continued.id), 409)).error.code, "interview_changed");
  assert.equal((await data(await revert(snapshot.revision, "missing"), 404)).error.code, "interview_turn_missing");
  assert.equal((await data(await revert(other.revision, continued.id, otherCookie), 404)).error.code, "interview_turn_missing");
  const beforeRevert = snapshot.revision;
  const beforeRevertCalls = calls.length;
  snapshot = await data(await revert(snapshot.revision, continued.id));
  assert.equal(snapshot.revision, beforeRevert + 1);
  assert.equal(snapshot.phase, "recommended");
  assert.deepEqual(snapshot.turns.map(({ id }) => id), [first.id, second.id, thirdTurn.id, chatted.id, adjusted.id]);
  assert.deepEqual(snapshot.recommendations, recommendations);
  snapshot = await data(await revert(snapshot.revision, adjusted.id));
  assert.equal(snapshot.phase, "recommended");
  assert.equal(snapshot.rounds, 3);
  assert.deepEqual(snapshot.recommendations, thirdTurn.work.recommendations);
  snapshot = await data(await revert(snapshot.revision, second.id));
  assert.equal(snapshot.phase, "interview");
  assert.equal(snapshot.rounds, 1);
  assert.deepEqual(snapshot.recommendations, []);
  assert.deepEqual(snapshot.turns, [first]);
  assert.deepEqual(await read(await signInAgain()), snapshot);
  assert.equal(calls.length, beforeRevertCalls);

  const pending = submit(snapshot.revision, hold);
  try {
    const deadline = Date.now() + 5_000;
    while (!calls.some(({ releaseInterview }) => releaseInterview) && Date.now() < deadline) await delay(20);
    assert.ok(calls.some(({ releaseInterview }) => releaseInterview), "The model request is waiting while the reset runs");
    assert.equal((await data(await submit(snapshot.revision, "并发回答"), 409)).error.code, "interview_busy");
    assert.equal((await data(await revert(snapshot.revision, first.id), 409)).error.code, "interview_busy");
    assert.deepEqual(await read(), snapshot);
    snapshot = await reset(snapshot.revision);
    empty(snapshot);
  } finally {
    calls.findLast(({ releaseInterview }) => releaseInterview)?.releaseInterview();
    assert.equal((await data(await pending, 409)).error.code, "interview_changed");
  }
  assert.deepEqual(await read(), snapshot);

  for (const answer of ["最近开始留意身边的街道", "我在看几个方向", "想先做个小作品", "每周大约能留三小时"]) {
    snapshot = await data(await submit(snapshot.revision, answer));
    assert.deepEqual(snapshot.recommendations, []);
  }
  snapshot = await data(await submit(snapshot.revision, "先从设计开始", multi ? { modelId: "deepseek", reasoningLevel: "max" } : undefined));
  assert.equal(snapshot.rounds, 5);
  assert.equal(snapshot.phase, "recommended");
  assert.ok(snapshot.recommendations.length);
  if (multi) {
    assert.equal(calls.at(-1).input.reasoning_effort, "max");
    assert.equal(calls.at(-1).output.choices[0].finish_reason, "stop");
  }
  console.log("PASS  地图采访开场、推荐后直接续聊、历史推荐兼容、逐轮撤回、账号隔离和并发保护");
}
