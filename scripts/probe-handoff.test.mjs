import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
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
  runAgentTurn,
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

async function runSlice(messages, { handoffs, elapsedMs = 0, checkpoint: resumed, recordedEvents = [] } = {}) {
  const runId = "slice-1";
  const conversation = createConversation("owner", "chat", "本轮提问");
  const started = { type: "run.start", conversationId: conversation.id, runId };
  const archive = { message: "本轮提问", events: [...recordedEvents, started] };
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

test("a new role can register its own prompt and tool, and the shared loop returns a bad call for correction", async () => {
  const name = "room_capacity";
  const prompt = "你是会议室预订助手。先查询会议室可以容纳的人数。";
  const definition = { type: "function", function: { name, description: "查询指定会议室人数上限。" } };
  const messages = [{ role: "user", content: "A 会议室能坐几个人？" }];
  const malformed = callsTool(name);
  malformed.tool_calls[0].function.arguments = '{"room":';
  const valid = callsTool(name, { room: "A" });
  const replies = [malformed, valid, { content: "A 会议室最多可以坐 8 个人。" }];
  const events = [];
  const execution = [];
  let queries = 0;

  const result = await withFetch(async (_, request) => {
    const input = JSON.parse(request.body);
    assert.deepEqual(input.tools, [definition]);
    assert.deepEqual(input.messages.slice(0, 2), [{ role: "system", content: prompt }, ...messages]);
    assert.equal(events.at(-1)?.type, "model.start");
    if (queries > 0) {
      const failed = queries === 1;
      const previousCall = (failed ? malformed : valid).tool_calls[0];
      const tool = input.messages.at(-1);
      assert.equal(tool.role, "tool");
      assert.equal(tool.tool_call_id, previousCall.id);
      const fields = JSON.parse(tool.content);
      if (failed) assert.equal(fields.error.code, "invalid_tool_json");
      else assert.deepEqual(fields, { seats: 8 });
    }
    const message = replies[queries++];
    assert.ok(message, "unexpected model call");
    return Response.json({ choices: [{ message: { role: "assistant", ...message } }] });
  }, () => runAgentTurn({
    role: {
      prompt,
      tools: [{ definition, label: "查询会议室人数", execute(fields) {
        execution.push(fields);
        return { seats: 8 };
      } }],
    },
    messages,
    settings: llmSettings("working"),
    signal: new AbortController().signal,
    emit: (event) => { events.push(event); },
  }));

  assert.equal(queries, 3);
  assert.deepEqual(execution, [{ room: "A" }]);
  assert.equal(result.kind, "reply");
  assert.equal(result.message.content, replies[2].content);
  assert.deepEqual(events.map(({ type }) => type), [
    "model.start", "model.finish", "tool.start", "tool.finish",
    "model.start", "model.finish", "tool.start", "tool.finish",
    "model.start", "assistant.delta", "model.finish",
  ]);
  assert.equal(events[2].label, "查询会议室人数");
  assert.equal(events[2].id, events[3].id);
  assert.equal(events[3].error.code, "invalid_tool_json");
  assert.deepEqual(events[7].output, { seats: 8 });
  assert.equal(events[9].text, replies[2].content);
  assert.equal(events[10].output.choices[0].message.content, replies[2].content);
});

test("the shared runtime retries a transient model failure once and reports a provider refusal without retry", async () => {
  const requests = [];
  const events = [];
  const run = () => runAgentTurn({
    role: { prompt: "你是简短应答助手。" },
    messages: [{ role: "user", content: "继续吧。" }],
    settings: llmSettings("working"),
    signal: new AbortController().signal,
    emit: (event) => { events.push(event); },
  });
  await withFetch(async (_, request) => {
    requests.push(request.body);
    if (requests.length === 1) return Response.json({ choices: [] });
    return Response.json({ choices: [{ message: { role: "assistant", content: "好，我们继续。" } }] });
  }, async () => {
    const result = await run();
    assert.equal(result.kind, "reply");
    assert.equal(result.message.content, "好，我们继续。");
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[0], requests[1]);
  assert.equal(events[1].error.code, "upstream_response");
  assert.equal(events[1].id, events[0].id);
  assert.notEqual(events[2].id, events[0].id);
  assert.deepEqual(events.slice(2).map(({ type }) => type), ["model.start", "assistant.delta", "model.finish"]);

  requests.length = 0;
  events.length = 0;
  await withFetch(async (_, request) => {
    requests.push(request.body);
    return Response.json({ choices: [] });
  }, async () => {
    await assert.rejects(run(), { code: "upstream_response" });
  });
  assert.equal(requests.length, 2);
  assert.deepEqual(events.filter(({ type }) => type === "model.finish").map(({ error }) => error?.code),
    ["upstream_response", "upstream_response"]);

  requests.length = 0;
  events.length = 0;
  await withFetch(async (_, request) => {
    requests.push(request.body);
    return new Response(null, { status: 401 });
  }, async () => {
    await assert.rejects(run(), { code: "upstream_auth" });
  });
  assert.equal(requests.length, 1);
  assert.deepEqual(events.map(({ type }) => type), ["model.start", "model.finish"]);
  assert.equal(events[1].error.code, "upstream_auth");
});

test("probe hands off after two model calls and completed tool batches", async () => {
  const result = await runSlice([callsTool("read_canvas"), callsTool("read_canvas")], { handoffs: 3, elapsedMs: 800 });
  assert.equal(result.calls, 2);
  assert.equal(result.terminal.type, "run.handoff");
  assert.equal(result.checkpoint.handoffs, 4);
  assert.equal(result.checkpoint.elapsedMs, result.terminal.elapsedMs);
  assert.ok(result.terminal.elapsedMs >= 800);
  assert.equal(result.checkpoint.toolBatch, undefined);
  assert.deepEqual(result.checkpoint.messages.map(({ role }) => role), ["user", "assistant", "tool", "assistant", "tool"]);
  assert.equal(resumableRunId(result.conversation), result.terminal.runId);
});

test("the system prompt uses the Beijing date and stays byte-identical across same-day handoffs", async ({ mock }) => {
  let now = Date.parse("2026-11-30T16:00:00Z");
  mock.method(Date, "now", () => now);
  const systemMessages = ({ events }) => events.filter(({ type }) => type === "model.start")
    .map(({ input }) => input.messages[0]);
  const first = await runSlice([callsTool("read_canvas"), callsTool("read_canvas")]);
  assert.equal(first.terminal.type, "run.handoff");
  const [system, secondCall] = systemMessages(first);
  assert.equal(system.role, "system");
  assert.ok(system.content.startsWith("你是 PathLab 的探索搭档"));
  assert.ok(system.content.endsWith("\n当前北京时间日期：2026-12-01"));
  assert.deepEqual(secondCall, system);

  now = Date.parse("2026-12-01T15:59:59Z");
  assert.deepEqual(systemMessages(await runSlice([{ content: "继续探索。" }], { checkpoint: first.checkpoint })), [system]);

  now += 1_000;
  assert.deepEqual(systemMessages(await runSlice([{ content: "今天的新探索。" }])), [
    { ...system, content: system.content.replace(/2026-12-01$/, "2026-12-02") },
  ]);
});

test("probe hands off a heavy model response before executing any of its tools", async () => {
  for (const message of [callsTool("edit_canvas"), callsTool("read_canvas", {}, "思".repeat(12_000))]) {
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
  const { checkpoint } = await runSlice([callsTool("read_canvas", { unused: "字".repeat(12_000) })]);
  const result = await runSlice([], { checkpoint });
  assert.equal(result.calls, 0);
  assert.equal(result.terminal.type, "run.handoff");
  assert.equal(result.checkpoint.handoffs, 2);
  assert.equal(result.checkpoint.toolBatch, undefined);
  assert.equal(result.checkpoint.messages.at(-1).role, "tool");
});

test("even a small canvas edit gets its own slice before the next model request", async () => {
  for (const name of ["edit_canvas", "edit_experiences"]) {
    const { checkpoint } = await runSlice([callsTool("edit_canvas")]);
    if (name === "edit_experiences") {
      delete checkpoint.toolBatch.canvasToolVersion;
      checkpoint.messages.at(-1).tool_calls[0].function.name = name;
    }
    const result = await runSlice([], { checkpoint });
    assert.equal(result.calls, 0);
    assert.equal(result.terminal.type, "run.handoff");
    assert.equal(result.checkpoint.handoffs, 2);
    assert.equal(result.checkpoint.toolBatch, undefined);
    assert.deepEqual(result.events.map(({ type }) => type), ["run.start", "tool.start", "tool.finish", "run.handoff"]);
    assert.equal(result.events.find(({ type }) => type === "tool.start").name, name);
    assert.equal(result.events.find(({ type }) => type === "tool.finish").error, undefined);
  }
});

test("standalone continuation calls execute for archived batches and stop at the current tool boundary", async () => {
  const offer = { invitation: "接着找经历？", request: "看看预算相近的人的经历。" };
  const { checkpoint } = await runSlice([callsTool("edit_canvas")]);
  delete checkpoint.toolBatch.canvasToolVersion;
  checkpoint.messages[checkpoint.messages.length - 1] = { role: "assistant", ...callsTool("offer_continuation", offer) };
  const restored = await runSlice([], { checkpoint });
  const [saved] = restored.conversation.experiences.continuations;
  assert.deepEqual(restored.events.find(({ type }) => type === "tool.finish").output, saved);
  assert.deepEqual([saved.invitation, saved.request], [offer.invitation, offer.request]);
  assert.deepEqual(restored.conversation.experiences.order, [`continuation:${saved.id}`]);

  const current = await runSlice([callsTool("offer_continuation", offer), { content: "先聊聊搜索方向。" }]);
  assert.equal(current.events.find(({ type }) => type === "tool.finish").error.code, "unknown_tool");
  assert.equal(current.conversation.experiences.continuations, undefined);
});

test("retried model requests keep the canvas contract the original request used", async () => {
  const id = "pending-model";
  const input = { model: "fixture", stream: false, messages: [{ role: "user", content: "本轮提问" }] };
  const recordedEvents = [{ type: "model.start", id, input }];
  const reply = callsTool("edit_canvas", { continuations: [{ invitation: "继续看看？", request: "看看旧式单条邀请。" }] });
  for (const current of [false, true]) {
    const checkpoint = { modelId: "working", modelCalls: 1, pendingModelId: id, messages: [...input.messages],
      ...(current && { pendingCanvasToolId: id }) };
    const retried = await runSlice([reply], { checkpoint, recordedEvents });
    assert.deepEqual(retried.events.findLast(({ type }) => type === "model.start").input, input);
    assert.equal(retried.checkpoint.toolBatch.canvasToolVersion, current ? 2 : undefined);
    const executed = await runSlice([], { checkpoint: retried.checkpoint });
    assert.equal(executed.events.find(({ type }) => type === "tool.finish").output.changes[0].status, current ? "skipped" : "success");
    assert.equal(executed.conversation.experiences.continuations?.length ?? 0, current ? 0 : 1);
  }
});

test("fresh model requests translate archived tool names and pending requests are retried unchanged", async () => {
  const archivedCall = { id: "old-read", type: "function", function: { name: "read_experiences", arguments: '{"ids":["edit_experiences"]}' } };
  const messages = [
    { role: "user", content: "read_experiences" },
    { role: "assistant", content: null, reasoning_content: "已读取画布", tool_calls: [archivedCall] },
    { role: "tool", tool_call_id: archivedCall.id, content: '{"revision":1}' },
  ];
  const savedRequest = { model: "fixture", messages, stream: false, tools: [{ type: "function", function: { name: "read_experiences" } }] };
  const sent = [];
  await withFetch(async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [{ message: { content: "继续探索" } }] });
  }, async () => {
    const run = { modelCalls: 2 };
    const emit = () => {};
    const signal = new AbortController().signal;
    await callModel(llmSettings("working"), messages, run, emit, signal);
    await callModel(llmSettings("working"), messages, run, emit, signal, { retry: { input: savedRequest } });
  });
  assert.deepEqual(sent[0].messages, [messages[0], { ...messages[1], tool_calls: [
    { ...archivedCall, function: { ...archivedCall.function, name: "read_canvas" } },
  ] }, messages[2]]);
  assert.deepEqual(sent[0].tools.map(({ function: { name } }) => name).sort(), ["edit_canvas", "read_canvas", "search_web", "search_zhihu"]);
  assert.equal(archivedCall.function.name, "read_experiences");
  assert.deepEqual(sent[1], savedRequest);
});

