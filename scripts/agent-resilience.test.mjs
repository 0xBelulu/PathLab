import assert from "node:assert/strict";
import { test } from "node:test";
import { withFetch as withFetchImpl } from "./helpers/mock-fetch.mjs";
import { transpiledRequire } from "./helpers/transpile.mjs";

const { require, restore } = transpiledRequire(import.meta.url);
const { environment } = require("../lib/server/environment.ts");
const { ApiError } = require("../lib/server/http.ts");
const { llmOptions, llmSettings } = require("../lib/server/llm.ts");
const { search } = require("../lib/server/zhihu.ts");
const { parseModelJson } = require("../lib/server/agent/model-json.ts");
const { CardDraftTracker } = require("../lib/card-draft-progress.ts");
const { modelStream } = require("../lib/server/agent/model-stream.ts");
const { recordProbe } = require("../lib/server/agent/probe-recording.ts");
const { replayPlayer, replayTimeline } = require("../lib/client/replay-player.ts");
const { createDebugSession, debugEnabled } = require("../lib/client/debug-probe.ts");
const { parseQuestions, validateQuestionAnswers } = require("../lib/server/agent/tools.ts");
const { createConversation, resumableRunId } = require("../lib/server/agent/conversations.ts");
const { createProbeStream } = require("../lib/server/agent/probe-stream.ts");
const { callExperienceTool, canvasCheckpoint } = require("../lib/server/agent/experiences.ts");
const { resolveCanvasAction } = require("../lib/server/agent/canvas-interactions.ts");
const { registerSources } = require("../lib/server/agent/sources.ts");
const { callModel, runProbe } = require("../lib/server/agent/run.ts");
const { HistoryPanel } = require("../components/workbench/history-panel.tsx");
const { CanvasQuestionCard } = require("../components/canvas/canvas-interactions.tsx");
const { StageButton } = require("../components/canvas/stage-button.tsx");
const { QuestionsForm } = require("../components/canvas/questions-form.tsx");
const { api, probeRecovery, readProbe, readProbeTurn } = require("../lib/client/client-api.ts");
const localHistory = require("../lib/client/local-history.ts");
const { Workbench, applyReplayStep } = require("../components/workbench/workbench.tsx");
const { reduceChat } = require("../lib/client/chat-state.ts");
const { InlineCall } = require("../components/workbench/inline-call.tsx");
const { writtenCanvasQuestions } = require("../lib/client/canvas-questions.ts");
const { ConversationQuestion } = require("../components/canvas/conversation-question.tsx");
const { ModelDraftRows, modelDraftActivity } = require("../components/agent/model-call.tsx");
const { ExperienceGallery, experienceAvatar } = require("../components/experiences/experience-gallery.tsx");
const { AgentStatus } = require("../components/agent/trace-inspector.tsx");
const { QuotaIndicator } = require("../components/workbench/daily-quota.tsx");
const { contextSegments, diffSegments, buildSnapshot, initialSnapshot } = require("../lib/client/context-assembly.ts");
const { summarizeModelUsage, completedModelCalls } = require("../lib/client/usage-stats.ts");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
restore();

const settings = {
  LLM_MODELS: "working", LLM_WORKING_API_KEY: "test-only-key", LLM_WORKING_MODEL: "fixture",
  LLM_WORKING_BASE_URL: "https://model.example/v1", ZHIHU_ACCESS_SECRET: "test-search-key",
};
const source = { id: "source", title: "相似经历", author: "作者", excerpt: "两个人轮流奔波。", url: "https://example.com/source" };
const searchOutput = { Code: 0, Data: { Items: [{ Title: source.title, ContentText: source.excerpt, Url: source.url }] } };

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

async function runSlice(messages, { handoffs, elapsedMs = 0, checkpoint: resumed } = {}) {
  const runId = "slice-1";
  const conversation = createConversation("owner", "chat", "本轮提问");
  const started = { type: "run.start", conversationId: conversation.id, runId };
  const archive = { message: "本轮提问", events: [started] };
  conversation.history.push(archive);
  conversation.busy = true;
  const run = resumed ?? { modelId: "working", modelCalls: 0, elapsedMs, handoffs,
    canvasRevision: conversation.experiences.revision, canvasTitle: conversation.title,
    resumeModel: {}, messages: [{ role: "user", content: archive.message }] };
  conversation.run = run;
  let activeLease = runId;
  let checkpoint;
  let calls = 0;
  await withFetch(async () => {
    const message = messages[calls++];
    assert.ok(message, "unexpected model call");
    return Response.json({ choices: [{ message: { role: "assistant", ...message } }] });
  }, async () => {
    const stop = new AbortController();
    const store = {
      lastVerifiedAt: Date.now(),
      serializeEvent: JSON.stringify,
      async save(_conversation, finished) {
        if (finished) {
          activeLease = null;
          conversation.busy = false;
          checkpoint = structuredClone(conversation.run);
        }
      },
      async saveReplay() {},
    };
    const recording = recordProbe({ runId, startedAt: Date.now(), turnIndex: 0, message: archive.message }, {}, "op");
    const stream = createProbeStream({ store, conversation, run, settings: llmSettings("working"), started, archive,
      recording, runId, order: 1, stop, signal: stop.signal, requestSignal: new AbortController().signal, live: new Map() });
    const events = (await new Response(stream).text()).trim().split("\n").map(JSON.parse);
    assert.equal(activeLease, null, "the lease must be released by the terminal save");
    assert.deepEqual(events.at(-1), archive.events.at(-1));
  });
  return { conversation, events: archive.events, terminal: archive.events.at(-1), checkpoint, calls };
}

function callsTool(name, args = {}, reasoning_content) {
  return { content: null, reasoning_content, tool_calls: [
    { id: crypto.randomUUID(), type: "function", function: { name, arguments: JSON.stringify(args) } },
  ] };
}

test("probe hands off after two model calls and completed tool batches", async () => {
  const result = await runSlice([callsTool("read_experiences"), callsTool("read_experiences")], { handoffs: 3, elapsedMs: 800 });
  assert.equal(result.calls, 2);
  assert.equal(result.terminal.type, "run.handoff");
  assert.equal(result.checkpoint.handoffs, 4);
  assert.equal(result.checkpoint.elapsedMs, result.terminal.elapsedMs);
  assert.ok(result.terminal.elapsedMs >= 800);
  assert.equal(result.checkpoint.toolBatch, undefined);
  assert.deepEqual(result.checkpoint.messages.map(({ role }) => role), ["user", "assistant", "tool", "assistant", "tool"]);
  assert.equal(resumableRunId(result.conversation), result.terminal.runId);
});

test("probe hands off a heavy model response before executing any of its tools", async () => {
  for (const message of [callsTool("edit_experiences"), callsTool("read_experiences", {}, "思".repeat(12_000))]) {
    const result = await runSlice([message]);
    assert.equal(result.terminal.type, "run.handoff");
    assert.equal(result.checkpoint.handoffs, 1);
    assert.deepEqual(result.checkpoint.toolBatch.results, []);
    assert.equal(result.checkpoint.pendingModelId, undefined);
    assert.equal(result.events.at(-2).type, "model.finish");
    assert.ok(!result.events.some(({ type }) => type === "tool.start"));
  }
});

test("large resumed tool arguments can fill a slice before another model call", async () => {
  const { checkpoint } = await runSlice([callsTool("read_experiences", { unused: "字".repeat(12_000) })]);
  const result = await runSlice([], { checkpoint });
  assert.equal(result.calls, 0);
  assert.equal(result.terminal.type, "run.handoff");
  assert.equal(result.checkpoint.handoffs, 2);
  assert.equal(result.checkpoint.toolBatch, undefined);
  assert.equal(result.checkpoint.messages.at(-1).role, "tool");
});

test("a light probe and a large final answer complete in one request", async () => {
  const result = await runSlice([callsTool("read_experiences"), { content: "回答".repeat(12_000) }]);
  assert.equal(result.calls, 2);
  assert.equal(result.terminal.type, "run.end");
  assert.equal(result.checkpoint, undefined);
  assert.ok(!result.events.some(({ type }) => type === "run.handoff"));
});

test("the persisted handoff budget ends the loop without exposing a resume ID", async () => {
  const result = await runSlice([callsTool("edit_experiences")], { handoffs: 40 });
  assert.equal(result.terminal.type, "run.error");
  assert.equal(result.terminal.error.code, "handoff_budget");
  assert.equal(result.checkpoint.handoffs, 40);
  assert.equal(resumableRunId(result.conversation), undefined);
});

const plannedHandoff = (runId, elapsedMs = 10) => ({ type: "run.handoff", runId, elapsedMs });
const sliceStart = (runId, previous) => ({ type: "run.start", conversationId: "chat", runId,
  ...(previous && { resume: { runId: previous, handoff: true } }) });
const wire = (...events) => new Response(events.map((event) => JSON.stringify(event) + "\n").join(""));

test("the workbench probe keeps one running turn across repeated planned handoffs", async () => {
  const slices = [
    wire(sliceStart("one"), { type: "model.start", id: "m", model: "fixture" }, { type: "model.finish", id: "m", durationMs: 1 }, plannedHandoff("one")),
    wire(sliceStart("two", "one"), plannedHandoff("two", 20)),
    wire(sliceStart("three", "two"), { type: "run.end", elapsedMs: 30 }),
  ];
  const bodies = [];
  let chat = reduceChat({ turns: [] }, { type: "submit", id: 1, message: "继续探索" });
  await withFetchImpl(async (_path, { body }) => {
    bodies.push(JSON.parse(body));
    return slices.shift();
  }, async () => {
    const end = await readProbeTurn({ message: "继续探索", operationId: "first-op", streamDetails: true },
      new AbortController().signal, (event) => {
        chat = reduceChat(chat, { type: "event", id: 1, event });
        assert.equal(chat.turns.length, 1);
        assert.equal(chat.turns[0].status, event.type === "run.end" ? "done" : "running");
        assert.equal(chat.turns[0].error, undefined);
        assert.equal(chat.resumableRunId, undefined);
      }, { shouldStop: () => false, onInterrupt: () => assert.fail("a planned handoff is not an interruption") });
    assert.equal(end.type, "run.end");
  });
  assert.equal(new Set(bodies.map(({ operationId }) => operationId)).size, 3);
  assert.deepEqual(bodies.slice(1).map(({ operationId, ...body }) => body),
    ["one", "two"].map((runId) => ({ conversationId: "chat", resume: { runId }, streamDetails: true })));
  assert.equal(chat.turns[0].entries[0].interrupted, undefined);
});

