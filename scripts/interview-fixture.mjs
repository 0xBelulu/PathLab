import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { searchCall, toolCall } from "./helpers/fixture-llm.mjs";

const path = "/api/atlas/interview";
const early = "测试采访提前写卡";
const hold = "测试采访处理中重置";
const design = "想试做一份社区活动海报";
const correction = "我想做网页，不是做海报";
const sameDirection = "还是想做一个个人网页";
const liveAnswer = "每周能留三个小时";
const plainAnswer = "平时看过教程，还没做过作品";
const thought = "先看你能安排的时间，再选一个够小、可以动手的起点。";
const opening = "想先聊你的哪一面，好让小山帮你找到下一站？";
const growingDirection = "想找几种能在家动手的种植项目";
const unavailableDirection = "想试试自然观察";
const refreshDirections = "换一批方向";
const growingQuery = "居家小型种植 窗边育苗 香草 入门项目";
const unavailableQuery = "自然观察 入门 实践项目";
const newDirectionsQuery = "城市自然观察 鸟类 物候 记录项目";
const growingOptions = ["窗边育苗 · 记录一周出芽情况", "厨房香草 · 养出能摘的第一茬"];
const newOptions = ["街区观鸟 · 记下三种常见鸟", "物候观察 · 给一棵树做生长日记"];
const directionQuestion = "你对哪件事更感兴趣？";
const timeQuestion = "你一周大概能留多少时间？";
const timeOptions = ["一小时左右", "两三个小时", "还不确定"];
const timeItem = { label: "能留多少时间", type: "single_choice", question: timeQuestion, options: timeOptions };
export const interviewDirectionSearches = new Map([
  [growingQuery, { Title: "居家种植实践", ContentText: "从窗边育苗和盆栽香草开始。", Url: "https://example.com/grow" }],
  [unavailableQuery, null],
  [newDirectionsQuery, { Title: "城市自然观察项目", ContentText: "入门可先试街区观鸟或记录一棵树的物候。", Url: "https://example.com/nature" }],
]);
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
  const isAnswer = ({ role, content }) => role === "user" && /^第 \d+ 轮的回答\n/.test(content);
  const currentIndex = input.messages.findLastIndex(isAnswer);
  const toolResult = input.messages.slice(currentIndex + 1).findLast(({ role }) => role === "tool");
  const answers = userMessages.filter(isAnswer)
    .map(({ content }) => content.slice(content.indexOf("\n") + 1).split("\n\n当时的采访回复（历史摘要）\n")[0]);
  const lastAnswer = answers.at(-1);
  const typedSelection = [directionQuestion, opening].find((question) => lastAnswer?.startsWith(question + "\n"));
  const latest = typedSelection ? lastAnswer.split("\n")[1] : lastAnswer;
  const rounds = answers.length;
  const openingQuestion = rounds === 1 ? openingQuestions.get(latest) : undefined;
  assert.ok(system.includes(`界面先展示的开场问题：${opening}`));
  if (openingQuestion) {
    assert.ok(system.includes(`用户选了开场方向「${latest}」`));
    assert.ok(system.includes(openingQuestion));
  } else if (rounds === 1) {
    assert.match(system, /用户自行填写了开场回答/);
  } else {
    assert.doesNotMatch(system, /用户选了开场方向|用户自行填写了开场回答/);
  }
  const alreadyRecommended = system.includes("已有题卡：");
  const picked = latest === growingOptions[0];
  const refreshing = latest === refreshDirections;
  const query = latest === growingDirection ? growingQuery : latest === unavailableDirection ? unavailableQuery
    : refreshing ? newDirectionsQuery : undefined;
  const thinking = ["low", "high", "max"].includes(input.reasoning_effort);
  assert.equal(typeof input.stream, "boolean");
  const liveInterview = input.stream && latest === liveAnswer;
  const expectedTools = [...(!openingQuestion && !picked ? ["search_web"] : []),
    ...(!refreshing && (rounds >= 3 || alreadyRecommended) ? ["recommend_next_stops"] : []), "ask_user_question"];
  assert.deepEqual(input.tools?.map(({ function: { name } }) => name) ?? [], expectedTools);
  if (input.tools) assert.equal(input.tool_choice, "auto");
  if (thinking && input.tools) {
    assert.equal(input.tool_choice, "auto");
    assert.equal(input.max_tokens, undefined);
    assert.deepEqual(input.messages.slice(0, 2).map(({ role }) => role), ["system", "user"]);
    if (toolResult) assert.ok(input.messages.at(-2).reasoning_content);
  }

  const personalPage = latest === correction || latest === sameDirection;
  const recommend = latest === early && !toolResult || personalPage || picked || (!alreadyRecommended && rounds === 3 && answers[0] === design);
  const recommendation = { recommendations: [{
    question: picked ? "第一次在窗边育苗怎么开始？"
      : personalPage ? "每周三小时，怎么开始做一个个人网页？" : "每周三小时，可以从什么设计小项目开始？",
    reason: "把第一次尝试控制在你能安排的时间内。", sourceTurns: latest === correction && !toolResult ? [999] : rounds === 1 ? [1] : [1, rounds],
  }] };
  if (latest === correction && toolResult) assert.match(toolResult.content, /sourceTurns/);
  let message = recommend ? {
    role: "assistant", ...(picked && thinking ? { content: JSON.stringify(recommendation) }
      : { content: null, tool_calls: [toolCall("next-stop", "recommend_next_stops", recommendation)] }),
  } : { role: "assistant", content: alreadyRecommended ? "好，想继续时再来跟我聊。" : JSON.stringify(questions[Math.min(rounds, questions.length) - 1]) };
  if (openingQuestion) message = { role: "assistant", content: openingQuestion };
  if (rounds === 1 && latest === design) message = { role: "assistant", content: null, tool_calls: [
    toolCall("interview-questions", "ask_user_question", { intro: "先从一件能完成的小作品聊起。", items: [
      { label: "先试什么", type: "single_choice", question: questions[0].text, options: questions[0].options },
      timeItem,
    ] }),
  ] };
  if (latest === plainAnswer) message = { role: "assistant", content: repairedModel
    ? questions[1].text + "\n快捷选项：选项格式有误" : " " };
  if (query) {
    if (!toolResult) message = { role: "assistant", content: null, tool_calls: [searchCall("direction-search", "search_web", query)] };
    else if (latest === growingDirection && !toolResult.content.includes("interview_reply_invalid")) {
      assert.equal(JSON.parse(toolResult.content).items[0].url, "https://example.com/grow");
      message = { role: "assistant", content: null, tool_calls: [toolCall("premature-stop", "recommend_next_stops", recommendation)] };
    } else if (latest === unavailableDirection) {
      assert.equal(JSON.parse(toolResult.content).error.code, "upstream_request");
      message = { role: "assistant", content: "这次搜索没有成功。你更想在城市周边还是在家附近观察？" };
    } else {
      const options = refreshing ? newOptions : growingOptions;
      message = { role: "assistant", content: null, tool_calls: [toolCall("direction-questions", "ask_user_question", {
        intro: "这两件事可以从一个周末开始。", items: [
          { label: "想试哪件事", type: "single_choice", question: directionQuestion, options },
          timeItem,
        ],
      })] };
    }
  }
  if (thinking || liveInterview) message.reasoning_content = thought;
  return { holdInterview: latest === hold, liveInterview, output: { id: `interview-${index}`, model: input.model,
    choices: [{ message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }], usage: { prompt_tokens: 30, completion_tokens: 10 } } };
}

