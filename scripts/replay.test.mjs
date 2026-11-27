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

test("replay retains wire snapshots, chronological frame times and a bounded UTF-8 size", () => {
  const run = { runId: "run", startedAt: 100, turnIndex: 0, message: "开始" };
  const recording = recordProbe(run, { message: "开始", ignored: "drop" }, "op");
  const canvas = { type: "experiences.update", experiences: { items: [] } };
  recording.event(JSON.stringify(canvas), 150);
  canvas.experiences.items.push({ title: "下一帧才显示" });
  recording.event(JSON.stringify(canvas), 145);
  const { frames } = JSON.parse(recording.finish());
  assert.deepEqual(frames[0], { type: "request", at: 0, body: { operationId: "op", message: "开始" } });
  assert.deepEqual(frames.map(({ at }) => at), [0, 50, 50]);
  assert.deepEqual(frames[1].event.experiences.items, []);
  assert.deepEqual(frames[2].event.experiences.items, canvas.experiences.items);
  recording.event(JSON.stringify({ type: "assistant.delta", text: "字".repeat(1_400_000) }));
  assert.equal(recording.finish(), undefined);
});


test("replay preserves within-run timing, caps between-run delays and freezes its clock on pause", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const run = (turnIndex, startedAt, duration) => ({
    turnIndex, startedAt, message: "测试",
    frames: [{ type: "request", at: 0 }, { type: "event", at: duration, event: { type: "run.end" } }],
  });
  const steps = replayTimeline({ runs: [run(1, 10, 100), run(2, 20_000, 200)] });
  assert.deepEqual(steps.map(({ at, turnId }) => [at, turnId]), [[0, 2], [100, 2], [700, 3], [900, 3]]);
  const seen = [];
  const statuses = [];
  const player = replayPlayer(steps, (frames) => seen.push(...frames.map(({ at }) => at)), (status) => statuses.push(status),
    { now: Date.now, set: setTimeout, clear: clearTimeout });
  player.play();
  t.mock.timers.tick(50);
  player.pause();
  t.mock.timers.tick(2000);
  assert.deepEqual(seen, [0]);
  player.play();
  t.mock.timers.tick(49);
  assert.deepEqual(seen, [0]);
  t.mock.timers.tick(1);
  assert.deepEqual(seen, [0, 100]);
  t.mock.timers.tick(600);
  t.mock.timers.tick(200);
  assert.deepEqual(seen, [0, 100, 700, 900]);
  assert.deepEqual(statuses, ["playing", "paused", "playing", "finished"]);
  player.restart();
  t.mock.timers.tick(0);
  assert.equal(seen.at(-1), 0);
  player.pause();
  t.mock.timers.tick(1000);
  assert.equal(seen.length, 5);
});


test("older recordings reconstruct draft previews at the original prefix boundaries", () => {
  const prefix = '{"groups":[{"title":"走了🧭，再回来","people":[{"sourceRef":"ref","nickname":';
  const person = '"阿舟","sections":[{"text":"没写完';
  const args = prefix + person + '"}]}]}]}';
  const event = (at, event) => ({ type: "event", at, event });
  const draft = (at, text) => event(at, { type: "model.stream", id: "model",
    update: { kind: "card_progress", index: 0, progress: { argumentChars: Array.from(text).length } } });
  const frames = [draft(300, prefix), draft(600, prefix + person), draft(750, args), event(900, { type: "model.finish", id: "model", output: {
    choices: [{ message: { tool_calls: [{ function: { name: "edit_experiences", arguments: args } }] } }],
  } })];
  const replay = () => replayTimeline({ runs: [{ frames }] }).map(({ at, frame }) => [at, frame.event.update?.paths]);
  const expected = [
    [300, [{ index: 0, title: "走了🧭，再回来", people: [{ index: 0, sourceRef: "ref", complete: false }] }]],
    [600, [{ index: 0, title: "走了🧭，再回来", people: [{ index: 0, sourceRef: "ref", nickname: "阿舟", complete: false }] }]],
    [750, [{ index: 0, title: "走了🧭，再回来", people: [{ index: 0, sourceRef: "ref", nickname: "阿舟", complete: true }] }]],
    [900, undefined],
  ];
  assert.deepEqual(replay(), expected);
  assert.equal(frames[0].event.update.paths, undefined, "the saved recording is immutable");
  frames[1].event.update.paths = [{ index: 0, title: "走了🧭，再回来", people: [{ index: 0, sourceRef: "ref", nickname: "阿舟" }] }];
  assert.deepEqual(replay(), expected, "older preview snapshots can recover the completion frame");
  frames[1].event.update.paths = [];
  assert.deepEqual(replay(), [[300, undefined], [600, []], [750, undefined], [900, undefined]], "recorded invalidation takes precedence");
});


test("seeking rebuilds through the target frame and resumes from the new playhead", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const steps = [0, 100, 300, 300, 800].map((at, id) => ({ at, id }));
  let visible = [];
  let status;
  const player = replayPlayer(steps, (frames, reset) => {
    visible = [...(reset ? [] : visible), ...frames.map(({ id }) => id)];
  }, (value) => { status = value; }, { now: Date.now, set: setTimeout, clear: clearTimeout });
  assert.equal(player.duration, 800);
  player.seek(300);
  assert.equal(player.elapsed(), 300);
  assert.equal(status, "paused");
  assert.deepEqual(visible, [0, 1, 2, 3]);
  player.play();
  t.mock.timers.tick(40);
  assert.equal(player.elapsed(), 340);
  player.seek(50);
  assert.equal(status, "playing");
  assert.deepEqual(visible, [0]);
  t.mock.timers.tick(49);
  assert.deepEqual(visible, [0]);
  t.mock.timers.tick(1);
  assert.deepEqual(visible, [0, 1]);
  player.seek(1000);
  assert.equal(player.elapsed(), 800);
  assert.equal(status, "finished");
  assert.deepEqual(visible, [0, 1, 2, 3, 4]);
  player.seek(-20);
  t.mock.timers.tick(900);
  assert.equal(player.elapsed(), 0);
  assert.equal(status, "paused");
  assert.deepEqual(visible, [0]);
  player.seek(750, true);
  t.mock.timers.tick(50);
  assert.equal(status, "finished");
  assert.deepEqual(visible, [0, 1, 2, 3, 4]);
});