test("stop or abort between slices prevents the next probe POST", async () => {
  for (const abort of [false, true]) {
    let stopped = false;
    const controller = new AbortController();
    let requests = 0;
    await withFetchImpl(async () => {
      assert.equal(++requests, 1);
      return wire(sliceStart("one"), plannedHandoff("one"));
    }, async () => {
      const end = await readProbeTurn({ message: "提问" }, controller.signal, (event) => {
        if (event.type !== "run.handoff") return;
        setTimeout(() => {
          if (abort) controller.abort();
          else stopped = true;
        }, 0);
      }, { shouldStop: () => stopped });
      assert.deepEqual(end, plannedHandoff("one"));
    });
  }
});

test("a failed handoff POST reaches the existing recovery path for network and structured 5xx errors", async ({ mock }) => {
  mock.method(console, "warn", () => {});
  for (const badGateway of [false, true]) {
    let requests = 0;
    const reports = [];
    await withFetchImpl(async () => {
      if (++requests === 1) return wire(sliceStart("one"), plannedHandoff("one"));
      if (badGateway) return Response.json({ error: { code: "internal_error", message: "接力请求失败" } }, { status: 500 });
      throw new TypeError("Network disconnected");
    }, async () => {
      let started = false;
      await assert.rejects(readProbeTurn({ message: "提问" }, new AbortController().signal, (event) => {
        if (event.type === "run.start") started = true;
      }, { shouldStop: () => false, onInterrupt: (info) => reports.push(info) }), (error) => {
        assert.equal(probeRecovery(error, started, true), "interrupted");
        return true;
      });
    });
    assert.equal(requests, 2);
    assert.equal(reports.length, 1);
    assert.equal(reports[0].status, badGateway ? 500 : undefined);
  }
});

test("replay and local history preserve one turn across a planned handoff", () => {
  const event = (at, event) => ({ type: "event", at, event });
  const runs = [
    { startedAt: 100, turnIndex: 0, message: "提问", frames: [
      { type: "request", at: 0, body: {} },
      event(1, sliceStart("one")),
      event(2, { type: "model.start", id: "m", model: "fixture" }),
      event(3, { type: "model.finish", id: "m", durationMs: 1 }),
      event(10, plannedHandoff("one")),
    ] },
    { startedAt: 2000, turnIndex: 0, message: "提问", frames: [
      { type: "request", at: 0, body: { resume: { runId: "one" } } },
      event(1, sliceStart("two", "one")),
      event(20, { type: "run.end", elapsedMs: 30 }),
    ] },
  ];
  const steps = replayTimeline({ runs });
  assert.deepEqual(steps.map(({ at }) => at), [0, 1, 2, 3, 10, 10, 11, 30]);
  let view = { chat: { turns: [] }, status: "playing" };
  for (const step of steps.slice(0, -1)) {
    view = applyReplayStep(view, step);
    assert.equal(view.streaming, true);
    assert.equal(view.chat.turns[0].status, "running");
  }
  view = applyReplayStep(view, steps.at(-1));
  assert.equal(view.streaming, false);
  assert.equal(view.chat.turns.length, 1);
  assert.equal(view.chat.turns[0].entries[0].interrupted, undefined);
  const events = runs[0].frames.filter(({ type }) => type === "event").map(({ event }) => event);
  const restored = reduceChat({ turns: [] }, { type: "restore", detail: { id: "chat", status: "ready",
    resumableRunId: "one", turns: [{ message: "提问", events }] } });
  assert.equal(restored.turns[0].status, "stopped");
  assert.equal(restored.resumableRunId, "one");
});

test("parallel search batches defer start saves, stream fast completions immediately and flush once at batch end", async () => {
  const slowGate = Promise.withResolvers();
  const seen = [];
  const conversation = createConversation("owner", "parallel-search", "并行搜索");
  conversation.history.push({ message: "并行搜索", events: [] });
  const run = {
    modelId: "working",
    modelCalls: 1,
    messages: [
      { role: "user", content: "并行搜索" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          { id: "c1", type: "function", function: { name: "search_zhihu", arguments: JSON.stringify({ query: "slow-query" }) } },
          { id: "c2", type: "function", function: { name: "search_zhihu", arguments: JSON.stringify({ query: "fast-query" }) } },
        ],
      },
      { role: "tool", tool_call_id: "c1", content: "{}" },
    ].slice(0, 2),
    toolBatch: { modelId: "m1", results: [] },
  };
  await withFetch(async (url) => {
    const parsed = url instanceof URL ? url : new URL(url);
    if (parsed.pathname.endsWith("/chat/completions")) {
      return Response.json({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "搜完了。" } }] });
    }
    const query = parsed.searchParams.get("Query");
    if (query === "slow-query") await slowGate.promise;
    return Response.json({ Code: 0, Data: { Items: [{ Title: query, ContentText: "内容", Url: `https://example.com/${query}` }], HasMore: false } });
  }, async () => {
    await runProbe(conversation, run, llmSettings("working"), (event, mode) => {
      seen.push({ type: event.type, callId: event.callId, id: event.id, mode });
      if (event.type === "tool.finish" && mode === "stream") slowGate.resolve();
    }, new AbortController().signal, async () => {});
  }, { ZHIHU_SEARCH_INTERVAL_MS: "0" });
  const starts = seen.filter(({ type }) => type === "tool.start");
  const finishes = seen.filter(({ type }) => type === "tool.finish");
  assert.deepEqual(starts.map(({ mode }) => mode), [true, undefined]);
  assert.equal(finishes[0].mode, "stream", "faster search result must stream immediately before slow search resolves");
  assert.equal(finishes[1].mode, undefined, "final search completion triggers the single batch flush");
  assert.equal(conversation.turns[0].messages.at(-1).content, "搜完了。");
});

test("debug first-send script stays source-bound and ends cleanly", () => {
  const session = createDebugSession("测试异地工作", "调试模型", 1);
  const frames = session.frames;
  const events = [session.start, session.initial, ...frames.map(({ event }) => event)];
  assert.equal(session.start.type, "run.start");
  assert.equal("message" in session.start, false, "run.start must not submit a second user message");
  assert.equal(events.at(-1)?.type, "run.end");
  const revisions = events.filter(({ type }) => type === "experiences.update").map(({ experiences }) => experiences.revision);
  assert.deepEqual(revisions, [...revisions].sort((a, b) => a - b), "canvas revisions must move forward");
  const sourceRefs = new Set(frames.flatMap(({ event }) => event.type === "tool.finish" && event.id === "debug-tool-search"
    ? event.output.items.map(({ ref }) => ref) : []));
  const paths = frames.flatMap(({ event }) => event.type === "model.stream" && event.update.kind === "card_progress"
    ? event.update.paths ?? [] : []);
  assert.ok(paths.length > 0);
  assert.ok(paths.every((path) => path.people.every(({ sourceRef }) => sourceRefs.has(sourceRef))),
    "every draft person must come from an earlier search result");
});

function withFetch(fetch, callback, extra = {}) {
  return withFetchImpl(fetch, () => environment.run({ ...settings, ...extra }, callback));
}

test("experience cards bind actual sources, keep IDs and support partial CRUD and targeted reads", () => {
  const conversation = createConversation("owner", crypto.randomUUID(), "外地工作");
  const excerpt = "真实来源里的经历。".repeat(500);
  const { items: [{ ref }] } = registerSources(conversation.sources, { scope: "zhihu", hasMore: false, items: [{
    id: "first", title: "作者亲历", summary: excerpt, url: "https://example.com/person", author: "来源作者",
  }] });
  const card = { sourceRef: ref, title: "一段异地经历", summary: "来源摘要", relevance: "相似的异地条件",
    sections: [{ heading: "当时", text: "作者接受了外地工作。" }] };
  const groupTitle = "去了外地工作";
  const result = callExperienceTool("edit_experiences", conversation, { groups: [{ title: groupTitle, people: [card, { ...card, sourceRef: "invented" }] }] });
  assert.equal(result.added.length, 1);
  assert.equal(result.warnings.length, 1);
  assert.deepEqual(result.changes.filter(({ kind }) => !kind).map(({ operation, status, label }) => ({ operation, status, label })), [
    { operation: "add", status: "success", label: card.title }, { operation: "add", status: "skipped", label: card.title },
  ]);
  const id = result.added[0];
  const overview = callExperienceTool("read_experiences", conversation);
  assert.equal(overview.items[0].id, id);
  assert.equal(overview.items[0].sections, undefined);
  const full = callExperienceTool("read_experiences", conversation, { ids: [id, "missing"] });
  assert.equal(full.items[0].source.excerpt, excerpt.slice(0, 200) + "…（来源节选，全文以检索结果为准）");
  assert.equal(full.items[0].source.author, "来源作者");
  assert.deepEqual(full.missing, ["missing"]);
  const upsert = callExperienceTool("edit_experiences", conversation, { groups: [{ title: groupTitle, people: [{ ...card, title: "再次提交同一来源" }] }] });
  assert.equal(upsert.changes[0].operation, "update", "upserts report the actual action");
  assert.deepEqual(upsert.changes[0].fields, ["title"]);
  assert.equal(conversation.experiences.items.length, 1);
  assert.equal(conversation.experiences.items[0].id, id);
  callExperienceTool("edit_experiences", conversation, { update: [{ id, identity: "来源明确的背景" }] });
  assert.equal(conversation.experiences.items[0].identity, "来源明确的背景");
  assert.equal(conversation.experiences.items[0].summary, card.summary);
  const rebound = callExperienceTool("edit_experiences", conversation, { update: [{ id, sourceRef: "unretrieved" }] });
  assert.equal(rebound.warnings.length, 1);
  assert.equal(conversation.experiences.items[0].source.ref, ref, "edits cannot rebind an old story to a different source");
  const revision = conversation.experiences.revision;
  assert.throws(() => callExperienceTool("edit_experiences", conversation, { groups: [{ title: groupTitle, people: [card] }], remove: "bad" }), /remove/);
  assert.equal(conversation.experiences.revision, revision, "malformed batches cannot partly mutate before validation");
  const removal = callExperienceTool("edit_experiences", conversation, { remove: [id] });
  assert.deepEqual(removal.changes, [{ operation: "remove", status: "success", id, label: "再次提交同一来源" },
    { kind: "group", operation: "remove", status: "success", id: overview.groups[0].id, label: groupTitle }]);
  assert.equal(result.changes[1].label, card.title, "old receipts keep the name at the time of the action");
  assert.equal(conversation.experiences.items.length, 0);
  assert.equal(conversation.experiences.groups.length, 0);
  assert.ok(conversation.sources.has(ref), "removing a card keeps the retrieved source available");
});