test("a light probe and a large final answer complete in one request", async () => {
  const result = await runSlice([callsTool("read_canvas"), { content: "回答".repeat(12_000) }]);
  assert.equal(result.calls, 2);
  assert.equal(result.terminal.type, "run.end");
  assert.equal(result.checkpoint, undefined);
  assert.ok(!result.events.some(({ type }) => type === "run.handoff"));
});

test("the persisted handoff budget ends the loop without exposing a resume ID", async () => {
  const result = await runSlice([callsTool("edit_canvas")], { handoffs: 40 });
  assert.equal(result.terminal.type, "run.error");
  assert.equal(result.terminal.error.code, "handoff_budget");
  assert.equal(result.checkpoint.handoffs, 40);
  assert.equal(resumableRunId(result.conversation), undefined);
});

test("a committed handoff reaches the browser while the replay write is still pending", { timeout: 2_000 }, async ({ mock }) => {
  const warn = mock.method(console, "warn", () => {});
  const runId = "slow-replay";
  const conversation = createConversation("owner", "chat", "本轮提问");
  const started = { type: "run.start", conversationId: conversation.id, runId };
  const archive = { message: "本轮提问", events: [started] };
  conversation.history.push(archive);
  const run = { modelId: "working", modelCalls: 0, messages: [{ role: "user", content: archive.message }] };
  conversation.run = run;
  const replay = Promise.withResolvers();
  let checkpoint;
  let tape;
  let work;
  const store = {
    lastVerifiedAt: Date.now(),
    serializeEvent: JSON.stringify,
    async save(_conversation, finished) {
      if (finished) checkpoint = structuredClone(archive.events.at(-1));
    },
    async saveReplay(_id, _runId, _order, recording) {
      await replay.promise;
      tape = JSON.parse(recording);
    },
  };
  const stop = new AbortController();
  try {
    await withFetch(async (input) => {
      if (input !== "/api/probe") return Response.json({ choices: [{ message: callsTool("edit_canvas") }] });
      const recording = recordProbe({ runId, startedAt: Date.now(), turnIndex: 0, message: archive.message }, {}, "op");
      return new Response(createProbeStream({ store, conversation, run, settings: llmSettings("working"), started, archive,
        recording, runId, order: 1, stop, signal: stop.signal, requestSignal: new AbortController().signal,
        live: new Map(), waitUntil: (task) => { work = task; } }));
    }, async () => {
      const result = await readProbe({}, AbortSignal.timeout(1_000), () => {});
      assert.equal(result.type, "run.handoff");
      assert.deepEqual(result, checkpoint);
      assert.equal(tape, undefined);
    });
  } finally {
    replay.resolve();
    await work;
  }
  assert.deepEqual(tape.frames.at(-1).event, checkpoint);
  assert.equal(warn.mock.callCount(), 0, "reading the handoff and canceling the HTTP body is normal");
});

