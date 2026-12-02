import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { withFetch } from "./helpers/mock-fetch.mjs";
import { transpiledRequire } from "./helpers/transpile.mjs";

const { require, restore } = transpiledRequire(import.meta.url);
const { AgentWorkspace } = require("../components/agent/agent-workspace.tsx");
const { reduceAgentTurn } = require("../lib/client/agent-turn.ts");
const { readAgentTurnResult } = require("../lib/client/client-api.ts");
const { runAgentTurn } = require("../lib/server/agent/agent-runtime.ts");
const { draftBodyPreview } = require("../lib/server/agent/consultation.ts");
const { configuredProfile } = require("../lib/server/llm-profiles.ts");
restore();

test("consultation previews a complete text prefix while draft tool arguments are still streaming", () => {
  assert.equal(draftBodyPreview('{"body":"你好，\\n想问\\u4f'), "你好，\n想问");
  assert.equal(draftBodyPreview('{"body":"你\\u597d\\"！'), '你好"！');
  assert.equal(draftBodyPreview('{"continue":true,"body":"见面😊","ignored":"其他参数"}'), "见面😊");
  assert.equal(draftBodyPreview('{"body":"你好\\uD83D'), "你好");
  assert.equal(draftBodyPreview('{"continue":false'), undefined);
});

function toolCall(id, name, args) {
  return { index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function modelResponse(delta, finishReason, thought) {
  const choices = (delta, finish_reason = null) => [{ index: 0, delta, finish_reason }];
  const frames = [
    ...(thought ? [{ choices: choices({ reasoning_content: thought }) }] : []),
    { choices: choices(delta) },
    { choices: choices({}, finishReason), usage: { prompt_tokens: 30, completion_tokens: 7 } },
  ];
  return new Response(frames.map((frame) => "data: " + JSON.stringify(frame) + "\n\n").join("") + "data: [DONE]\n\n",
    { headers: { "content-type": "text/event-stream" } });
}

test("registering a prompt and tool drives the default Agent workspace through a recovery and result", async () => {
  const message = "《旅行手记》还有库存吗？";
  const thought = "先查对应书目的库存。";
  const reply = "《旅行手记》还有 4 本。";
  const toolName = "lookup_book_stock";
  const toolLabel = "查询图书库存";
  const executions = [];
  const role = {
    prompt: "你是图书库存助手。调用库存工具确认数量，再用简体中文回复。",
    tools: [{
      definition: { type: "function", function: { name: toolName, description: "查询书名对应的库存",
        parameters: { type: "object", properties: { title: { type: "string" } }, required: ["title"] } } },
      label: toolLabel,
      execute(fields) {
        executions.push(fields);
        return { remaining: 4 };
      },
    }],
  };
  const settings = { key: "fixture-key", endpoint: new URL("https://model.example/chat/completions"),
    model: "fixture-chat", profile: configuredProfile("deepseek") };
  const reasoning = { id: "high", label: "高" };
  const requests = [];
  const path = "/api/agent";
  const encoder = new TextEncoder();
  let turn = { id: 1, status: "running", entries: [], message };
  const events = [];

  await withFetch(async (resource, init) => {
    const input = JSON.parse(init.body);
    if (resource === path) {
      assert.equal(init.headers["X-PathLab-Account"], "fixture-account");
      assert.equal(input.stream, true);
      assert.equal(input.message, message);
      const stream = new ReadableStream({
        start(controller) {
          const emit = (event) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          void runAgentTurn({
            role, settings, signal: init.signal, reasoning,
            messages: [{ role: "user", content: input.message }], emit, publishStream: emit,
          }).then(() => {
            emit({ type: "run.end", elapsedMs: 1_000 });
            controller.close();
          }, (error) => controller.error(error));
        },
      });
      return new Response(stream, { headers: { "content-type": "application/x-ndjson" } });
    }

    assert.equal(String(resource), settings.endpoint.href);
    assert.equal(input.messages[0].content, role.prompt);
    assert.deepEqual(input.tools, [role.tools[0].definition]);
    assert.equal(input.reasoning_effort, reasoning.id);
    assert.equal(input.stream, true);
    requests.push(input);
    if (requests.length === 1) return modelResponse({ tool_calls: [toolCall("unregistered", "invented_tool", {})] }, "tool_calls", thought);
    if (requests.length === 2) {
      assert.equal(JSON.parse(input.messages.at(-1).content).error.code, "unknown_tool");
      return modelResponse({ tool_calls: [toolCall("stock", toolName, { title: "旅行手记" })] }, "tool_calls");
    }
    assert.deepEqual(JSON.parse(input.messages.at(-1).content), { remaining: 4 });
    return modelResponse({ content: reply }, "stop");
  }, async () => {
    await readAgentTurnResult(path, { message }, "fixture-account", {
      timeoutMs: 10_000,
      onEvent(event) {
        events.push(event);
        turn = reduceAgentTurn(turn, event);
        if (event.type === "run.end") return turn;
      },
    });
  });

  assert.equal(requests.length, 3);
  assert.deepEqual(executions, [{ title: "旅行手记" }]);
  assert.equal(events[0].type, "model.start");
  assert.ok(events.some((event) => event.type === "model.stream" && event.update.kind === "reasoning" && event.update.text === thought));
  assert.ok(events.some((event) => event.type === "tool.finish" && event.error?.code === "unknown_tool"));
  assert.ok(events.some((event) => event.type === "tool.finish" && event.output?.remaining === 4));
  assert.equal(turn.status, "done");
  assert.equal(turn.entries.at(-1).text, reply);

  const composerProps = {
    draft: "", onDraftChange() {}, onSubmitText() {},
    models: [{ id: "fixture", name: "测试模型", reasoningLevels: [reasoning] }],
    selection: { modelId: "fixture", reasoningLevel: reasoning.id }, onChangeSelection() {},
  };
  const markup = renderToStaticMarkup(createElement(AgentWorkspace, { heading: "库存助手", turns: [turn], composerProps }));
  const panelStart = markup.indexOf('class="agent-status-panel"');
  assert.ok(panelStart > 0);
  const dialogue = markup.slice(0, panelStart);
  const status = markup.slice(panelStart);
  assert.match(dialogue, /Agent 状态/);
  assert.match(dialogue, /aria-label="发送消息"/);
  assert.match(dialogue, /思考强度/);
  assert.match(dialogue, /已工作 1 秒/);
  assert.match(dialogue, /data-state="failed"/);
  assert.match(dialogue, /unknown_tool/);
  assert.ok(dialogue.includes(thought));
  assert.ok(dialogue.includes(reply));
  assert.ok(dialogue.includes(toolLabel));
  assert.match(dialogue, /调用参数/);
  assert.match(dialogue, /工具返回/);
  assert.match(dialogue, /remaining.*4/);
  assert.match(status, /用量汇总/);
  assert.match(status, /消息用量明细/);
  assert.match(status, /上下文装配/);
  assert.match(status, /复制工具诊断/);
  assert.match(status, /3 次请求 · 2 次工具/);
  assert.ok(status.includes(role.prompt));
});