test("one article can supply distinct people, a question and an experiment in one edit", () => {
  const conversation = createConversation("owner", crypto.randomUUID(), "工作以后读研");
  const excerpt = "一位物流员工辞职跨考。另一位运营边工作边读非全。";
  const { items: [{ ref }] } = registerSources(conversation.sources, { scope: "zhihu", hasMore: false, items: [{
    id: "article", title: "工作后读研的两个人", summary: excerpt, url: "https://example.com/two-people",
  }] });
  const first = { sourceRef: ref, nickname: "阿野", title: "辞职跨考", summary: "物流员工辞职跨考。", relevance: "同样辞职读研。",
    sections: [{ heading: "经历", text: "一位物流员工辞职跨考。" }] };
  const second = { ...first, personRef: "非全日制运营", nickname: "阿栗", title: "在职读非全", summary: "运营边工作边读非全。",
    sections: [{ heading: "经历", text: "另一位运营边工作边读非全。" }] };
  const saved = callExperienceTool("edit_experiences", conversation, {
    groups: [{ title: "辞职跨考", people: [first] }, { title: "在职读非全", people: [second] }],
    questions: [{ id: "read", question: "读研想拿到什么？", type: "text" }],
    experiments: [{ id: "money", ref: "money", title: "读研账本",
      inputs: [{ id: "savings", kind: "range", label: "存款", min: 50_000, max: 800_000, step: 20_000, initial: 240_000 }],
      outputs: [{ id: "left", label: "余额", operation: "difference", values: ["savings", 200_000] }] }],
    layout: { rows: [{ columns: [["question:read"]] }, { columns: [["paths"]] }, { full: "experiment:money" }] },
  });
  const { questions: [question], experiments: [experiment], groups, items } = conversation.experiences;
  assert.equal(saved.warnings, undefined);
  assert.equal(saved.added.length, 2);
  assert.deepEqual(saved.order, [`question:${question.id}`, ...groups.map(({ id }) => `path:${id}`), `experiment:${experiment.id}`]);
  assert.notEqual(question.id, "read");
  assert.notEqual(experiment.id, "money");
  assert.deepEqual(saved.changes.filter(({ kind }) => kind === "question" || kind === "experiment")
    .map(({ operation, status }) => [operation, status]), [["add", "success"], ["add", "success"]]);
  assert.deepEqual(items.map(({ source, nickname }) => [source.ref, nickname]), [[ref, "阿野"], [ref, "阿栗"]]);
  assert.equal(callExperienceTool("read_experiences", conversation).items[1].personRef, second.personRef);
  assert.equal(experiment.inputs[0].step, "any");
  assert.equal(experiment.inputs[0].initial, 240_000);
  assert.match(resolveCanvasAction(conversation.experiences,
    { type: "share_experiment", id: experiment.id, version: experiment.version, values: { savings: 800_000 } }).message, /余额：600,000/);
  assert.throws(() => resolveCanvasAction(conversation.experiences,
    { type: "share_experiment", id: experiment.id, version: experiment.version, values: { savings: 800_001 } }), /不在可选范围内/);

  const retried = callExperienceTool("edit_experiences", conversation, {
    groups: [{ id: groups[1].id, people: [second] }, { title: "重复归类", people: [first] }],
    questions: [{ id: crypto.randomUUID(), question: "过时的修改", type: "text" }],
  });
  assert.deepEqual(retried.updated, [items[1].id]);
  assert.equal(retried.count, 2);
  assert.equal(retried.groupCount, 2);
  assert.equal(conversation.experiences.questions.length, 1);
  assert.match(retried.warnings[0], /阿野.*personRef/);
  assert.match(retried.warnings[1], /找不到该问题 ID/);
  const drafted = new CardDraftTracker();
  drafted.append(JSON.stringify({ groups: [{ title: "同篇材料", people: [first, second] }] }));
  const draftPaths = drafted.preview;
  assert.equal(draftPaths[0].people[1].personRef, second.personRef);
  const markup = renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "新探索", collection: { ...conversation.experiences, groups: [], items: [], order: [] }, running: true, snapshot: true, draftPaths,
  }));
  assert.equal([...markup.matchAll(/class="group-card-portrait"/g)].length, 2);
});

test("Zhihu ContentText survives the former 1600 character boundary", async () => {
  const content = "亲历材料".repeat(1800) + "最后的后续也必须保留。";
  await withFetch(async () => Response.json({ Code: 0, Data: { Items: [{
    Title: "长经历", ContentText: content, Url: "https://example.com/long-experience",
  }] } }), async () => {
    const result = await search("zhihu", "test-full-content-preservation", 1);
    assert.equal(result.items[0].summary, content);
  });
});

test("Zhihu spaces upstream search starts while responses overlap", { timeout: 3_000 }, async () => {
  const starts = [];
  const firstStarted = Promise.withResolvers();
  const firstResponse = Promise.withResolvers();
  const canceled = new AbortController();
  await withFetch(async (url) => {
    const query = url.searchParams.get("Query");
    starts.push({ query, at: Date.now() });
    if (query === "stagger-first") {
      firstStarted.resolve();
      return firstResponse.promise;
    }
    return Response.json(searchOutput);
  }, async () => {
    const first = search("zhihu", "stagger-first", 1);
    await firstStarted.promise;
    const withdrawn = search("zhihu", "stagger-canceled", 1, { signal: canceled.signal });
    const second = search("web", "stagger-second", 1);
    const duplicate = search("web", "stagger-second", 1);
    canceled.abort();
    try {
      await assert.rejects(withdrawn, { name: "AbortError" });
      const result = await second;
      assert.equal(await duplicate, result);
      assert.equal(await search("web", "stagger-second", 1), result);
      assert.deepEqual(starts.map(({ query }) => query), ["stagger-first", "stagger-second"]);
      assert.ok(starts[1].at - starts[0].at >= 500);
    } finally {
      firstResponse.resolve(Response.json(searchOutput));
      await Promise.allSettled([first, second, duplicate]);
    }
  });
});

test("Zhihu shares a business-code cooldown across queued searches and retries a coalesced query once", { timeout: 5_000 }, async () => {
  const starts = [];
  const firstStarted = Promise.withResolvers();
  const firstResponse = Promise.withResolvers();
  const canceled = new AbortController();
  await withFetch(async (url) => {
    const query = url.searchParams.get("Query");
    starts.push({ query, at: Date.now() });
    if (starts.length === 1) {
      firstStarted.resolve();
      return firstResponse.promise;
    }
    return Response.json(searchOutput);
  }, async () => {
    const first = search("zhihu", "temporary-rate-limit", 1);
    await firstStarted.promise;
    const duplicate = search("zhihu", "temporary-rate-limit", 1);
    const other = search("web", "queued-during-rate-limit", 1);
    const withdrawn = search("zhihu", "temporary-rate-limit", 1, { signal: canceled.signal });
    const limitedAt = Date.now();
    firstResponse.resolve(Response.json({ Code: 30001 }));
    await new Promise(setImmediate);
    canceled.abort();
    await assert.rejects(withdrawn, { name: "AbortError" });
    const [result, coalesced, queued] = await Promise.all([first, duplicate, other]);
    assert.equal(result.items[0].title, source.title);
    assert.equal(coalesced, result);
    assert.equal(queued.scope, "web");
    assert.equal(await search("zhihu", "temporary-rate-limit", 1), result);
    assert.equal(starts.length, 3);
    assert.equal(starts.filter(({ query }) => query === "temporary-rate-limit").length, 2);
    assert.ok(starts[1].at - limitedAt >= 1_000, "queued and retried searches must respect the cooldown");
    assert.ok(starts[2].at - starts[1].at >= 500, "the retry uses the same send interval");
  });
});

test("Zhihu retries an HTTP 429 at most once and surfaces quota, authentication and other failures directly", async () => {
  const attempts = new Map();
  await withFetch(async (url) => {
    const query = url.searchParams.get("Query");
    attempts.set(query, (attempts.get(query) ?? 0) + 1);
    const headers = { "Retry-After": "0" };
    if (query === "persistent-rate-limit") return new Response("Too Many Requests", { status: 429, headers });
    if (query === "exhausted-quota") return Response.json({ Code: 30002 }, { status: 429, headers });
    if (query === "denied-search") return Response.json({ Code: 20001 });
    return Response.json({ Code: 90001 });
  }, async () => {
    await assert.rejects(search("zhihu", "persistent-rate-limit", 1), {
      status: 429, code: "zhihu_rate_limited", message: "知乎搜索请求过于频繁，请稍后重试。",
    });
    await assert.rejects(search("zhihu", "exhausted-quota", 1), { code: "upstream_quota" });
    await assert.rejects(search("zhihu", "denied-search", 1), { code: "upstream_auth" });
    await assert.rejects(search("zhihu", "unknown-search-error", 1), {
      code: "zhihu_rejected", message: "知乎暂时未能完成搜索，请稍后重试。",
    });
    assert.deepEqual([...attempts.values()], [2, 1, 1, 1]);
  }, { ZHIHU_SEARCH_INTERVAL_MS: "0" });
});

test("Zhihu returns a long Retry-After date without sending another search early", async () => {
  // Load a separate module instance so this long cooldown does not affect other tests.
  const loader = transpiledRequire(import.meta.url);
  const filename = require.resolve("../lib/server/zhihu.ts");
  const original = require.cache[filename];
  delete require.cache[filename];
  let isolatedSearch;
  try {
    ({ search: isolatedSearch } = loader.require(filename));
  } finally {
    require.cache[filename] = original;
    loader.restore();
  }
  let attempts = 0;
  const retryAfter = new Date(Date.now() + 30_000).toUTCString();
  await withFetch(async () => {
    attempts += 1;
    return Response.json({ Code: 30001 }, { headers: { "Retry-After": retryAfter } });
  }, async () => {
    for (const scope of ["zhihu", "web"]) {
      await assert.rejects(isolatedSearch(scope, "extended-cooldown", 1), (error) => {
        assert.equal(error.code, "zhihu_rate_limited");
        assert.ok(error.retryAfter > 3 && error.retryAfter <= 30);
        return true;
      });
    }
    assert.equal(attempts, 1);
  });
});

