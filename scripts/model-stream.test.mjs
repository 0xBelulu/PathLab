import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentTestEnv } from "./helpers/agent-test-env.mjs";

const {
  answerFromDraft,
  emptyQuestionDraft,
  questionDraftKey,
  require,
  transpiledRequire,
  environment,
  ApiError,
  llmOptions,
  llmSettings,
  search,
  parseModelJson,
  CardDraftTracker,
  modelStream,
  recordProbe,
  replayPlayer,
  replayTimeline,
  createDebugSession,
  debugEnabled,
  parseQuestions,
  validateQuestionAnswers,
  createConversation,
  resumableRunId,
  createProbeStream,
  callExperienceTool,
  canvasCheckpoint,
  resolveCanvasAction,
  registerSources,
  callModel,
  runProbe,
  HistoryPanel,
  CanvasQuestionCard,
  StageButton,
  QuestionsForm,
  api,
  probeRecovery,
  readProbe,
  readProbeTurn,
  localHistory,
  Workbench,
  applyReplayStep,
  reduceChat,
  InlineCall,
  writtenCanvasQuestions,
  ConversationQuestion,
  ModelDraftRows,
  modelDraftActivity,
  ExperienceGallery,
  experienceAvatar,
  AgentStatus,
  QuotaIndicator,
  contextSegments,
  diffSegments,
  buildSnapshot,
  initialSnapshot,
  summarizeModelUsage,
  completedModelCalls,
  React,
  renderToStaticMarkup,
  settings,
  source,
  searchOutput,
  withFetch,
  withFetchImpl
} = createAgentTestEnv(import.meta.url);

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


test("card draft prefixes count closed objects and locate a split, escaped detail without parsing the whole JSON", () => {
  const tracker = new CardDraftTracker();
  const first = { nickname: '括号 } 和引号 "' };
  const prefix = '{"groups":[{"people":[' + JSON.stringify(first)
    + ',{"sec\\u0074ions":[{"text":' + JSON.stringify('第一段含有 } 、\\ 和 🧭').slice(0, -1);
  let progress;
  // A provider event can even end between the two halves of an emoji.
  for (const char of prefix.split("")) progress = tracker.append(char);
  const writing = tracker.preview;
  assert.deepEqual(writing, [{ index: 0, people: [{ index: 0, ...first, complete: true }] }]);
  assert.deepEqual(progress, {
    argumentChars: Array.from(prefix).length, groups: 0, people: 1,
    operation: "groups", group: 1, person: 2, field: "sections", section: 1,
  });
  const suffix = '"}]}],"title":"类别"}]}';
  assert.deepEqual(tracker.append(suffix), {
    argumentChars: Array.from(prefix + suffix).length, groups: 1, people: 2,
  });
  assert.equal(tracker.preview[0].title, "类别");
  assert.equal(writing[0].title, undefined);
  const malformed = '{"groups":[{"people":[{},]}]}';
  assert.deepEqual(new CardDraftTracker().append(malformed), { argumentChars: malformed.length, groups: 0, people: 0 });
  assert.equal(new CardDraftTracker().append('{"update":[{"summary":"写到一半').operation, "update");
  assert.equal(new CardDraftTracker().append('{"remove":["人').operation, "remove");
  const mixed = new CardDraftTracker();
  const labPrefix = '{"groups":[{"people":[{}]}],"experiments":[{},{"inputs":[{"label":"陪';
  assert.deepEqual(mixed.append(labPrefix), {
    argumentChars: labPrefix.length, operation: "experiments", groups: 1, people: 1, experiments: 1,
    experiment: 2, experimentField: "inputs",
  });
  const labSuffix = '伴"}]}]}';
  assert.deepEqual(mixed.append(labSuffix), {
    argumentChars: (labPrefix + labSuffix).length, groups: 1, people: 1, experiments: 2,
  });
  const delivery = new CardDraftTracker();
  const deliveryPrefix = '{"groups":[{"people":[{}]}],"continuations":[{"invitation":"下一步';
  assert.deepEqual(delivery.append(deliveryPrefix), {
    argumentChars: deliveryPrefix.length, groups: 1, people: 1, operation: "continuations",
  });
  const deliverySuffix = '？"}]}';
  assert.deepEqual(delivery.append(deliverySuffix), {
    argumentChars: (deliveryPrefix + deliverySuffix).length, groups: 1, people: 1, continuations: 1,
  });
});

test("live model events publish the first thought and phases immediately and batch interleaved draft progress", ({ mock }) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const events = [];
  const stream = modelStream("model", (event) => events.push(event), true);
  const tool = (index, args, name = "edit_canvas") => stream.receive({ kind: "tool", index, name, arguments: args });

  stream.receive({ kind: "reasoning", text: "甲" });
  assert.equal(events[0].update.text, "甲");
  stream.receive({ kind: "reasoning", text: "乙" });
  stream.receive({ kind: "reasoning", text: "丙" });
  assert.equal(events.length, 1);
  const firstArgs = '{"groups":[{"title":"同城重新找","people":[{"sourceRef":"src","nickname":"小禾"},{"summary":"内容';
  tool(1, firstArgs, "");
  tool(0, '{"update":[');
  tool(1, firstArgs);
  tool(0, '{"update":[{"id":"记录"');
  assert.deepEqual(events.map(({ update }) => update), [
    { kind: "reasoning", text: "甲" },
    { kind: "reasoning", text: "乙丙" },
    { kind: "phase", phase: "tool_arguments" },
  ]);
  mock.timers.tick(100);
  const drafts = events.slice(3).map(({ update }) => update);
  assert.deepEqual(drafts.map(({ index }) => index), [0, 1]);
  assert.equal(drafts[0].progress.operation, "update");
  assert.equal(drafts[1].progress.people, 1);
  assert.equal(drafts[1].progress.field, "summary");
  assert.deepEqual(drafts[1].paths, [{ index: 0, title: "同城重新找", people: [{ index: 0, sourceRef: "src", nickname: "小禾", complete: true }] }]);
  const beforeContinuation = events.length;
  tool(3, '{"invitation":"要不要', "offer_continuation");
  assert.deepEqual(events.slice(beforeContinuation).map(({ update }) => update), [{ kind: "continuation_draft", index: 3 }]);
  tool(1, firstArgs + '"}]}]}');
  stream.receive({ kind: "finishing" });
  stream.flush();
  assert.equal(events.at(-2).update.progress.people, 2);
  assert.equal(events.at(-2).update.paths, undefined, "unchanged previews are not sent again");
  assert.deepEqual(events.at(-1).update, { kind: "phase", phase: "finishing" });

  // 验证多 token 在 100ms 窗口内只触发一次增量解析，不随逐 token 重复扫描 JSON。
  const appended = mock.method(CardDraftTracker.prototype, "append");
  const batched = modelStream("batched", () => {}, true);
  let partial = '{"groups":[{"title":"测试","people":[{"sourceRef":"s","summary":"';
  for (const ch of "连续流式输出的正文片段") batched.receive({ kind: "tool", index: 0, name: "edit_canvas", arguments: (partial += ch) });
  assert.equal(appended.mock.callCount(), 0);
  mock.timers.tick(100);
  assert.equal(appended.mock.callCount(), 1);
  assert.equal(appended.mock.calls[0].arguments[0], partial);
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