const plannedHandoff = (runId, elapsedMs = 10) => ({ type: "run.handoff", runId, elapsedMs });
const sliceStart = (runId, previous) => ({ type: "run.start", conversationId: "chat", runId,
  ...(previous && { resume: { runId: previous, handoff: true } }) });
const wire = (...events) => new Response(events.map((event) => JSON.stringify(event) + "\n").join(""));

test("automatic recovery recognizes its saved submission before acknowledgment and skips other turns and stops", () => {
  const { recoveryRunId } = require("../lib/client/client-api.ts");
  const accepted = { ...sliceStart("first"), operationId: "submitted-id" };
  const resumed = sliceStart("later", "first");
  const failure = { type: "run.error", error: { code: "run_interrupted" } };
  const plan = { conversationId: "chat", operationId: "submitted-id", remainingAttempts: 2 };
  const detail = { id: "chat", status: "ready", resumableRunId: "later", turns: [{ events: [accepted, resumed, failure] }] };
  assert.equal(recoveryRunId(detail, plan), "later");
  assert.equal(recoveryRunId(detail, { ...plan, operationId: "unknown", runId: "later" }), "later");
  assert.equal(recoveryRunId({ ...detail, status: "running" }, plan), undefined);
  assert.equal(recoveryRunId({ ...detail, turns: [...detail.turns, { events: [sliceStart("other"), failure] }] }, plan), undefined);
  assert.equal(recoveryRunId({ ...detail, turns: [{ events: [accepted, resumed, { type: "run.stopped" }] }] }, plan), undefined);
});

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
          { id: "c2", type: "function", function: { name: "search_web", arguments: JSON.stringify({ query: "fast-query" }) } },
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
    assert.equal(parsed.pathname.split("/").at(-1), query === "slow-query" ? "zhihu_search" : "global_search");
    if (query === "slow-query") await slowGate.promise;
    return Response.json({ Code: 0, Data: { Items: [{ Title: query, ContentText: "内容", Url: `https://example.com/${query}` }], HasMore: false } });
  }, async () => {
    await runProbe(conversation, run, llmSettings("working"), (event, mode) => {
      seen.push({ type: event.type, callId: event.callId, id: event.id, mode, output: event.output });
      if (event.type === "tool.finish" && mode === "stream") slowGate.resolve();
    }, new AbortController().signal, async () => {});
  }, { ZHIHU_SEARCH_INTERVAL_MS: "0" });
  const starts = seen.filter(({ type }) => type === "tool.start");
  const finishes = seen.filter(({ type }) => type === "tool.finish");
  assert.deepEqual(starts.map(({ mode }) => mode), [true, undefined]);
  assert.equal(finishes[0].mode, "stream", "faster search result must stream immediately before slow search resolves");
  assert.equal(finishes[1].mode, undefined, "final search completion triggers the single batch flush");
  assert.deepEqual(finishes.map(({ output }) => output?.scope), ["web", "zhihu"]);
  assert.deepEqual(conversation.turns[0].messages.filter(({ role }) => role === "tool")
    .map(({ tool_call_id, content }) => [tool_call_id, JSON.parse(content).scope]), [["c1", "zhihu"], ["c2", "web"]]);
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