test("person labels and fact tags survive partial edits without overwriting the story or source", () => {
  const conversation = createConversation("owner", crypto.randomUUID(), "工作与关系");
  const { items: [{ ref }] } = registerSources(conversation.sources, { scope: "zhihu", hasMore: false, items: [{
    id: "person", title: "亲历来源", summary: "我去外地工作，每月回去见伴侣。", url: "https://example.com/card-tags", author: "原始作者昵称",
  }] });
  callExperienceTool("edit_experiences", conversation, { groups: [{ title: "去了外地，每月见面", people: [{ sourceRef: ref, title: "每个月往返的后来",
    personLabel: "为工作去外地的人", tags: ["每月见面", " 每月见面 ", "", "外地工作"],
    summary: "一段关于往返的经历。", relevance: "相同的工作安排。", sections: [{ heading: "当时", text: "当事人去了外地工作。" }],
  }] }] });
  const original = structuredClone(conversation.experiences.items[0]);
  assert.deepEqual(original.tags, ["每月见面", "外地工作"]);
  const outline = callExperienceTool("read_experiences", conversation);
  assert.equal(outline.items[0].personLabel, original.personLabel);
  assert.deepEqual(outline.items[0].tags, original.tags);
  callExperienceTool("edit_experiences", conversation, { update: [{ id: original.id, personLabel: "定期回去见面的人" }] });
  const edited = conversation.experiences.items[0];
  assert.equal(edited.personLabel, "定期回去见面的人");
  assert.deepEqual(edited.tags, original.tags);
  assert.equal(edited.title, original.title);
  assert.deepEqual(edited.source, original.source);
  const invalid = callExperienceTool("edit_experiences", conversation, { update: [{ id: original.id, tags: "擅自改成字符串" }] });
  assert.equal(invalid.warnings.length, 1);
  assert.deepEqual(conversation.experiences.items[0].tags, original.tags);
  callExperienceTool("edit_experiences", conversation, { update: [{ id: original.id, tags: [] }] });
  assert.deepEqual(conversation.experiences.items[0].tags, [], "explicitly clearing tags is supported");
});

test("reading nicknames and optional gender persist across edits, reads and source upserts", () => {
  const conversation = createConversation("owner", crypto.randomUUID(), "读取昵称");
  const { items: [{ ref }] } = registerSources(conversation.sources, { scope: "zhihu", hasMore: false, items: [{
    id: "nicknamed", title: "来源", summary: "当事人说自己是男性，每月往返两座城。", url: "https://example.com/nickname", author: "作者的原网名",
  }] });
  const card = { sourceRef: ref, title: "每月往返的经历", nickname: " 阿舟 ", personLabel: "每月往返两座城", gender: " male ",
    tags: [], summary: "当事人往返两地。", relevance: "相似处境。", sections: [{ heading: "当时", text: "当事人去了外地工作。" }] };
  const saved = callExperienceTool("edit_experiences", conversation, { groups: [{ title: "每月往返两座城", people: [card] }] });
  const id = saved.added[0];
  assert.equal(saved.changes[1].label, "阿舟");
  assert.equal(conversation.experiences.items[0].nickname, "阿舟");
  assert.equal(conversation.experiences.items[0].gender, "male");
  assert.equal(conversation.experiences.items[0].source.author, "作者的原网名");
  assert.match(canvasCheckpoint(conversation.experiences, conversation.title), /"nickname":"阿舟"/);
  const outline = callExperienceTool("read_experiences", conversation).items[0];
  assert.equal(outline.nickname, "阿舟");
  assert.ok(!("gender" in outline) && !("identity" in outline), "the outline stays navigation-only");
  callExperienceTool("edit_experiences", conversation, { update: [{ id, summary: "更新摘要。" }] });
  const { nickname: _nickname, gender: _gender, ...olderAdd } = card;
  callExperienceTool("edit_experiences", conversation, { groups: [{ id: outline.groupId, people: [olderAdd] }] });
  assert.equal(conversation.experiences.items[0].nickname, "阿舟", "upserts without presentation fields preserve the saved name");
  assert.equal(conversation.experiences.items[0].gender, "male");
  for (const gender of [null, "", "unknown", "不清楚", "不知道", "unexpected", {}, 0]) {
    const result = callExperienceTool("edit_experiences", conversation, { update: [{ id, gender }] });
    assert.equal(result.warnings, undefined, "an optional avatar hint must not reject an otherwise valid edit");
    assert.equal(conversation.experiences.items[0].gender, "unknown");
    assert.equal(conversation.experiences.items[0].nickname, "阿舟");
  }
  callExperienceTool("edit_experiences", conversation, { update: [{ id, gender: "FEMALE", nickname: "小禾" }] });
  const read = callExperienceTool("read_experiences", conversation, { ids: [id] }).items[0];
  assert.equal(read.gender, "female");
  assert.equal(read.nickname, "小禾");
  assert.equal(read.source.author, "作者的原网名");
  const removed = callExperienceTool("edit_experiences", conversation, { remove: [id] });
  assert.equal(removed.changes[0].label, "小禾");
  assert.equal(saved.changes[1].label, "阿舟", "renaming does not rewrite earlier receipts");
});

test("avatars respect gender hints and unknown or older records use a neutral illustration", () => {
  assert.equal(experienceAvatar("source-one", "female"), "/avatars/line-bob.png");
  for (const ref of ["source-one", "source-two", "source-three"]) {
    assert.match(experienceAvatar(ref, "male"), /line-(glasses|waves)\.png$/);
    assert.equal(experienceAvatar(ref, "male"), experienceAvatar(ref, "male"));
    assert.equal(experienceAvatar(ref, "unknown"), "/avatars/line-neutral.svg");
    assert.equal(experienceAvatar(ref), "/avatars/line-neutral.svg");
  }
});

test("category cards include title, count, portraits and at most two person clues", () => {
  const base = { id: "person", groupId: "group", title: "详情里的经历标题", identity: "已知背景", summary: "保存的摘要。", relevance: "相关性。",
    sections: [{ heading: "当时", text: "来源材料。" }], source: { ref: "saved-source", author: "突兀的原始昵称", title: "来源", url: "https://example.com/saved", excerpt: "摘录" } };
  const collection = { query: "问题", revision: 2,
    groups: [{ id: "group", title: "去了外地，但每周见面" }], order: ["path:group"],
    items: [
      { ...base, nickname: "小禾", personLabel: "靠请假凑见面", gender: "female", tags: ["280 公里", "休息日错开"] },
      { ...base, id: "older", title: "只能周末往返" },
      { ...base, id: "third", nickname: "阿远", personLabel: "搬家后改坐高铁" },
    ] };
  const render = (collection) => renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "外地工作与两城生活", collection, running: false, failed: false,
  }));
  const current = render(collection);
  assert.match(current, /<h1[^>]*>外地工作与两城生活<\/h1>/);
  assert.match(current, /class="canvas-query-toggle"[^>]* aria-expanded="false"[^>]*>.*从你的问题出发<\/button>/);
  assert.match(current, /class="disclosure-panel people-query"[^>]* aria-hidden="true"[^>]*>.*<p>问题<\/p>/);
  assert.match(current, /aria-label="去了外地，但每周见面，3 位"/);
  assert.match(current, /class="group-card-count">3 位/);
  assert.match(current, /class="group-card-portrait" src="\/avatars\/line-bob\.png" alt="" aria-hidden="true"/);
  assert.equal([...current.matchAll(/class="group-card-portrait"/g)].length, 3);
  assert.equal([...current.matchAll(/class="group-card-preview-row"/g)].length, 2);
  assert.match(current, /class="group-card-preview-row"><strong>小禾<\/strong><span>靠请假凑见面<\/span>/);
  assert.match(current, /class="group-card-preview-row"><span>只能周末往返<\/span>/);
  assert.match(current, /aria-describedby="([^"]+)".*id="\1" hidden="">小禾，靠请假凑见面。只能周末往返<\/span>/);
  assert.match(current, /class="group-card-link">Ta们走过的路/);
  assert.match(render({ ...collection, items: collection.items.slice(0, 1) }), /class="group-card-link">Ta走过的路/);
  assert.doesNotMatch(current, /person-postcard|阿远|280 公里|突兀的原始昵称|详情里的经历标题/);

  const mixed = render({ ...collection, questions: [{ id: "care", question: "多久回一次家？", type: "text", version: 1 }],
    order: ["path:group", "question:care"] });
  assert.doesNotMatch(current + mixed, /他们走过的路|canvas-section-break/);
  assert.ok(mixed.indexOf('id="category-group"') < mixed.indexOf('id="canvas-question-care"'));
});

test("a drafting person hovers until the whole object closes and seeking shows the settled avatar", () => {
  const collection = { query: "问题", revision: 0, groups: [], items: [], order: [] };
  const render = (complete, snapshot, queued = []) => renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "工作几年再读研", collection, running: true, snapshot,
    draftPaths: [{ index: 0, title: "工作几年再读研", people: [{ index: 0, sourceRef: "source", nickname: "阿禾", complete }, ...queued] }],
  }));
  assert.match(render(false), /class="group-draft-paper-body"><img[^>]*>.*阿禾/);
  assert.doesNotMatch(render(false), /data-filing|class="group-card-portrait"|正在写/);
  assert.match(render(true), /class="group-draft-paper-body" data-filing="true"/);
  assert.doesNotMatch(render(true), /class="group-card-portrait"/);
  assert.match(render(true, true), /class="group-card-portrait"/);
  assert.doesNotMatch(render(true, true), /group-draft-pocket/);
  const queued = [{ index: 1, sourceRef: "second", nickname: "小舟", complete: false }];
  assert.doesNotMatch(render(true, false, queued), /小舟/, "the next sheet waits until the first has filed");
  assert.match(render(true, true, queued), /class="group-draft-paper" data-slot="1">.*小舟/);
});

