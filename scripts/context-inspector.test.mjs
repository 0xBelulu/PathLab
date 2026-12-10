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

test("card reads and empty searches keep readable previews", () => {
  const base = { kind: "tool", id: "read", modelId: "model", callId: "tool-call", durationMs: 1 };
  const read = renderToStaticMarkup(React.createElement(InlineCall, { ended: true, call: { ...base,
    name: "read_canvas", input: { ids: ["saved-card"] }, output: { items: [{ title: "已存经历", sections: [{ heading: "后来", text: "已存详情" }] }], missing: ["missing-card"] } } }));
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
    name: "read_canvas", input: { ids: ["saved-card"] }, output: { items: [{ sections: [{ heading: "后来", text: "已存详情" }] }] } }] }] }));
  assert.doesNotMatch(inspector, /调用参数|工具返回|运行过程/);
});


test("web search has a live activity message and readable context labels", () => {
  const { experienceActivity } = require("../lib/client/chat-state.ts");
  const query = "图书馆 延长开放时间 公告";
  const search = { kind: "tool", id: "search", name: "search_web", modelId: "m1", callId: "c1", input: { query } };
  assert.equal(experienceActivity([search]), "正在全网查证公开信息");
  assert.equal(experienceActivity([{ ...search, interrupted: true }]), "正在看你的问题");
  const output = { scope: "web", items: [{ title: "开放时间公告", url: "https://example.com/notice" }] };
  assert.equal(experienceActivity([{ ...search, durationMs: 1, output }]), "正在看你的问题");
  const preview = renderToStaticMarkup(React.createElement(InlineCall, { ended: true, call: { ...search, durationMs: 1, output } }));
  assert.match(preview, /全网搜索/);
  assert.match(preview, /开放时间公告/);

  const messages = [
    { role: "system", content: "规则" }, { role: "user", content: "查查这条消息。" },
    { role: "assistant", content: null, tool_calls: [{ id: "c1", function: { name: "search_web", arguments: JSON.stringify({ query }) } }] },
    { role: "tool", tool_call_id: "c1", content: JSON.stringify(output) },
  ];
  const segments = contextSegments({ kind: "model", id: "m2", name: "fixture", historyLength: 0, input: { messages } });
  assert.equal(segments.find(({ kind }) => kind === "call")?.detail, "全网搜索");
  assert.equal(segments.find(({ kind }) => kind === "tool")?.label, "工具结果 · 全网搜索");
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

test("turn diagnostics indexes one input snapshot and all recorded model responses", () => {
  const { formatTurnDiagnostics } = require("../lib/client/turn-diagnostics.ts");
  const toolCalls = [{ id: "c1", type: "function", function: { name: "edit_canvas", arguments: '{"notes":[' } }];
  const first = { kind: "model", id: "m1", name: "deepseek-flash", durationMs: 12, httpStatus: 200,
    input: { messages: [{ role: "user", content: "只在首个输入出现" }] }, streamedThought: "重复的实时思考",
    output: { usage: { completion_tokens: 100 }, choices: [{ message: { reasoning_content: "先检查工具\n再写入", tool_calls: toolCalls } }] } };
  const messages = [{ role: "system", content: "规则" }, { role: "user", content: "之前的问题" },
    { role: "assistant", content: "之前的回答" }, { role: "user", content: "本轮整理" },
    { role: "tool", tool_call_id: "c1", content: '{"error":"缺少正文"}' }];
  const tools = [{ type: "function", function: { name: "edit_canvas", parameters: {} } }];
  const input = { messages, tools, tool_choice: "auto", reasoning_effort: "high" };
  const second = { ...first, id: "m2", input: { ...input, model: first.name, stream: true, stream_options: { include_usage: true } },
    streamedThought: "依据错误调整\n", output: undefined, error: { code: "llm_length", message: "生成中断" } };
  const third = { ...first, id: "m3", input: undefined, output: undefined, streamedThought: undefined, interrupted: true };
  const entries = [first, { kind: "tool", id: "t1", modelId: "m1", callId: "c1", name: "edit_canvas", output: { raw: "独立工具回执" } },
    second, { kind: "assistant", id: "m2", text: "未完成" }, third,
    { kind: "tool", id: "t2", modelId: "m3", callId: "c2", name: "search_zhihu", input: { query: "复习" } }];
  const text = formatTurnDiagnostics({ id: 2, message: "本轮整理", status: "error", entries }, 2);
  const diagnostics = JSON.parse(text);
  assert.equal(Object.keys(diagnostics)[0], "index");
  assert.equal(diagnostics.turn, 2);
  assert.equal(diagnostics.index.input.request, 2);
  assert.deepEqual(diagnostics.input, input);
  assert.deepEqual(diagnostics.responses, [
    { thinking: ["先检查工具", "再写入"], output: { tool_calls: toolCalls } },
    { thinking: ["依据错误调整", ""], output: { content: "未完成", error: second.error } },
    { thinking: null, output: { interrupted: true, recordedToolCalls: [{ id: "c2", name: "search_zhihu", input: { query: "复习" } }] } },
  ]);
  assert.doesNotMatch(text, /独立工具回执|重复的实时思考|只在首个输入出现|completion_tokens|httpStatus|durationMs|include_usage/);

  function assertIndexed(field, [start, end], value) {
    const section = text.split("\n").slice(start - 1, end).join("\n").trim().replace(/,$/, "");
    assert.deepEqual(JSON.parse(`{${section}}`), { [field]: value });
  }
  assertIndexed("input", diagnostics.index.input.lines, input);
  assert.equal(diagnostics.index.responses.length, 3);
  diagnostics.index.responses.forEach(({ request, model, thinking, output }, order) => {
    assert.equal(request, order + 1);
    assert.equal(model, first.name);
    assertIndexed("thinking", thinking, diagnostics.responses[order].thinking);
    assertIndexed("output", output, diagnostics.responses[order].output);
  });

  const unavailable = JSON.parse(formatTurnDiagnostics({ status: "running", entries: [third] }, 1));
  assert.equal(unavailable.input, null);
  assert.equal(unavailable.index.input.request, null);
});

test("turn diagnostics are available for model-only turns", () => {
  const model = { kind: "model", id: "m1", name: "deepseek-flash", input: { messages: [{ role: "system", content: "规则" }] } };
  const waiting = { id: 1, message: "等待模型调用", status: "running", entries: [] };
  const render = (turns) => renderToStaticMarkup(React.createElement(AgentStatus, { turns, modelUsage: summarizeModelUsage([]) }));
  assert.doesNotMatch(render([waiting]), /复制本轮诊断/);
  const markup = render([waiting, { id: 2, message: "整理", status: "done", entries: [model] }]);
  assert.equal(markup.match(/复制本轮诊断/g)?.length, 1);
  assert.match(markup, /上下文装配.*class="agent-turn-heading".*第 2 轮.*复制本轮诊断/);
});


test("inspector assembles each finished turn and marks what the next turn added", () => {
  const system = { role: "system", content: "规则" };
  const tools = [{ type: "function", function: { name: "search_zhihu", parameters: {} } }];
  const first = { role: "user", content: "第一问" };
  const firstCall = { role: "assistant", content: "我先查查你提到的方向。",
    reasoning_content: "先核对来源，再搜索。",
    tool_calls: [{ id: "c1", type: "function", function: { name: "search_zhihu", arguments: "{}" } }] };
  const firstTool = { role: "tool", tool_call_id: "c1", content: "{\"items\":[]}" };
  const firstAnswer = { role: "assistant", content: "第一答", reasoning_content: "从已查到的经历入手。" };
  const firstModel = { kind: "model", id: "m1", name: "deepseek-flash", historyLength: 0, durationMs: 1,
    input: { messages: [system, first, firstCall, firstTool], tools },
    output: { choices: [{ message: firstAnswer }] } };
  const second = { role: "user", content: "第二问\n\n【画布状态】{\"revision\":2}" };
  const secondCall = { role: "assistant", content: null, reasoning_content: "先找出复习表。",
    tool_calls: [{ id: "c2", type: "function", function: { name: "read_canvas", arguments: "{}" } }] };
  const secondTool = { role: "tool", tool_call_id: "c2", content: JSON.stringify({ items: [], notes: [{ id: "note", title: "复习表", version: 1 }] }) };
  const secondModel = { kind: "model", id: "m2", name: "deepseek-flash", historyLength: 4, durationMs: 1,
    input: { messages: [system, first, firstCall, firstTool, firstAnswer, second, secondCall, secondTool], tools },
    output: { choices: [{ message: { content: "第二答", reasoning_content: "读完回执再回答。" } }] } };
  const turns = [
    { id: 1, message: "第一问", status: "done", entries: [firstModel] },
    { id: 2, message: "第二问", status: "done", entries: [secondModel] },
  ];

  const firstSegments = contextSegments(firstModel, turns[0]);
  const secondSegments = contextSegments(secondModel, turns[1]);
  assert.equal(firstSegments.length, 7);
  assert.equal(secondSegments.length, 14);
  assert.deepEqual(firstSegments.filter(({ messageIndex }) => messageIndex === 2).map(({ kind, content }) => [kind, content]), [
    ["thought", firstCall.reasoning_content], ["call", firstCall.tool_calls], ["answer", firstCall.content],
  ]);
  assert.deepEqual(secondSegments.filter(({ messageIndex }) => messageIndex === 4).map(({ kind, content }) => [kind, content]), [
    ["thought", firstAnswer.reasoning_content], ["answer", firstAnswer.content],
  ]);
  assert.match(secondSegments.map(({ label }) => label).join(" "), /历史 · 用户/);
  assert.match(secondSegments.map(({ label }) => label).join(" "), /画布索引/);
  assert.equal(secondSegments.find(({ kind, historical }) => kind === "tool" && !historical)?.detail, "1 份参考文档");
  const diff = diffSegments(secondSegments, firstSegments, 5);
  assert.equal(diff.filter(({ diff: state }) => state === "added").length, 5);

  const start = initialSnapshot(firstModel);
  assert.equal(start.segments.length, 2);
  assert.equal(start.messages.length, 1);
  const firstDiff = buildSnapshot(firstModel, turns[0], start);
  assert.equal(firstDiff.segments.filter(({ diff: state }) => state === "added").length, 5);

  const previous = buildSnapshot(firstModel, turns[0]);
  const snapshot = buildSnapshot(secondModel, turns[1], previous);
  assert.equal(snapshot.removed, 0);
  assert.equal(snapshot.rewritten, false);
  const markup = renderToStaticMarkup(React.createElement(AgentStatus, {
    modelUsage: summarizeModelUsage([firstModel, secondModel]), turns,
  }));
  assert.match(markup, /上下文装配/);
  assert.match(markup, /title="相对第 1 轮".*新增 5 段/);
  const summaries = [...markup.matchAll(/<details class="context-row"><summary[^>]*>(.*?)<\/summary>/g)];
  assert.ok(summaries.some(([, content]) => content.includes("之前轮次") && content.includes("4 条消息")));
  assert.equal(markup.match(/data-added="true"/g)?.length, 6);
  assert.match(markup, /画布索引/);
  assert.match(markup, /先核对来源，再搜索。/);
  assert.deepEqual(summaries.slice(-5).map(([, content]) => content.match(/class="context-name">([^<]+)/)[1]),
    ["模型发起工具调用", "工具结果 · 读取画布", "工具定义", "模型思考", "模型回复"]);
  assert.match(markup, /读完回执再回答。/);
  assert.doesNotMatch(markup, /本次请求的模型输出|含模型思考/);
  assert.equal(markup.match(/class="context-stack"/g)?.length, 1);
  assert.match(markup, /aria-label="第 2 轮，共 2 轮"/);
});

test("the recorded draft revision keeps thinking, tool call and text in one list without a request snapshot", () => {
  const { formatTurnDiagnostics } = require("../lib/client/turn-diagnostics.ts");
  const { reduceAgentTurn } = require("../lib/client/agent-turn.ts");
  const { consultationTutorialRounds } = require("../lib/client/tutorial-scripts/consultation.ts");
  const turn = consultationTutorialRounds[2].frames.reduce((view, { event }) => reduceAgentTurn(view, event),
    { id: 3, message: "润色第一段", status: "running", entries: [] });
  const markup = renderToStaticMarkup(React.createElement(AgentStatus, { turns: [turn] }));
  assert.match(markup, /模型请求未保存.*模型思考.*模型发起工具调用.*局部修改草稿.*模型回复.*已经顺好了/s);
  assert.doesNotMatch(markup, /系统提示词|本轮消息|本次请求的模型输出/);
  assert.equal(markup.match(/class="context-stack"/g)?.length, 1);
  assert.equal(JSON.parse(formatTurnDiagnostics(turn, 3)).input, null);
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

test("shared Agent shows progress before the first chunk and only keeps thoughts and errors as model rows", () => {
  const fixture = transpiledRequire(import.meta.url);
  try {
    const { AgentWorkspace } = fixture.require("../components/agent/agent-workspace.tsx");
    const model = { id: "fixture", name: "测试模型", reasoningLevels: [{ id: "high", label: "高" }] };
    const composerProps = { draft: "", onDraftChange() {}, onSubmitText() {}, models: [model],
      selection: { modelId: model.id, reasoningLevel: "high" }, onChangeSelection() {},
      quickReplies: [{ label: "再了解一下", onClick() {} }] };
    const modelCall = { kind: "model", id: "m1", name: model.name };
    const turn = { id: 1, message: "帮我找候选题", status: "running", entries: [modelCall] };
    const render = (updates = {}) => renderToStaticMarkup(React.createElement(AgentWorkspace, {
      turns: [{ ...turn, ...updates }], composerProps,
    })).split('class="agent-status-panel"')[0];
    const waiting = render();
    assert.match(waiting, /role="status"><span><\/span>正在处理/);
    assert.doesNotMatch(waiting, /conversation-process-toggle|inline-call-row/);
    assert.match(waiting, /快捷回答.*再了解一下.*<textarea/);
    assert.match(waiting, /思考强度/);

    const thought = { ...modelCall, streamedThought: "先比对几条资料。" };
    const thinking = render({ entries: [thought] });
    assert.match(thinking, /inline-call-row" aria-expanded="true".*>正在思考<\/span>/);
    assert.doesNotMatch(thinking, /class="working"/);
    const preparing = render({ entries: [{ ...thought, streamPhase: "tool_arguments" }] });
    assert.match(preparing, /inline-call-row" aria-expanded="false".*>思考<\/span>/);
    assert.match(preparing, /正在准备工具调用/);

    const reply = { kind: "assistant", id: "m2", text: "先从这条路试试。" };
    const tool = { kind: "tool", id: "t1", modelId: thought.id, name: "ask_user_question", label: "提问", durationMs: 10 };
    const completed = render({ status: "done", elapsedMs: 3_000, entries: [{ ...thought, durationMs: 2_000, output: {
      choices: [{ message: { content: "原始输出", tool_calls: [{}] } }],
    } }, tool, { ...modelCall, id: reply.id, durationMs: 100 }, reply] });
    assert.match(completed, /conversation-process-toggle" aria-expanded="false"[^>]*>已工作 3 秒/);
    assert.match(completed, /inline-call-row" aria-expanded="false".*>思考<\/span><span class="inline-call-status">耗时 2 秒/);
    assert.match(completed, /先比对几条资料。/);
    assert.match(completed, />提问<\/span>/);
    assert.equal(completed.match(/先从这条路试试。/g)?.length, 1);
    assert.doesNotMatch(completed, /调用模型|模型回复|原始输出|模型发起了/);
    assert.doesNotMatch(render({ status: "done", entries: [{ ...modelCall, id: reply.id, durationMs: 100 }, reply] }),
      /conversation-process-toggle|inline-call-row/);
    const failed = render({ status: "error", entries: [{ ...modelCall, durationMs: 200,
      error: { code: "upstream_timeout", message: "模型请求超时" },
    }] });
    assert.match(failed, /conversation-process-toggle" aria-expanded="true"/);
    assert.match(failed, />模型调用异常<\/span><span class="inline-call-status">超时/);
  } finally { fixture.restore(); }
});

test("interview context shows the full sent prompt and identifies historical placeholders", () => {
  const fixture = transpiledRequire(import.meta.url);
  try {
    const { interviewTrace } = fixture.require("../lib/server/agent/atlas-interview-trace.ts");
    const { restoreInterviewTurn } = fixture.require("../lib/client/interview-turn.ts");
    const { AgentStatus: Inspector } = fixture.require("../components/agent/trace-inspector.tsx");
    const prompt = "小山采访测试\n" + "提示内容".repeat(400) + "\n最后一行提示";
    const start = (content) => ({ type: "model.start", id: "call", model: "fixture", input: { messages: [
      { role: "system", content }, { role: "user", content: "我喜欢做的事" },
    ] } });
    const finish = { type: "model.finish", id: "call", durationMs: 1, output: { choices: [{ message: {
      reasoning_content: "可以先问一个具体的问题。", content: null,
      tool_calls: [{ id: "ask", type: "function", function: { name: "ask_user_question", arguments: "{}" } }],
    } }] } };
    const render = (event) => {
      const turn = restoreInterviewTurn({ id: "first", action: "answer", answer: "我喜欢做的事",
        reply: { text: "问一件具体的事。", options: [] }, work: { elapsedMs: 1, events: [event, finish] } }, 1);
      return renderToStaticMarkup(React.createElement(Inspector, { turns: [turn] }));
    };
    const trace = interviewTrace();
    trace.record(start(prompt));
    assert.equal(trace.events[0].input.messages[0].content, prompt);
    assert.ok(render(trace.events[0]).includes(prompt));
    const old = render(start("小山采访提示词（摘要）"));
    assert.match(old, /这次调用的系统提示词未保存/);
    assert.match(old, /本轮消息.*模型思考.*模型发起工具调用.*对话回复/s);
    assert.equal(old.match(/class="context-stack"/g)?.length, 1);
    assert.doesNotMatch(old, /小山采访提示词（摘要）|复制系统提示词/);
  } finally { fixture.restore(); }
});

