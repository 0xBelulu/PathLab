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