test("card edits show named actions and confirmed outcomes instead of raw JSON", () => {
  const call = { kind: "tool", id: "edit", modelId: "model", callId: "tool-call", name: "edit_experiences",
    input: { remove: ["saved-card"] } };
  const render = (updates, ended = true) => renderToStaticMarkup(React.createElement(InlineCall, { call: { ...call, ...updates }, ended }));
  const completed = render({ durationMs: 3, output: { added: ["new-card"], updated: ["edited-card"], removed: ["saved-card"], count: 2, changes: [
    { operation: "add", status: "success", label: "新婚后去外地的人", id: "new-card" },
    { operation: "update", status: "success", label: "重新安排见面的人", id: "edited-card", fields: ["personLabel", "tags"] },
    { operation: "remove", status: "success", label: "为伴侣留下的人", id: "saved-card" },
    { operation: "add", status: "skipped", label: "没有来源的人", message: "缺少实际检索来源" },
  ] } });
  assert.match(completed, /class="disclosure-toggle inline-call-row" aria-expanded="false"/);
  for (const value of ["新建 1 张", "修改 1 张", "删除 1 张", "新婚后去外地的人", "重新安排见面的人", "为伴侣留下的人", "成功", "未成功", "已更新：处境说明、标签", "缺少实际检索来源"]) assert.ok(completed.includes(value), value);
  assert.doesNotMatch(completed, /<pre>|调用参数|工具返回|saved-card|edited-card|new-card/);
  assert.match(render({}, false), /处理中/);
  assert.match(render({}), /未确认/);
  const failed = render({ durationMs: 2, error: { code: "invalid_input", message: "参数需要是数组" } });
  assert.match(failed, /class="disclosure-panel" data-open="false"/);
  assert.match(failed, /参数需要是数组/);
  assert.match(failed, /未成功/);
  assert.doesNotMatch(failed, /invalid_input|<pre>/);
  const legacy = render({ durationMs: 3, output: { added: [], updated: [], removed: ["saved-card"], count: 0, warnings: ["remove：找不到指定卡片，其他操作已保留。"] } });
  assert.match(legacy, /删除 1 张/);
  assert.match(legacy, /找不到指定卡片/);
  assert.doesNotMatch(legacy, /saved-card|<pre>/);
});

test("ordinary cards keep the saved order and start a new section at an explicit break", () => {
  const conversation = createConversation("owner", "layout", "怎么调整一周的安排？");
  const saved = callExperienceTool("edit_experiences", conversation, {
    questions: [
      { ref: "one", question: "周六能留几个小时？", type: "text" },
      { ref: "two", question: "周日需要往返吗？", type: "text" },
      { question: "工作日也能调整吗？", type: "text" },
    ],
    layout: { after: "question:one", place: [{ section: "接下来看看周日" }, "question:two"] },
  });
  const [first, second, spare] = conversation.experiences.questions;
  const [firstRef, secondRef, spareRef] = [first, second, spare].map(({ id }) => `question:${id}`);
  const section = saved.order[1];
  assert.deepEqual(saved.order, [firstRef, { id: section.id, section: "接下来看看周日" }, secondRef, spareRef]);
  assert.equal(saved.changes.find(({ kind }) => kind === "section").id, section.id);
  const markup = renderToStaticMarkup(React.createElement(ExperienceGallery, { title: "新探索", collection: conversation.experiences }));
  for (const question of [first, second, spare]) {
    assert.equal(markup.split(`id="canvas-question-${question.id}"`).length, 2, "every card renders exactly once");
  }
  const heading = '<h2 class="canvas-section-break">接下来看看周日</h2>';
  assert.ok(markup.indexOf(`id="canvas-question-${first.id}"`) < markup.indexOf(heading));
  assert.ok(markup.indexOf(heading) < markup.indexOf(`id="canvas-question-${second.id}"`));

  const partial = callExperienceTool("edit_experiences", conversation, {
    questions: [{ id: second.id, question: "周日几点出发？", type: "text" }, { question: "什么时候休息？", type: "text" }],
    layout: { place: [secondRef, "question:missing"] },
  });
  assert.equal(partial.changes.find(({ kind }) => kind === "layout").status, "success");
  assert.match(partial.warnings[0], /question:missing/);
  const appendedRef = `question:${conversation.experiences.questions[3].id}`;
  assert.deepEqual(conversation.experiences.order, [firstRef, section, spareRef, appendedRef, secondRef]);
  assert.equal(conversation.experiences.questions[1].version, 2);

  callExperienceTool("edit_experiences", conversation, { remove: [first.id] });
  assert.deepEqual(conversation.experiences.order, [spareRef, appendedRef, secondRef]);
  const offer = callExperienceTool("offer_continuation", conversation, {
    invitation: "要不要看看周末只留一段空档的人？", request: "找一些周末只留一段空档的人。",
  });
  assert.equal(conversation.experiences.order.at(-1), `continuation:${offer.id}`);
  const withOffer = renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "新探索", collection: conversation.experiences, canStage: true,
  }));
  assert.doesNotMatch(withOffer, /canvas-section-break/);
  assert.match(withOffer, /class="canvas-exhibit canvas-question canvas-continuation"/);
  assert.match(withOffer, /暂存邀请.*输入你的想法…/);
  callExperienceTool("edit_experiences", conversation, { layout: { after: spareRef, place: [{ section: "" }] } });
  assert.equal(conversation.experiences.order.at(-1), `continuation:${offer.id}`);
  const divided = renderToStaticMarkup(React.createElement(ExperienceGallery, { title: "新探索", collection: conversation.experiences }));
  assert.match(divided, /<hr class="canvas-section-break"\/>/);
});

test("Thought has its own section between saved cards and streamed drafts", () => {
  const thought = { id: "focus", version: 1, title: "热爱能有几种样子？", intro: "从一个生活片段想起。", branches: [] };
  const first = { id: "before", version: 1, type: "text", question: "这周有多少空闲时间？" };
  const second = { id: "after", version: 1, type: "text", question: "哪段时间可以腾出来？" };
  const collection = { query: "生活", revision: 1, groups: [], items: [], thoughts: [thought] };
  const render = (order, questions = [], draftPaths = []) => renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "热爱在生活里的样子", collection: { ...collection, questions, order }, draftPaths,
  }));
  const rule = '<hr class="canvas-section-break"/>';
  assert.doesNotMatch(render(["thought:focus"]), /canvas-section-break/);
  const between = render(["question:before", "thought:focus", "question:after"], [first, second]).split(rule);
  assert.equal(between.length, 3);
  assert.match(between[0], /id="canvas-question-before"/);
  assert.match(between[1], /class="canvas-exhibit canvas-thought"/);
  assert.match(between[2], /id="canvas-question-after"/);
  const labeled = render(["thought:focus", { id: "section", section: "接下来试试安排" }, "question:after"], [second]);
  assert.equal(labeled.match(/canvas-section-break/g).length, 1);
  assert.match(labeled, /class="canvas-section-break">接下来试试安排/);
  const drafted = render(["thought:focus"], [], [{ index: 0, title: "在周末给自己留一点时间", people: [] }]).split(rule);
  assert.equal(drafted.length, 2);
  assert.match(drafted[0], /class="canvas-exhibit canvas-thought"/);
  assert.match(drafted[1], /class="postcard group-postcard"/);
});

test("Thought validation identifies the card, branch and field to fix", () => {
  const conversation = createConversation("owner", "thought-validation", "怎么安排休息？");
  const thought = { title: "怎么休息", intro: "先选一个想聊的方向。" };
  const leaf = { id: "rest", label: "留一点空档" };
  const cases = [
    [[leaf, { ...leaf, children: [] }], /thoughts\[1\]\.branches\[1\]\.id.*thoughts\[1\]\.branches\[0\]\.id.*重复/],
    [[{ ...leaf, children: "rest" }], /thoughts\[1\]\.branches\[0\]\.children.*需要是数组/],
    [[{ ...leaf, children: [{ id: "later", label: "周末", question: " " }] }],
      /thoughts\[1\]\.branches\[0\]\.children\[0\]\.question/],
    [[{ ...leaf, children: [{ id: "later", label: "周末", children: [
      { id: "day", label: "星期六", children: [{ id: "morning", label: "上午" }] },
    ] }] }], /thoughts\[1\]\.branches\[0\]\.children\[0\]\.children\[0\]\.children.*第三层/],
  ];
  for (const [branches, message] of cases) {
    const result = callExperienceTool("edit_experiences", conversation, {
      writeMode: "preview", thoughts: [thought, { ...thought, branches }],
    });
    assert.equal(result.valid, false);
    assert.deepEqual(result.checks.map(({ status }) => status), ["valid", "skipped"]);
    assert.match(result.checks[1].message, message);
    assert.match(result.warnings[0], message);
    assert.equal(conversation.experiences.thoughts, undefined);
    assert.equal(conversation.experiences.revision, 0);
  }
});

test("canvas edit checks leave the title and cards untouched until an atomic batch passes", () => {
  const conversation = createConversation("owner", "edit-checks", "怎么安排休息？");
  const input = {
    title: "周末怎么休息",
    questions: [{ ref: "shift", type: "text", question: "周末哪天有空？" }],
    thoughts: [{ ref: "rest", title: "留一点空档", intro: "有一段不用做计划的时间。",
      branches: [{ id: "later", label: "周末", question: "你想留出哪一段时间？", children: [] }] }],
    layout: { after: null, place: ["question:shift", "thought:rest"] },
  };
  const collection = conversation.experiences;
  const before = structuredClone(collection);
  const edit = (writeMode, fields = input) => callExperienceTool("edit_experiences", conversation, { ...fields, writeMode });
  const preview = edit("preview");
  assert.deepEqual([preview.outcome, preview.valid, preview.revision], ["preview", true, 0]);
  assert.ok(preview.checks.every(({ id, status }) => id === undefined && status === "valid"));
  assert.equal(preview.changes, undefined);
  const rendered = (output) => renderToStaticMarkup(React.createElement(InlineCall, { ended: true, call: {
    kind: "tool", id: "edit", modelId: "model", callId: "tool-call", name: "edit_experiences", durationMs: 1,
    input: { ...input, writeMode: "preview" }, output,
  } }));
  assert.match(rendered(preview), /试运行通过，画布未改动/);
  assert.deepEqual(writtenCanvasQuestions({ id: "edit", name: "edit_experiences", output: preview }), []);
  const rejected = edit("atomic", { ...input, layout: { place: ["question:shift", "thought:missing"] } });
  assert.deepEqual([rejected.outcome, rejected.valid, rejected.revision], ["rejected", false, 0]);
  assert.match(rejected.warnings[0], /thought:missing/);
  assert.match(rendered(rejected), /整批校验未通过，画布未改动/);
  assert.deepEqual(collection, before);
  assert.equal(conversation.title, "");

  const saved = edit("atomic");
  assert.equal(saved.revision, 1);
  assert.equal(conversation.title, input.title);
  const [thought] = collection.thoughts;
  assert.deepEqual(saved.order, ["question:" + collection.questions[0].id, "thought:" + thought.id]);
  assert.deepEqual(thought.branches, [{ id: "later", label: "周末", question: "你想留出哪一段时间？" }]);
  const cardWithThought = (value) => renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: input.title, collection: { ...collection, thoughts: [value] },
  }));
  assert.match(cardWithThought(thought), /aria-expanded="false".*thought-branch-reveal.*data-open="false".*你想留出哪一段时间？/);
  assert.match(cardWithThought({ ...thought, response: { choices: ["later"] } }), /thought-branch-question">你想留出哪一段时间？/);

  const partial = edit(undefined, { questions: [{ type: "text", question: "周六能留几个小时？" }], thoughts: [{}] });
  assert.deepEqual(partial.changes.map(({ status }) => status), ["success", "skipped"]);
  assert.match(partial.warnings[0], /thoughts\[0\]\.title/);
  assert.equal(collection.revision, 2);
});