test("seeking rebuilds earlier canvas placeholders from the frames before the playhead", () => {
  const step = (at, event) => ({ at, turnId: 1, message: "开始", frame: { type: "event", at, event } });
  const progress = (at, operation, extra) => step(at, { type: "model.stream", id: "model",
    update: { kind: "card_progress", index: 0, progress: { argumentChars: at, groups: 0, people: 0, operation, ...extra } } });
  const steps = [
    { at: 0, turnId: 1, message: "开始", frame: { type: "request", at: 0, body: {} } },
    step(1, { type: "run.start", conversationId: "conversation", runId: "run" }),
    step(2, { type: "model.start", id: "model", model: "fixture" }),
    progress(3, "thoughts", { thoughts: 1 }),
    progress(4, "groups", { groups: 1 }),
    step(5, { type: "model.stream", id: "model", update: { kind: "continuation_draft", index: 1 } }),
    step(6, { type: "experiences.update", experiences: { query: "测试", revision: 1, groups: [], items: [], order: [] } }),
  ];
  const kindsAt = (count) => steps.slice(0, count).reduce(applyReplayStep,
    { chat: { turns: [] }, pass: 1, status: "paused", seekSnapshot: true }).chat.canvasDrafts?.kinds;
  assert.deepEqual(kindsAt(4), [{ kind: "thought", beforeGroups: true }]);
  assert.deepEqual(kindsAt(5), [{ kind: "thought", beforeGroups: true }], "后面的经历卡片不会冲掉念头占位");
  assert.deepEqual(kindsAt(6), [{ kind: "thought", beforeGroups: true }, { kind: "continuation", beforeGroups: false }]);
  assert.equal(kindsAt(7), undefined, "画布快照推进后由真实卡片接替");
});


test("debug mode only opens with an explicit query value", () => {
  const previous = globalThis.window;
  try {
    globalThis.window = { location: { search: "" } };
    assert.equal(debugEnabled(), false);
    globalThis.window = { location: { search: "?debug=1" } };
    assert.equal(debugEnabled(), true);
    globalThis.window = { location: { search: "?debug" } };
    assert.equal(debugEnabled(), true);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});

test("resuming keeps the original turn and completed steps while hiding abandoned output", () => {
  const events = [
    { type: "run.start", conversationId: "chat", runId: "first" },
    { type: "tool.start", id: "saved", callId: "saved", modelId: "complete", name: "search_zhihu", input: {} },
    { type: "tool.finish", id: "saved", durationMs: 1 },
    { type: "model.start", id: "unfinished", model: "fixture", input: {} },
    { type: "assistant.delta", id: "unfinished", text: "半截内容" },
    { type: "run.error", error: { code: "upstream_unreachable", message: "连接已断开" } },
  ];
  const detail = { id: "chat", title: "探索", revision: 3, resumableRunId: "first", turns: [{ message: "原始提问", events }] };
  let chat = reduceChat({ turns: [] }, { type: "restore", detail });
  const continuation = [
    { type: "run.start", conversationId: "chat", runId: "retry", resume: { runId: "first", discardedModelId: "unfinished" } },
    { type: "model.start", id: "new", model: "fixture", input: {} },
    { type: "assistant.delta", id: "new", text: "完整回复" },
    { type: "model.finish", id: "new", durationMs: 25 },
    { type: "run.end" },
  ];
  for (const event of continuation) chat = reduceChat(chat, { type: "event", id: 1, event });
  const [turn] = chat.turns;
  assert.equal(chat.turns.length, 1);
  assert.equal(chat.resumableRunId, undefined);
  assert.equal(turn.message, "原始提问");
  assert.equal(turn.status, "done");
  assert.equal(turn.error, undefined);
  assert.equal(turn.entries.find(({ id }) => id === "unfinished").interrupted, true);
  assert.equal(turn.entries.find(({ id }) => id === "saved").interrupted, undefined);
  assert.deepEqual(turn.entries.filter(({ kind }) => kind === "assistant").map(({ text }) => text), ["完整回复"]);
  const restored = reduceChat({ turns: [] }, { type: "restore", detail: { ...detail, resumableRunId: undefined,
    turns: [{ message: "原始提问", events: [...events, ...continuation] }] } });
  assert.deepEqual(restored.turns, chat.turns);
});

test("a saved final assistant message ends the original turn without another call", async () => {
  const conversation = createConversation("owner", "chat", "原始提问");
  conversation.history.push({ message: "原始提问", events: [] });
  const run = { modelId: "working", modelCalls: 1, messages: [
    { role: "user", content: "原始提问" }, { role: "assistant", content: "已保存的完整回复" },
  ] };
  const unexpected = () => assert.fail("A complete checkpoint must finish without another step");
  await environment.run(settings, () => runProbe(conversation, run, llmSettings("working"),
    unexpected, new AbortController().signal, unexpected));
  assert.deepEqual(conversation.turns, [{ modelId: "working", historyIndex: 0, messages: run.messages }]);
});