test("save failures release the lease via interrupt and record accurate slice diagnostics", async ({ mock }) => {
  mock.method(console, "error", () => {});
  mock.method(console, "warn", () => {});
  const runId = "slice-save-fail";
  const conversation = createConversation("owner", "chat", "测试保存失败");
  const started = { type: "run.start", conversationId: conversation.id, runId };
  const archive = { message: "测试保存失败", events: [started] };
  conversation.history.push(archive);
  conversation.busy = true;
  const run = {
    modelId: "working",
    modelCalls: 1,
    elapsedMs: 25_000,
    canvasRevision: conversation.experiences.revision,
    canvasTitle: conversation.title,
    resumeModel: {},
    messages: [
      { role: "user", content: archive.message },
      { role: "assistant", content: null, tool_calls: [
        { id: "c1", type: "function", function: { name: "read_canvas", arguments: "{}" } },
      ] },
    ],
    toolBatch: { modelId: "m1", results: [] },
  };
  conversation.run = run;

  const diagnosticRows = [];
  const mockDb = {
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async run() {
              if (sql.includes("INSERT INTO probe_diagnostics")) diagnosticRows.push(params);
              return { results: [], meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };

  let saveCalls = 0;
  const interrupted = [];
  const store = {
    queries: 0,
    lastVerifiedAt: Date.now(),
    serializeEvent: JSON.stringify,
    async save() {
      this.queries += 1;
      saveCalls += 1;
      if (saveCalls === 1) return;
      // 模拟 tool.start 下发后短暂静默，再在 tool.finish 落库时失败。
      if (saveCalls === 2) await new Promise((resolve) => setTimeout(resolve, 25));
      throw new Error("D1_ERROR: no such column: atlas_turn: SQLITE_ERROR");
    },
    async interrupt(id, activeRunId) {
      this.queries += 1;
      interrupted.push([id, activeRunId]);
      return true;
    },
    async saveReplay() {
      this.queries += 1;
    },
  };

  const recording = recordProbe({ runId, startedAt: Date.now(), turnIndex: 0, message: archive.message }, {}, "op");
  const stop = new AbortController();
  const events = await environment.run({ ...settings, DB: mockDb }, async () => {
    const stream = createProbeStream({
      store, conversation, run, settings: llmSettings("working"), started, archive,
      recording, runId, order: 1, stop, signal: stop.signal, requestSignal: new AbortController().signal,
      live: new Map(), baseD1Queries: 2, rayId: "ray-save-fail",
    });
    return (await new Response(stream).text()).trim().split("\n").map(JSON.parse);
  });

  // tool.start (1) -> tool.finish 失败 (2) -> 终态保存不再第 3 次重放同一保存失败 (3)
  assert.equal(saveCalls, 3);
  assert.deepEqual(interrupted, [[conversation.id, runId]]);
  const terminal = events.at(-1);
  assert.equal(terminal.type, "run.error");
  assert.equal(terminal.error.code, "save_failed");
  assert.equal(terminal.error.message, "保存进度时遇到问题，请同步后继续本轮。");
  assert.ok(terminal.elapsedMs >= 25_000, "wire terminal event keeps cumulative turn elapsedMs");
  assert.deepEqual(archive.events.at(-1), terminal);

  assert.equal(diagnosticRows.length, 1);
  const [, , source, code, message, owner, convId, diagRunId, , elapsedMs, sinceLastMs, d1Queries, rayId] = diagnosticRows[0];
  assert.equal(source, "server");
  assert.equal(code, "save_failed");
  assert.match(message, /no such column: atlas_turn/);
  assert.equal(owner, "owner");
  assert.equal(convId, conversation.id);
  assert.equal(diagRunId, runId);
  assert.ok(elapsedMs < 5_000, "diagnostic elapsedMs reports current slice duration rather than previous handoffs");
  assert.ok(sinceLastMs >= 15, "sinceLastMs captures silence before writing the terminal error chunk");
  assert.equal(d1Queries, 2 + store.queries);
  assert.equal(rayId, "ray-save-fail");
});

function conversationStoreTestDatabase() {
  const loader = transpiledRequire(import.meta.url);
  let ConversationStore;
  try {
    ({ ConversationStore } = loader.require("../lib/server/agent/conversation-store.ts"));
  } finally {
    loader.restore();
  }
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE accounts (id TEXT PRIMARY KEY, history_version INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE conversations (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, updated_at INTEGER NOT NULL,
      revision INTEGER NOT NULL DEFAULT 0, waiting INTEGER NOT NULL DEFAULT 0, active_run TEXT,
      lease_until INTEGER, commit_id TEXT, atlas_slot INTEGER, atlas_turn INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE conversation_parts (
      conversation_id TEXT NOT NULL, section TEXT NOT NULL, ordinal INTEGER NOT NULL, chunk INTEGER NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY (conversation_id, section, ordinal, chunk)
    );
    CREATE TABLE operations (owner TEXT NOT NULL, id TEXT NOT NULL, conversation_id TEXT NOT NULL, submitted_at INTEGER, PRIMARY KEY (owner, id));
    INSERT INTO accounts (id) VALUES ('acct');
  `);
  sqlite.exec(readFileSync(new URL("../migrations/0020_conversation_branches.sql", import.meta.url), "utf8"));
  const db = {
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      const wrap = (params) => ({
        execSync() {
          if (stmt.columns().length) return { results: stmt.all(...params), meta: { changes: 0 } };
          return { results: [], meta: { changes: Number(stmt.run(...params).changes) } };
        },
        async run() { return this.execSync(); },
        async first() { return stmt.get(...params) ?? null; },
        async all() { return { results: stmt.all(...params), meta: { changes: 0 } }; },
      });
      return { bind: (...params) => wrap(params), ...wrap([]) };
    },
    async batch(statements) {
      return statements.map((statement) => statement.execSync());
    },
  };

  return { ConversationStore, db, sqlite };
}

test("ConversationStore.interrupt releases the lease as run_interrupted instead of user stop", async () => {
  const { ConversationStore, db } = conversationStoreTestDatabase();
  const store = new ConversationStore(db, "acct");
  const conversation = createConversation("acct", "conv-1", "提问");
  const runId = await store.claim(conversation, "op-1", true);
  conversation.run = { modelId: "working", modelCalls: 0, resumeModel: { model: "fixture", endpoint: "https://model.example/", profileId: "generic" }, messages: [{ role: "user", content: "提问" }] };
  conversation.history.push({ message: "提问", events: [{ type: "run.start", conversationId: conversation.id, runId }] });
  await store.save(conversation, false);

  assert.equal(await store.interrupt(conversation.id, runId), true);
  assert.equal((await store.status(conversation.id)).status, "ready");
  const detail = await store.detail(conversation.id);
  assert.equal(detail.status, "ready");
  assert.equal(detail.resumableRunId, runId);
  assert.equal(detail.turns[0].events.at(-1).error.code, "run_interrupted");
});

test("a stopped run cannot write replay after its turn is reverted and replaced", async () => {
  const { ConversationStore, db, sqlite } = conversationStoreTestDatabase();
  const store = new ConversationStore(db, "acct");
  const id = "replay-race";
  const conversation = createConversation("acct", id, "");
  const runId = await store.claim(conversation, "old-operation", true);
  const snapshot = JSON.stringify({ title: conversation.title, experiences: conversation.experiences,
    revision: 0, input: { message: "原来的输入" } });
  conversation.history.push({ message: "原来的输入", events: [{ type: "run.start", conversationId: id, runId }] });
  await store.save(conversation, false, snapshot);
  const order = conversation.revision;
  assert.equal(await store.stop(id, runId, true), true);
  const revertStore = new ConversationStore(db, "acct");
  const { revision } = await revertStore.status(id);
  const { conversation: reverted } = await revertStore.revert(id, 0, revision);
  assert.equal(reverted.hasReplay, undefined);
  assert.deepEqual(reverted.turns, []);
  assert.equal(sqlite.prepare("SELECT COUNT(*) as n FROM conversation_parts WHERE section GLOB 'replay-stop-*'").get().n, 0);

  const newStore = new ConversationStore(db, "acct");
  const replacement = await newStore.load(id);
  const nextRunId = await newStore.claim(replacement, "new-operation", true);
  replacement.history.push({ message: "重新提问", events: [{ type: "run.start", conversationId: id, runId: nextRunId }] });
  await newStore.save(replacement, false, snapshot);
  const tape = JSON.stringify({ runId, startedAt: 1, turnIndex: 0, message: "原来的输入", frames: [] });
  await store.saveReplay(id, runId, order, tape, 0);
  const replacementTape = { runId: nextRunId, startedAt: 2, turnIndex: 0, message: "重新提问", frames: [] };
  await newStore.saveReplay(id, nextRunId, replacement.revision, JSON.stringify(replacementTape), 0);
  assert.deepEqual(await newStore.replay(id), { version: 1, runs: [replacementTape] });
});

test("a recording that arrives after an edit stays with the branch containing its original run", async () => {
  const { ConversationStore, db } = conversationStoreTestDatabase();
  const original = new ConversationStore(db, "acct");
  const id = "late-branch-replay";
  const conversation = createConversation("acct", id, "");
  const runId = await original.claim(conversation, "old-operation", true);
  const snapshot = JSON.stringify({ title: conversation.title, experiences: conversation.experiences,
    revision: 0, input: { message: "原来的输入" } });
  conversation.history.push({ message: "原来的输入", events: [{ type: "run.start", conversationId: id, runId }, { type: "run.end" }] });
  await original.save(conversation, true, snapshot);

  const editing = new ConversationStore(db, "acct");
  const fork = await editing.load(id, false, 0);
  editing.forkAt(fork, 0, fork.revision, "edited", "新版本");
  const newRunId = await editing.claim(fork, "new-operation", true);
  fork.history.push({ message: "新版本", events: [{ type: "run.start", conversationId: id, runId: newRunId }, { type: "run.end" }] });
  await editing.save(fork, true, snapshot);

  const tape = { runId, startedAt: 1, turnIndex: 0, message: "原来的输入", frames: [] };
  await original.saveReplay(id, runId, conversation.revision, JSON.stringify(tape), 0);
  assert.deepEqual(await editing.replay(id, "edited"), { version: 1, runs: [] });
  await editing.switchBranch(id, "original", fork.revision);
  assert.deepEqual(await editing.replay(id, "original"), { version: 1, runs: [tape] });
});