test("short canvas edits preserve existing question options and Thought branches", () => {
  const conversation = createConversation("owner", "short-edits", "怎么安排休息？");
  const edit = (fields) => callExperienceTool("edit_experiences", conversation, fields);
  const collection = conversation.experiences;
  const branches = [{ id: "quiet", label: "安静休息", question: "哪里适合待一会儿？" }];
  edit({
    questions: [{ question: "怎么休息？" }, { question: "哪些时候有空？", type: "multiple_choice", options: ["周六", "周日"] }],
    thoughts: [{ title: "留一点空档", intro: "不用安排一整天。", branches }],
  });
  const [text, choice] = collection.questions;
  const [thought] = collection.thoughts;
  assert.equal(text.type, "text");

  const updated = edit({
    questions: [{ id: choice.id, question: "周末哪些时候有空？" }],
    thoughts: [{ id: thought.id, title: "给休息留点空档" }],
  });
  assert.deepEqual(updated.changes.map(({ fields }) => fields), [["question"], ["title"]]);
  assert.deepEqual(collection.questions[1], { ...choice, version: 2, question: "周末哪些时候有空？" });
  assert.deepEqual(collection.thoughts[0], { ...thought, version: 2, title: "给休息留点空档" });

  edit({ questions: [{ id: choice.id, type: "text" }], thoughts: [{ id: thought.id, branches: [] }] });
  assert.equal(collection.questions[1].type, "text");
  assert.equal(collection.questions[1].options, undefined);
  assert.deepEqual(collection.thoughts[0].branches, []);
});

test("conversation shows successful question writes and reads archived question receipts", () => {
  const question = { kind: "question", operation: "add", status: "success" };
  const call = { id: "edit", name: "edit_experiences", output: { changes: [
    { ...question, id: "saved", label: "准备哪天出发？" },
    { ...question, id: "removed", label: "准备去哪里？" },
    { ...question, id: "removed", operation: "remove" },
    { ...question, id: "skipped", status: "skipped", label: "未保存的题" },
    { ...question, id: "unchanged", operation: "update", fields: [], label: "重复的题" },
  ] } };
  assert.deepEqual(writtenCanvasQuestions(call), [{ key: "edit/saved", canvasId: "saved", question: "准备哪天出发？" }]);
});

test("shared question drafts compose the same answers for canvas and conversation", () => {
  const { answerFromDraft, emptyQuestionDraft, questionDraftKey } = require("../lib/canvas-interactions.ts");
  const single = { id: "q1", question: "去哪？", type: "single_choice", options: ["A", "B"], version: 2 };
  assert.equal(questionDraftKey(single), "q1@2");
  assert.equal(answerFromDraft(single, emptyQuestionDraft), undefined);
  assert.equal(answerFromDraft(single, { choices: ["B"], custom: "" }), "B");
  assert.deepEqual(answerFromDraft(single, { choices: ["B"], custom: " 自己写 " }), { choices: [], custom: "自己写" });
  const multiple = { ...single, type: "multiple_choice" };
  assert.deepEqual(answerFromDraft(multiple, { choices: ["A", "B"], custom: "" }), ["A", "B"]);
  assert.deepEqual(answerFromDraft(multiple, { choices: ["A"], custom: "补充" }), { choices: ["A"], custom: "补充" });
  const text = { id: "q2", question: "说说", type: "text", version: 1 };
  assert.equal(answerFromDraft(text, { choices: [], custom: "  " }), undefined);
  assert.equal(answerFromDraft(text, { choices: [], custom: "好" }), "好");
});

test("canvas question can stage a selected option and identifies a staged draft", () => {
  const question = { id: "q1", version: 1, question: "去哪？", type: "single_choice", options: ["A", "B"] };
  const props = { question, disabled: false, submitting: false, onStage() {}, onDraftChange() {} };
  const draft = { choices: ["B"], custom: "" };
  const stagedAction = (answer) => ({ type: "answer", id: question.id, version: question.version, answer });
  const render = (overrides) => renderToStaticMarkup(React.createElement(CanvasQuestionCard, { ...props, draft, ...overrides }));

  assert.match(render({ draft: { choices: [], custom: "" } }), /<button type="submit" disabled=""/);
  assert.match(render({ draft: { choices: [], custom: "" }, stagedAction: stagedAction("B") }), /<button type="submit" data-remove-staged="true">移除暂存<\/button>/);
  assert.match(render({ draft: { choices: [], custom: "" }, stagedAction: stagedAction("B"), disabled: true }), /<button type="submit" disabled="" data-remove-staged="true">移除暂存<\/button>/);
  assert.match(render(), /<button type="submit">/);
  assert.match(render({ stagedAction: stagedAction("B") }), /<button type="submit" disabled="" data-staged="true">已暂存/);
  assert.match(render({ stagedAction: stagedAction("A") }), /<button type="submit">更新暂存/);
  assert.match(render({ disabled: true }), /<button type="submit" disabled=""/);
  assert.match(render({ submitting: true }), /<button type="submit" disabled=""/);
  assert.match(renderToStaticMarkup(React.createElement(StageButton, {
    label: "暂存想法", staged: true, unchanged: false, remove: true, disabled: false, submitting: false,
  })), /<button type="submit" data-remove-staged="true">移除暂存<\/button>/);
});

test("conversation question keeps options behind a collapsed head and shows a saved answer", () => {
  const question = { id: "q1", version: 1, question: "读完这三年，你最想拿到的是哪一样？", type: "single_choice", options: ["A", "B"] };
  const base = { question, draft: { choices: [], custom: "" }, onDraftChange() {}, disabled: false, onStage() {} };
  const markup = renderToStaticMarkup(React.createElement(ConversationQuestion, base));
  assert.match(markup, /留给你的问题/);
  assert.match(markup, /aria-expanded="false"/);
  assert.match(markup, /class="disclosure-panel"/);
  assert.match(markup, /data-open="false"/);
  assert.match(markup, /暂存回答/);
  assert.match(markup, /type="radio"/);
  const removeStaged = renderToStaticMarkup(React.createElement(ConversationQuestion, { ...base, stagedAnswer: "B" }));
  assert.match(removeStaged, /data-remove-staged="true">移除暂存<\/button>/);
  const answered = renderToStaticMarkup(React.createElement(ConversationQuestion, { ...base, question: { ...question, answer: "B" } }));
  assert.match(answered, /已提交/);
  assert.match(answered, />B</);
  assert.doesNotMatch(answered, /type="radio"/);
});

test("card reads and empty searches keep readable previews", () => {
  const base = { kind: "tool", id: "read", modelId: "model", callId: "tool-call", durationMs: 1 };
  const read = renderToStaticMarkup(React.createElement(InlineCall, { ended: true, call: { ...base,
    name: "read_experiences", input: { ids: ["saved-card"] }, output: { items: [{ title: "已存经历", sections: [{ heading: "后来", text: "已存详情" }] }], missing: ["missing-card"] } } }));
  assert.match(read, /class="disclosure-toggle inline-call-row" aria-expanded="false"/);
  assert.match(read, /已读取 1 张人物卡片/);
  assert.match(read, /已存经历/);
  assert.match(read, /1 张指定卡片未找到/);
  assert.doesNotMatch(read, /<pre>|missing-card|调用参数|工具返回/);
  assert.doesNotMatch(read, /class="search-preview"/);
  const search = renderToStaticMarkup(React.createElement(InlineCall, { ended: true, call: { ...base,
    name: "search_zhihu", input: { query: "异地" }, output: { items: [] } } }));
  assert.match(search, /class="disclosure-toggle inline-call-row" aria-expanded="false"/);
  assert.match(search, /本次搜索没有找到结果/);
  assert.doesNotMatch(search, /<pre>|调用参数|工具返回|调用数据/);
  const inspector = renderToStaticMarkup(React.createElement(AgentStatus, { modelUsage: summarizeModelUsage([]), turns: [{ id: 1, message: "读取", status: "done", entries: [{ ...base,
    name: "read_experiences", input: { ids: ["saved-card"] }, output: { items: [{ sections: [{ heading: "后来", text: "已存详情" }] }] } }] }] }));
  assert.doesNotMatch(inspector, /调用参数|工具返回|运行过程/);
});

test("usage stays partial for older calls and the inspector shows context in K", () => {
  const call = { kind: "model", id: "flash", name: "deepseek-flash", input: {}, durationMs: 1,
    usage: { input: 24_000, output: 800, hit: 20_000, miss: 4_000 },
    cost: { units: 760_000, period: "off-peak", rates: { hit: .02, miss: 1, output: 4 } } };
  const legacy = { ...call, id: "legacy", usage: { input: 2_000, output: 100 }, cost: undefined };
  const summary = summarizeModelUsage([legacy, call, call]);
  assert.equal(summary.input, 26_000);
  assert.equal(summary.output, 900);
  assert.equal(summary.hitRate, 20_000 / 24_000);
  assert.equal(summary.cost, 760_000);
  assert.equal(summary.missingCost, 1);
  const markup = renderToStaticMarkup(React.createElement(AgentStatus, { modelUsage: summary,
    turns: [{ id: 1, message: "用量", status: "done", entries: [legacy, call] }] }));
  assert.match(markup, /上下文 24\.8K \/ 1,048\.6K/);
  assert.match(markup, /83\.3%/);
  assert.match(markup, /0\.0076/);
  assert.match(markup, /部分用量或费用缺失/);
  assert.doesNotMatch(markup, /本轮用量/);
  assert.doesNotMatch(markup, /Flash · 空闲价/);
});