export async function verifyInterview({ origin, cookie, otherCookie, directionCookie, signInAgain, request, post, calls, searches, multi, saveLegacyFeedback }) {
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
  const switchBranch = (revision, branchId, session = cookie) =>
    post(origin, path, { revision, action: "switch_branch", branchId }, session);
  const reset = (revision, session = cookie) => request(origin, path, session, "DELETE", { revision }).then(data);
  function empty(snapshot) {
    assert.equal(snapshot.rounds, 0);
    assert.equal(snapshot.phase, "interview");
    assert.deepEqual(snapshot.turns, []);
    assert.deepEqual(snapshot.recommendations, []);
  }

  assert.equal((await request(origin, path)).status, 401);
  empty(await read());
  let snapshot = await data(await submit(0, early));
  assert.deepEqual(snapshot.recommendations, []);
  assert.equal(snapshot.turns[0].work.events.find(({ type }) => type === "tool.finish").error.code, "unknown_tool");
  snapshot = await reset(snapshot.revision);
  empty(snapshot);
  if (multi) {
    const beforeInvalid = calls.length;
    assert.equal((await data(await submit(snapshot.revision, design, { modelId: "missing" }), 400)).error.code, "invalid_model");
    assert.equal((await data(await submit(snapshot.revision, design, { modelId: "generic", reasoningLevel: "max" }), 400)).error.code, "invalid_reasoning");
    assert.equal(calls.length, beforeInvalid);
  }
  snapshot = await data(await submit(snapshot.revision, design, multi ? { modelId: "backup", reasoningLevel: "low" } : undefined));
  assert.equal(snapshot.rounds, 1);
  assert.deepEqual(snapshot.recommendations, []);
  assert.equal(snapshot.turns.at(-1).reply.questions.length, 2);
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
  assert.equal(repaired[0].input, undefined);
  assert.equal(repaired[2].input.messages[repaired[2].historyLength + 1].content, `第 2 轮的回答\n${plainAnswer}`);
  assert.deepEqual(repaired[2].input.messages, calls.at(-1).input.messages);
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
  const priorMessages = snapshot.turns.at(-1).work.modelMessages;
  snapshot = await data(await submit(snapshot.revision, "谢谢，先这样", multi ? { modelId: "deepseek", reasoningLevel: "high" } : undefined));
  assert.equal(snapshot.phase, "recommended");
  assert.equal(snapshot.rounds, 3);
  assert.deepEqual(snapshot.recommendations, initialRecommendations);
  const chatRequest = snapshot.turns.at(-1).work.events.findLast(({ type }) => type === "model.start");
  assert.deepEqual(chatRequest.input, calls.at(-1).input);
  assert.deepEqual(chatRequest.input.messages.slice(1 + chatRequest.historyLength - priorMessages.length, -1), priorMessages);
  if (multi) assert.ok(priorMessages.some(({ reasoning_content }) => reasoning_content === thought));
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
  const original = snapshot;
  const editedAnswer = "我只看过介绍，想先从小练习做起。";
  const edit = { targetTurnId: second.id };
  assert.equal((await data(await submit(original.revision - 1, editedAnswer, edit), 409)).error.code, "interview_changed");
  assert.equal((await data(await submit(other.revision, editedAnswer, edit, otherCookie), 404)).error.code, "interview_turn_missing");
  if (multi) {
    assert.equal((await data(await submit(original.revision, editedAnswer, { ...edit, modelId: "missing" }), 400)).error.code, "invalid_model");
    assert.deepEqual(await read(), original, "failed edits keep the original transcript and recommendations active");
  }
  const edited = await data(await submit(original.revision, editedAnswer, edit));
  assert.equal(edited.revision, original.revision + 1);
  assert.deepEqual(edited.turns.map(({ answer }) => answer), [first.answer, editedAnswer]);
  assert.deepEqual(edited.recommendations, []);
  assert.equal(edited.phase, "interview");
  assert.equal(edited.rounds, 2);
  assert.doesNotMatch(JSON.stringify(calls.at(-1).input.messages), /平时看过教程|我想做网页/);
  assert.deepEqual(edited.turnVersions[1], { index: 1, ids: ["original", edited.branchId] });
  assert.deepEqual(await read(await signInAgain()), edited);
  const beforeSwitch = calls.length;
  assert.equal((await data(await switchBranch(other.revision, edited.branchId, otherCookie), 404)).error.code, "interview_branch_missing");
  snapshot = await data(await switchBranch(edited.revision, "original"));
  assert.deepEqual(snapshot.turns, original.turns);
  assert.deepEqual(snapshot.recommendations, recommendations);
  assert.deepEqual(snapshot.turnVersions[1], { index: 0, ids: ["original", edited.branchId] });
  assert.equal(calls.length, beforeSwitch);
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
  assert.deepEqual(snapshot.otherBranches, [{ id: edited.branchId, title: editedAnswer }]);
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
    assert.equal((await data(await switchBranch(snapshot.revision, edited.branchId), 404)).error.code, "interview_branch_missing");
  } finally {
    calls.findLast(({ releaseInterview }) => releaseInterview)?.releaseInterview();
    assert.equal((await data(await pending, 409)).error.code, "interview_changed");
  }
  assert.deepEqual(await read(), snapshot);

  // 方向阶段使用另一账号，以免和上面的历史与编辑用例共用采访限流窗口。
  snapshot = await read(directionCookie);
  for (const answer of ["最近开始留意身边的街道", "我在看几个方向", "想先做个小作品", "每周大约能留三小时"]) {
    snapshot = await data(await submit(snapshot.revision, answer, undefined, directionCookie));
    assert.deepEqual(snapshot.recommendations, []);
  }
  const searchStart = searches.length;
  const directionsResponse = await submit(snapshot.revision, growingDirection, { stream: true,
    ...(multi && { modelId: "deepseek", reasoningLevel: "max" }) }, directionCookie);
  assert.equal(directionsResponse.status, 200);
  const directionEvents = (await directionsResponse.text()).trim().split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line));
  assert.equal(directionEvents.at(-1).type, "interview.end", JSON.stringify(directionEvents.at(-1)));
  assert.deepEqual(searches.slice(searchStart), ["/zhihu/global_search"]);
  const webStart = directionEvents.findIndex(({ type, name }) => type === "tool.start" && name === "search_web");
  assert.ok(webStart > 0);
  assert.equal(directionEvents[webStart + 1].type, "tool.finish");
  assert.equal(directionEvents[webStart + 1].output.items[0].url, "https://example.com/grow");
  assert.equal(directionEvents[webStart + 2].type, "model.start", "read-only search result arrives before the next model request");
  assert.match(directionEvents.find(({ error }) => error)?.error?.message, /等下一轮回答再推荐/);
  snapshot = directionEvents.at(-1).snapshot;
  assert.equal(snapshot.rounds, 5);
  assert.equal(snapshot.phase, "interview");
  assert.deepEqual(snapshot.recommendations, []);
  assert.deepEqual(snapshot.turns.at(-1).reply.questions[0].options, [...growingOptions, refreshDirections]);
  assert.deepEqual(snapshot.turns.at(-1).reply.questions[1], timeItem);
  assert.equal(snapshot.turns.at(-1).work.directionChoices, true);
  assert.deepEqual(await read(directionCookie), snapshot);

  const selectedDirections = [{ question: directionQuestion, answer: growingOptions[0] },
    { question: timeQuestion, answer: { choices: [], custom: "周末能留出半天" } }];
  const note = "希望在周末做。";
  snapshot = await data(await submit(snapshot.revision, note, { answers: selectedDirections,
    ...(multi && { modelId: "deepseek", reasoningLevel: "max" }) }, directionCookie));
  assert.deepEqual(snapshot.turns.at(-1).response, { text: note, answers: selectedDirections });
  assert.match(snapshot.turns.at(-1).answer, /你一周大概能留多少时间？\n周末能留出半天/);
  assert.deepEqual((await read(directionCookie)).turns.at(-1).response, { text: note, answers: selectedDirections });
  assert.equal(snapshot.rounds, 6);
  assert.equal(snapshot.phase, "recommended");
  assert.equal(snapshot.recommendations[0].question, "第一次在窗边育苗怎么开始？");
  assert.deepEqual(snapshot.recommendations[0].sourceTurns, [1, 6]);
  assert.deepEqual(searches.slice(searchStart), ["/zhihu/global_search"]);
  if (multi) {
    assert.equal(calls.at(-1).input.reasoning_effort, "max");
    assert.equal(calls.at(-1).output.choices[0].finish_reason, "stop");
  }

  const failedSearchStart = searches.length;
  other = await data(await submit(other.revision, unavailableDirection, multi ? { modelId: "generic" } : undefined, otherCookie));
  assert.equal(other.rounds, 1);
  assert.match(other.turns[0].reply.text, /搜索没有成功/);
  assert.deepEqual(other.turns[0].reply.options, [refreshDirections]);
  assert.deepEqual(other.recommendations, []);
  other = await data(await submit(other.revision, refreshDirections, multi ? { modelId: "generic" } : undefined, otherCookie));
  assert.deepEqual(other.turns.at(-1).reply.questions[0].options, [...newOptions, refreshDirections]);
  assert.deepEqual(other.recommendations, []);
  assert.deepEqual(searches.slice(failedSearchStart), ["/zhihu/global_search", "/zhihu/global_search"]);
  console.log("PASS  地图采访联网选方向、历史兼容、编辑分支、切换与撤回、并发保护");
}
