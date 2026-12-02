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
    send({ tool_calls: [{ index: 0, id: "read", type: "function", function: { name: "read_canvas", arguments: "{" } }] });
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
  assert.equal(detail.lastEvent, "run.start");
  assert.ok(detail.elapsedMs >= detail.sinceLastReceivedMs && detail.sinceLastReceivedMs >= 0);
  assert.ok(!JSON.stringify(detail).includes("原始提问"));
});

test("truncated and malformed probe frames contain no payload text in diagnostics", async ({ mock }) => {
  mock.method(console, "warn", () => {});
  for (const [tail, code] of [["", "stream_closed"], ["\n", "stream_protocol_error"]]) {
    const diagnostics = [];
    const wire = '{"type":"run.start","runId":"fixture-run"}\n{"type":"assistant.delta","text":"对话正文' + tail;
    await withFetch(async () => new Response(wire), async () => {
      await assert.rejects(readProbe({}, new AbortController().signal, () => {}, "/api/probe", undefined,
        undefined, (info) => diagnostics.push(info)), { code });
    });
    assert.equal(diagnostics[0].code, code);
    assert.match(diagnostics[0].message, /最后事件 run\.start/);
    assert.ok(!JSON.stringify(diagnostics).includes("对话正文"));
  }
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