test("inspector labels cumulative usage and lists every user message", () => {
  const usageCall = (id, input, output, units) => ({ kind: "model", id, name: "deepseek-flash", input: {}, durationMs: 1,
    usage: { input, output, hit: input, miss: 0 },
    cost: { units, period: "off-peak", rates: { hit: .02, miss: 1, output: 4 } } });
  const turns = [
    { id: 1, message: "第一问\n再补充一点", status: "done", entries: [usageCall("text", 1_000, 100, 10_000)] },
    { id: 2, message: "画布问答｜要不要继续\n我的回答：要", status: "done",
      canvasSubmission: { type: "question", id: "q1", version: 1, question: "要不要继续", questionType: "text", answer: "要" },
      entries: [usageCall("answer", 2_000, 200, 20_000)] },
  ];
  const markup = renderToStaticMarkup(React.createElement(AgentStatus, {
    modelUsage: summarizeModelUsage(turns.flatMap(completedModelCalls)), turns,
  }));
  assert.match(markup, /用量汇总/);
  assert.match(markup, /消息用量明细/);
  assert.match(markup, /<table class="usage-table">/);
  assert.match(markup, /<th scope="col">输入<\/th>/);
  assert.match(markup, /第一问 再补充一点/);
  assert.match(markup, /问答/);
  assert.match(markup, /要不要继续/);
  assert.match(markup, /0\.0001/);
  assert.match(markup, /0\.0002/);
});

test("inspector assembles each finished turn and marks what the next turn added", () => {
  const system = { role: "system", content: "规则" };
  const tools = [{ type: "function", function: { name: "search_zhihu", parameters: {} } }];
  const first = { role: "user", content: "第一问" };
  const firstCall = { role: "assistant", content: null,
    tool_calls: [{ id: "c1", type: "function", function: { name: "search_zhihu", arguments: "{}" } }] };
  const firstTool = { role: "tool", tool_call_id: "c1", content: "{\"items\":[]}" };
  const firstAnswer = { role: "assistant", content: "第一答" };
  const firstModel = { kind: "model", id: "m1", name: "deepseek-flash", historyLength: 0, durationMs: 1,
    input: { messages: [system, first, firstCall, firstTool], tools },
    output: { choices: [{ message: { content: "第一答" } }] } };
  const second = { role: "user", content: "第二问\n\n【画布状态】{\"revision\":2}" };
  const secondCall = { role: "assistant", content: null,
    tool_calls: [{ id: "c2", type: "function", function: { name: "read_experiences", arguments: "{}" } }] };
  const secondTool = { role: "tool", tool_call_id: "c2", content: "{\"items\":[]}" };
  const secondModel = { kind: "model", id: "m2", name: "deepseek-flash", historyLength: 4, durationMs: 1,
    input: { messages: [system, first, firstCall, firstTool, firstAnswer, second, secondCall, secondTool], tools },
    output: { choices: [{ message: { content: "第二答" } }] } };
  const turns = [
    { id: 1, message: "第一问", status: "done", entries: [firstModel] },
    { id: 2, message: "第二问", status: "done", entries: [secondModel] },
  ];

  const firstSegments = contextSegments(firstModel, turns[0]);
  const secondSegments = contextSegments(secondModel, turns[1]);
  assert.equal(firstSegments.length, 6);
  assert.equal(secondSegments.length, 11);
  assert.match(secondSegments.map(({ label }) => label).join(" "), /历史 · 用户/);
  assert.match(secondSegments.map(({ label }) => label).join(" "), /画布索引/);
  const diff = diffSegments(secondSegments, firstSegments, 5);
  assert.equal(diff.filter(({ diff: state }) => state === "added").length, 5);

  const start = initialSnapshot(firstModel);
  assert.equal(start.segments.length, 2);
  assert.equal(start.messages.length, 1);
  const firstDiff = buildSnapshot(firstModel, turns[0], start);
  assert.equal(firstDiff.segments.filter(({ diff: state }) => state === "added").length, 4);

  const previous = buildSnapshot(firstModel, turns[0]);
  const snapshot = buildSnapshot(secondModel, turns[1], previous);
  assert.equal(snapshot.removed, 0);
  assert.equal(snapshot.rewritten, false);
  const markup = renderToStaticMarkup(React.createElement(AgentStatus, {
    modelUsage: summarizeModelUsage([firstModel, secondModel]), turns,
  }));
  assert.match(markup, /上下文装配/);
  assert.match(markup, /第 2 轮结束/);
  assert.match(markup, /相对第 1 轮：新增 5 段/);
  assert.match(markup, /之前轮次/);
  assert.match(markup, /画布索引/);
  assert.match(markup, /第 2 轮/);
});

test("model rows keep thoughts and errors while the separate draft area describes live canvas work", () => {
  const call = { kind: "model", id: "model", name: "fixture", input: {} };
  const render = (updates = {}, live = false) => renderToStaticMarkup(React.createElement(InlineCall, {
    call: { ...call, ...updates }, ended: !live, live,
  }));
  assert.equal(render({}, true), "");
  assert.equal(render({ durationMs: 1, output: { choices: [{ message: { content: "正文" } }] } }), "");
  const thinking = render({ streamedThought: "比对材料" }, true);
  assert.match(thinking, /class="disclosure-toggle inline-call-row" aria-expanded="true"/);
  assert.match(thinking, /比对材料/);
  const drafts = {
    0: { kind: "cards", progress: { argumentChars: 120, groups: 0, people: 1 } },
    1: { kind: "question" },
    2: { kind: "cards", progress: { argumentChars: 120, groups: 0, people: 0, operation: "experiments",
      experiment: 2, experiments: 1, experimentField: "outputs" } },
  };
  assert.equal(render({ drafts, streamPhase: "tool_arguments" }, true), "");
  const drafting = renderToStaticMarkup(React.createElement(ModelDraftRows, { drafts }));
  assert.match(drafting, /已写完 1 份人物草稿/);
  assert.match(drafting, /正在写问题/);
  assert.match(drafting, /第 2 个实验 · 正在配置计算与反馈/);
  assert.match(drafting, /已写完 1 个实验草稿/);
  assert.equal(modelDraftActivity({ 1: drafts[1] }), "正在写问题");
  assert.equal(modelDraftActivity({ 2: drafts[2] }), "正在配置实验");
  assert.doesNotMatch(drafting, /inline-call-row|模型响应/);
  const failure = render({ durationMs: 2, error: { code: "upstream_timeout", message: "模型请求超时" } });
  assert.match(failure, /模型调用异常/);
  assert.match(failure, /模型请求超时/);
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
});

test("live model events publish the first thought and phases immediately and batch interleaved draft progress", ({ mock }) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const events = [];
  const stream = modelStream("model", (event) => events.push(event), true);
  const tool = (index, args, name = "edit_experiences") => stream.receive({ kind: "tool", index, name, arguments: args });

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
  for (const ch of "连续流式输出的正文片段") batched.receive({ kind: "tool", index: 0, name: "edit_experiences", arguments: (partial += ch) });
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

test("a malformed Zhihu item does not discard valid items later in the list", async () => {
  await withFetch(async () => Response.json({ Code: 0, Data: { Items: [null, {},
    { Title: "一", ContentText: "摘录", Url: source.url }, { Title: "二", ContentText: "摘录", Url: source.url },
  ] } }), async () => {
    const result = await search("zhihu", "mixed-fixture", 2);
    assert.deepEqual(result.items.map(({ title }) => title), ["一", "二"]);
    assert.ok(result.warnings.length);
  });
});

test("model streams reset the idle timer on reasoning and tool arguments, but not keepalives", { timeout: 2000 }, async ({ mock }) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const encoder = new TextEncoder();
  let push;
  await withFetch(async (_, { signal }) => new Response(new ReadableStream({
    start(controller) {
      push = (text) => controller.enqueue(encoder.encode(text));
      signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
    },
  }), { headers: { "content-type": "text/event-stream" } }), async () => {
    const settings = llmSettings();
    settings.profile = { ...settings.profile, streamProbe: true, modelTimeoutMs: 60 };
    const start = () => callModel(settings, [{ role: "user", content: "找亲历" }], { modelCalls: 1 },
      () => {}, new AbortController().signal);
    const advance = async (ms) => {
      mock.timers.tick(ms);
      await new Promise(setImmediate);
    };
    const send = (delta, finish_reason = null) =>
      push("data: " + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + "\n\n");

    const result = start();
    await advance(0);
    await advance(45);
    send({ reasoning_content: "整理来源。" });
    await advance(0);
    await advance(45);
    send({ tool_calls: [{ index: 0, id: "read", type: "function", function: { name: "read_experiences", arguments: "{" } }] });
    await advance(0);
    await advance(45);
    send({ tool_calls: [{ index: 0, function: { arguments: "}" } }] }, "tool_calls");
    push("data: [DONE]\n\n");
    assert.equal((await result).message.tool_calls[0].function.arguments, "{}");

    const stalled = assert.rejects(start(), { code: "upstream_timeout" });
    await advance(0);
    send({ reasoning_content: "整理来源。" });
    await advance(0);
    await advance(45);
    push(": keep-alive\n\n");
    await advance(0);
    await advance(15);
    await stalled;
  });
});

test("a terminal probe event finishes immediately even if the connection stays open", { timeout: 2000 }, async () => {
  for (const type of ["run.end", "run.stopped", "run.error"]) {
    let canceled = false;
    const events = [];
    await withFetch(async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode(JSON.stringify({ type }) + "\n")); },
      cancel() { canceled = true; return new Promise(() => {}); },
    })), async () => {
      await readProbe({}, new AbortController().signal, (event) => events.push(event), "/api/probe", undefined,
        { connect: 100, idle: 100, total: 300 });
      assert.deepEqual(events.map(({ type }) => type), [type]);
      assert.equal(canceled, true);
    });
  }
});

test("probe submission and silent streams both time out and release the reader", { timeout: 2000 }, async () => {
  await withFetch(() => new Promise(() => {}), async () => {
    await assert.rejects(readProbe({}, new AbortController().signal, () => {}, "/api/probe", undefined,
      { connect: 20, idle: 200, total: 300 }), { code: "stream_connect_timeout" });
  });
  let canceled = false;
  await withFetch(async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"type":"run.start","conversationId":"test"}\n')); },
    cancel() { canceled = true; },
  })), async () => {
    await assert.rejects(readProbe({}, new AbortController().signal, () => {}, "/api/probe", undefined,
      { connect: 100, idle: 20, total: 300 }), { code: "stream_idle_timeout" });
    assert.equal(canceled, true);
  });
});

test("a gateway failure before run.start triggers progress recovery and preserves application errors", async () => {
  await withFetch(async () => new Response("<h1>Gateway timeout</h1>", { status: 504 }), async () => {
    await assert.rejects(readProbe({}, new AbortController().signal, () => {}), { code: "stream_gateway_error" });
  });
  await withFetch(async () => Response.json({ error: { code: "llm_not_configured", message: "模型尚未配置。" } }, { status: 503 }), async () => {
    await assert.rejects(readProbe({}, new AbortController().signal, () => {}), { code: "llm_not_configured", message: "模型尚未配置。" });
  });
});

test("regular API requests time out during both connection and JSON reading", { timeout: 2000 }, async () => {
  await withFetch(() => new Promise(() => {}), async () => {
    await assert.rejects(api("/api/conversations", undefined, "GET", undefined, { timeoutMs: 20 }), { code: "request_timeout" });
  });
  await withFetch(async () => ({ ok: true, json: () => new Promise(() => {}) }), async () => {
    await assert.rejects(api("/api/conversations", undefined, "GET", undefined, { timeoutMs: 20 }), { code: "request_timeout" });
  });
});

test("gateway read errors show the HTTP status and a truncated probe logs timing without its content", async ({ mock }) => {
  await withFetch(async () => new Response("Rate limited", { status: 429 }), async () => {
    await assert.rejects(api("/api/conversations"), { status: 429, message: "请求失败（HTTP 429），请稍后重试。" });
  });
  const warn = mock.method(console, "warn", () => {});
  await withFetch(async () => new Response('{"type":"run.start","runId":"fixture-run"}\n', {
    headers: { "cf-ray": "fixture-ray" },
  }), async () => {
    await assert.rejects(readProbe({ message: "原始提问" }, new AbortController().signal, () => {}), { code: "stream_closed" });
  });
  const [label, detail] = warn.mock.calls[0].arguments;
  assert.equal(label, "PathLab 探索流中断");
  assert.equal(detail.status, 200);
  assert.equal(detail.runId, "fixture-run");
  assert.equal(detail.rayId, "fixture-ray");
  assert.equal(detail.code, "stream_closed");
  assert.ok(detail.elapsedMs >= detail.sinceLastReceivedMs && detail.sinceLastReceivedMs >= 0);
  assert.ok(!JSON.stringify(detail).includes("原始提问"));
});

test("main probe keepalives sustain the connection beyond the former 210-second limit", { timeout: 2000 }, async ({ mock }) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const encoder = new TextEncoder();
  let send;
  await withFetch(async () => new Response(new ReadableStream({
    start(controller) {
      send = (line) => controller.enqueue(encoder.encode(line));
      send('{"type":"run.start","conversationId":"test"}\n');
    },
  })), async () => {
    const events = [];
    const finished = readProbe({}, new AbortController().signal, ({ type }) => events.push(type))
      .then(() => undefined, (error) => error);
    await new Promise(setImmediate);
    for (let elapsed = 15_000; elapsed <= 255_000; elapsed += 15_000) {
      mock.timers.tick(15_000);
      send("\n");
      await new Promise(setImmediate);
    }
    send('{"type":"run.end"}\n');
    assert.equal(await finished, undefined);
    assert.deepEqual(events, ["run.start", "run.end"]);
  });
});

test("probe cancellation works and explicit legacy total deadlines still apply", { timeout: 2000 }, async () => {
  let heartbeat;
  let canceled = false;
  await withFetch(async () => new Response(new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      controller.enqueue(encoder.encode('{"type":"run.start","conversationId":"test"}\n'));
      heartbeat = setInterval(() => controller.enqueue(encoder.encode("\n")), 5);
    },
    cancel() { canceled = true; clearInterval(heartbeat); },
  })), async () => {
    const events = [];
    try {
      await assert.rejects(readProbe({}, new AbortController().signal, ({ type }) => events.push(type), "/api/probe", undefined,
        { connect: 100, idle: 70, total: 140 }), { code: "stream_timeout" });
      assert.deepEqual(events, ["run.start"]);
      assert.equal(canceled, true);
    } finally { clearInterval(heartbeat); }
  });
  await withFetch(() => new Promise(() => {}), async () => {
    const controller = new AbortController();
    const reason = new Error("已切换对话");
    const stream = readProbe({}, controller.signal, () => {});
    const request = api("/api/conversations", undefined, "GET", undefined, { signal: controller.signal });
    const results = [assert.rejects(stream, (error) => error === reason), assert.rejects(request, (error) => error === reason)];
    controller.abort(reason);
    await Promise.all(results);
  });
});

test("offline questions do not say submitting, and busy or offline chats remain deletable", () => {
  const form = renderToStaticMarkup(React.createElement(QuestionsForm, { pending: { id: "q", questions: [
    { id: "one", type: "text", question: "已知条件" },
  ] }, submitting: false, disabled: true, onAnswer() {} }));
  assert.ok(!form.includes("正在提交"));
  assert.ok(form.includes("<fieldset disabled="));
  const history = renderToStaticMarkup(React.createElement(HistoryPanel, {
    items: [{ id: "busy", title: "运行中的对话", updatedAt: 1, revision: 1, status: "running" }],
    loading: false, error: "", disabled: true, readOnly: true, notice: "", onClose() {}, onOpen() {}, onRename() {}, onDelete() {},
  }));
  const button = history.match(/<button\b[^>]*aria-label="删除[^"]*"[^>]*>/u)?.[0];
  assert.ok(button);
  assert.ok(!button.includes("disabled"));
});

test("a disabled composer explains connection failures and exposes reconnect or sign-in", () => {
  const props = { modelCatalog: { models: [{ id: "deepseek", name: "DeepSeek", reasoningLevels: [] }] },
    zhihuReady: true, accountId: "account", accountName: "测试成员", connected: false, checkingConnection: false, connectionError: "",
    sessionExpired: false, cacheError: "", onReconnect() {}, onLogout() {},
  };
  const disconnected = renderToStaticMarkup(React.createElement(Workbench, props));
  assert.ok(disconnected.includes("连接尚未确认，请重新连接后发送。"));
  assert.ok(disconnected.includes("重新连接</button>"));
  assert.ok(disconnected.includes('aria-describedby="message-send-status"'));
  assert.ok(disconnected.includes("测试成员"));
  assert.ok(disconnected.includes("退出登录"));
  assert.ok(!disconnected.includes("run-indicator"));
  assert.ok(!disconnected.includes("agent-status-toggle"));
  assert.ok(!disconnected.includes("new-chat"));
  assert.ok(!disconnected.includes("sign-out-button"));
  const expired = renderToStaticMarkup(React.createElement(Workbench, { ...props,
    sessionExpired: true, connectionError: "登录已失效，请重新登录后发送。",
  }));
  assert.ok(expired.includes("登录已失效，请重新登录后发送。"));
  assert.ok(expired.includes("重新登录</button>"));
  assert.ok(!expired.includes("重新连接</button>"));
  const quotaView = renderToStaticMarkup(React.createElement(QuotaIndicator, {
    connected: true, accountName: "测试成员",
    quota: { status: "ok", remainingPercent: 79, resetAt: Date.now() + 60_000 },
    onOpen() {}, onLogout() {},
  }));
  assert.ok(quotaView.includes('aria-label="账号与今日额度，剩余 79%"'));
  assert.ok(quotaView.includes("79%"));
  assert.ok(quotaView.includes("测试成员"));
  assert.ok(quotaView.includes("退出登录"));
});

function memoryIndexedDB() {
  const stores = new Map(["accounts", "history", "details"].map((name) => [name, new Map()]));
  const db = { close() {}, transaction() {
    let timer;
    const transaction = { abort() { clearTimeout(timer); transaction.onabort?.(); }, objectStore(name) {
      const data = stores.get(name);
      const complete = () => { clearTimeout(timer); timer = setTimeout(() => transaction.oncomplete?.(), 0); };
      return {
        get(key) {
          const request = {};
          queueMicrotask(() => { request.result = structuredClone(data.get(JSON.stringify(key))); request.onsuccess?.(); complete(); });
          return request;
        },
        put(value, key) { data.set(JSON.stringify(key), structuredClone(value)); complete(); },
        delete(key) { data.delete(JSON.stringify(key)); complete(); },
      };
    } };
    return transaction;
  } };
  return { open() {
    const request = {};
    queueMicrotask(() => { request.result = db; request.onsuccess?.(); });
    return request;
  } };
}

test("offline deletion survives stale history, late details and confirmation", async () => {
  const previous = globalThis.indexedDB;
  globalThis.indexedDB = memoryIndexedDB();
  try {
    const conversation = { id: "deleted", title: "测试", updatedAt: 1, revision: 2, status: "running", turns: [] };
    const replay = { version: 1, runs: [{ runId: "recorded" }] };
    await localHistory.saveManifest("account", { version: 1, conversations: [conversation] });
    await localHistory.saveLocalConversation("account", conversation);
    await localHistory.saveLocalReplay("account", conversation.id, conversation.revision, replay);
    assert.deepEqual(await localHistory.localReplay("account", conversation.id), replay);
    assert.equal(await localHistory.localReplay("different-account", conversation.id), undefined);
    await localHistory.deleteLocalConversation("account", conversation.id);
    const deleted = await localHistory.localManifest("account");
    assert.deepEqual(deleted.conversations, []);
    assert.deepEqual(deleted.pendingDeletes, [conversation.id]);
    assert.equal(await localHistory.localConversation("account", conversation.id), undefined);
    const stale = await localHistory.saveManifest("account", { version: 2, conversations: [conversation] });
    assert.deepEqual(stale.conversations, []);
    await localHistory.saveLocalConversation("account", { ...conversation, revision: 3 });
    await localHistory.saveLocalReplay("account", conversation.id, 3, replay);
    assert.equal(await localHistory.localConversation("account", conversation.id), undefined);
    assert.equal(await localHistory.localReplay("account", conversation.id), undefined);
    await localHistory.confirmConversationDeletion("account", conversation.id);
    assert.deepEqual((await localHistory.localManifest("account")).pendingDeletes, []);
    await localHistory.saveLocalConversation("different-account", conversation);
    assert.ok(await localHistory.localConversation("different-account", conversation.id));
  } finally { globalThis.indexedDB = previous; }
});
