import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { withFetch } from "./helpers/mock-fetch.mjs";
import { transpiledRequire } from "./helpers/transpile.mjs";

const { require, restore } = transpiledRequire(import.meta.url);
const { AgentWorkspace } = require("../components/agent/agent-workspace.tsx");
const { AgentComposer } = require("../components/agent/agent-composer.tsx");
const { MessageComments } = require("../components/agent/message-comments.tsx");
const { MessageQuoteDisclosure, MessageQuotes } = require("../components/agent/message-quotes.tsx");
const { reduceAgentTurn } = require("../lib/client/agent-turn.ts");
const { readAgentTurnResult } = require("../lib/client/client-api.ts");
const { runAgentTurn } = require("../lib/server/agent/agent-runtime.ts");
const { draftBodyPreview } = require("../lib/server/agent/consultation.ts");
const { formatQuestionResponse, hasQuestionAnswer, nextUnansweredQuestion, normalizeQuestionAnswer } = require("../lib/agent-questions.ts");
const { readQuestionResponse } = require("../lib/server/agent/ask-user-question.ts");
const { consultationReplayWindow, restoreConsultationSession } = require("../lib/client/consultation-session.ts");
const { consultationDraftDiff, consultationParagraphChanges } = require("../lib/consultation-diff.ts");
const { readInterviewInput, restoreInterviewTurn, writeInterviewInput } = require("../lib/client/interview-turn.ts");

test("question navigation retains answered items and advances to the next unanswered item", () => {
  const items = ["方向", "时间", "限制"].map((question) => ({ question, label: question, type: "text" }));
  const answers = [{ question: "方向", answer: "写作" }, { question: "时间", answer: "两小时" }];
  assert.equal(nextUnansweredQuestion(items, 0, answers), 2);
  assert.equal(nextUnansweredQuestion(items, -1, answers), 2);
  assert.equal(nextUnansweredQuestion(items, 2, [{ question: "限制", answer: "周末" }]), 0);
  assert.equal(nextUnansweredQuestion(items, 2, answers), -1);
  assert.equal(formatQuestionResponse({ text: "我想先试试。", answers }), "方向\n写作\n\n时间\n两小时\n\n我想先试试。");
});

test("interrupted consultation restores the input and keeps the completed drafts", () => {
  const response = { text: "补充一个细节", answers: [{ question: "方向", answer: "写作" }] };
  const draftsBefore = { versions: ["旧草稿"], current: 0 };
  const turn = { id: 4, message: formatQuestionResponse(response), entries: [], status: "running", draftsBefore, response };
  const saved = { branchId: "edited", archives: [{ id: "original", turns: [], drafts: draftsBefore }], lastTurnId: 4,
    turns: [turn], chat: "", questionDraft: { group: "followup", answers: response.answers },
    drafts: { versions: ["旧草稿", "新草稿"], current: 1 } };
  const restored = restoreConsultationSession(saved);
  assert.deepEqual(restored, { ...saved, chat: response.text, turns: [{ ...turn, status: "stopped", elapsedMs: undefined }] });
  assert.strictEqual(restoreConsultationSession(restored), restored);
  const quotes = [{ source: "draft", text: "旧草稿", start: 0, comment: "修改这里" }];
  assert.deepEqual(restoreConsultationSession({ ...saved, turns: [{ ...turn, quotes }] }).quotes, quotes);
});

test("consultation restores the opening only when there is no conversation or unsent text", () => {
  const drafts = { versions: ["手写草稿"], current: 0 };
  const saved = { branchId: "original", archives: [], turns: [], drafts, chat: "", lastTurnId: 0 };
  assert.deepEqual(restoreConsultationSession(saved), { ...saved, chat: "想向这篇原文的作者请教" });
  const whitespace = { ...saved, chat: " \n" };
  assert.deepEqual(restoreConsultationSession(whitespace), { ...saved, chat: "想向这篇原文的作者请教" });

  const withDraftInput = { ...saved, chat: "想问问当时怎么做决定。" };
  assert.strictEqual(restoreConsultationSession(withDraftInput), withDraftInput);
  const withQuote = { ...saved, quotes: [{ source: "reply:demo", text: "想引用的回复" }] };
  assert.strictEqual(restoreConsultationSession(withQuote), withQuote);
  const response = { text: "先写一版" };
  const turn = { id: 1, status: "done", message: response.text, entries: [], draftsBefore: drafts, response };
  const withHistory = { ...saved, turns: [turn], lastTurnId: turn.id };
  assert.strictEqual(restoreConsultationSession(withHistory), withHistory);
});

test("consultation diffs represent grapheme edits and send only changed paragraphs", () => {
  const base = "你好 👋🏻\n\n旧的问法\n\n谢谢";
  const draft = "你好 👋🏽\n\n新的问法\n\n谢谢";
  const { parts, removed, added } = consultationDraftDiff(base, draft);
  assert.equal(removed, 2);
  assert.equal(added, 2);
  assert.equal(parts.filter(({ kind }) => kind !== "added").map(({ text }) => text).join(""), base);
  assert.equal(parts.filter(({ kind }) => kind !== "removed").map(({ text }) => text).join(""), draft);
  assert.deepEqual(consultationParagraphChanges(base, draft).map(({ fromParagraph, before, after }) => ({ fromParagraph, before, after })), [
    { fromParagraph: 1, before: "你好 👋🏻", after: "你好 👋🏽" },
    { fromParagraph: 2, before: "旧的问法", after: "新的问法" },
  ]);
  assert.deepEqual(consultationParagraphChanges("你好", "你好\n\n补一句"), [
    { fromParagraph: 2, toParagraph: 2, before: "", after: "\n\n补一句" },
  ]);
  assert.deepEqual(consultationParagraphChanges("你好\r\n\r\n谢谢", "你好\n\n谢谢"), [
    { fromParagraph: 2, toParagraph: 2, before: "\r\n\r\n", after: "\n\n" },
  ]);
});

test("the composer preview keeps both ends of a long quote and the message keeps its full text", () => {
  const start = "开".repeat(45) + "👩🏽‍💻";
  const end = "👋🏽" + "尾".repeat(23);
  const middle = "这里是原文中间一段";
  const text = `${start}\n\n${middle}\n\n${end}`;
  const quotes = [{ source: "reply:test", text, comment: "请看这里" }, { source: "reply:test", text: "短引用原样显示。" }];
  const preview = renderToStaticMarkup(createElement(MessageComments, { quotes, panelGroup: "quote-preview", onRemove() {} }));
  assert.ok(preview.includes(`${start}<span class="message-comment-ellipsis" aria-hidden="true">……</span>`));
  assert.ok(preview.includes(`<span class="visually-hidden">中间省略</span>${end}`));
  assert.ok(!preview.includes(middle));
  assert.ok(preview.includes("请看这里"));
  assert.ok(preview.includes("短引用原样显示。"));
  assert.ok(renderToStaticMarkup(createElement(MessageQuotes, { quotes })).includes(text));
  const sent = renderToStaticMarkup(createElement(MessageQuoteDisclosure, { quotes }));
  assert.match(sent, /^<details class="message-quote-disclosure"><summary>.*2 条评论<\/summary>/);
  assert.ok(sent.includes(`<blockquote class="message-quote-text">${text}</blockquote>`));
  assert.ok(sent.includes("请看这里"));
  assert.equal(renderToStaticMarkup(createElement(MessageQuoteDisclosure, { quotes: [] })), "");
});

test("consultation replay keeps complete turns and remembers the trimmed prefix", () => {
  const turn = (id, size, replayFrom = 0) => ({ id, replayFrom, status: "done", replay: { modelId: "deepseek",
    messages: [{ role: "user", content: String(id) }, { role: "assistant", content: "x".repeat(size) }] } });
  const turns = [turn(1, 140_000), turn(2, 140_000), turn(3, 140_000)];
  const first = consultationReplayWindow(turns, 4);
  assert.equal(first.replayFrom, 2);
  assert.deepEqual(first.replay, turns.slice(1).map(({ replay }) => replay));
  const stopped = { ...turn(5, 2), status: "stopped" };
  const next = consultationReplayWindow([...turns, turn(4, 10, first.replayFrom), stopped], 6);
  assert.equal(next.replayFrom, 2);
  assert.deepEqual(next.replay.map(({ messages }) => messages[0].content), ["2", "3", "4"]);
});

test("unsent interview answers and notes are saved per account and can be cleared after submission", () => {
  const values = new Map();
  const storage = { getItem: values.get.bind(values), setItem: values.set.bind(values), removeItem: values.delete.bind(values) };
  const draft = { revision: 7, text: "补充一个细节", answers: [{ question: "方向", answer: "写作" }] };
  writeInterviewInput("first", draft, storage);
  assert.deepEqual(readInterviewInput("first", storage), draft);
  assert.equal(readInterviewInput("second", storage), undefined);
  writeInterviewInput("first", undefined, storage);
  assert.equal(readInterviewInput("first", storage), undefined);
});
const { configuredProfile } = require("../lib/server/llm-profiles.ts");
restore();

test("a choice can be answered in the user's own words without selecting a preset", () => {
  const question = "你最想问什么？";
  const items = [{ label: "想问什么", question, type: "single_choice", options: ["决定", "做法"] }];
  const answer = { choices: [], custom: "  那段时间怎么和同伴商量？  " };
  const answers = [{ question, answer }];
  const response = readQuestionResponse(undefined, answers, 800, "消息");
  assert.deepEqual(response.answers, [{ question, answer: normalizeQuestionAnswer(answer) }]);
  assert.equal(formatQuestionResponse(response), `${question}\n那段时间怎么和同伴商量？`);
  assert.equal(hasQuestionAnswer({ choices: [], custom: "   " }), false);
  assert.deepEqual(normalizeQuestionAnswer({ choices: ["做法"], custom: "  " }), ["做法"]);
  assert.throws(() => readQuestionResponse(undefined, [{ question, answer: { choices: [], custom: " " } }], 800, "消息"),
    { code: "invalid_input" });

  const markup = renderToStaticMarkup(createElement(AgentComposer, {
    draft: "", onDraftChange() {}, onSubmitAnswers() {}, models: [], onChangeSelection() {},
    questions: { id: "self-answer", items, answers, onChange() {} },
  }));
  assert.match(markup, /aria-expanded="true"[^>]*>[\s\S]*自己填写/);
  assert.match(markup, /textarea[^>]*>  那段时间怎么和同伴商量？  <\/textarea>/);
  assert.doesNotMatch(markup, /<input[^>]*checked/);
  assert.match(markup, /<button class="primary send-button" type="submit" aria-label="发送 1 项回答"/);
});

test("submitted Agent answers render as a question card both while sending and after restoring interview history", () => {
  const questions = [
    { label: "方向", question: "想请教哪个方向？", type: "single_choice", options: ["写作", "阅读"] },
    { label: "细节", question: "想问哪些细节？", type: "multiple_choice", options: ["见面频率", "协调时间"] },
    { label: "经历", question: "你遇到过什么？", type: "text" },
  ];
  const response = { text: "希望口语一点。", answers: [
    { question: questions[0].question, answer: "写作" },
    { question: questions[1].question, answer: { choices: ["见面频率", "协调时间"], custom: "还想知道怎么分担车费。" } },
    { question: questions[2].question, answer: "我也在外地工作。" },
  ] };
  const answer = formatQuestionResponse(response);
  const reply = { text: "可以这样问。", options: [] };
  const restored = restoreInterviewTurn({ id: "saved", action: "answer", answer, response, reply }, 2);
  const legacy = restoreInterviewTurn({ id: "legacy", action: "answer", answer: "一条旧消息", reply }, 1);
  const composerProps = { draft: "", onDraftChange() {}, models: [], onChangeSelection() {} };
  for (const turn of [restored, { ...restored, status: "running", entries: [] }]) {
    const markup = renderToStaticMarkup(createElement(AgentWorkspace, {
      turns: [legacy, turn], composerProps, questionsFor: (index) => index === 1 ? questions : undefined,
    }));
    const dialogue = markup.slice(0, markup.indexOf('class="agent-status-panel"'));
    assert.match(dialogue, /<p class="user-message">一条旧消息<\/p>/);
    assert.equal((dialogue.match(/class="user-message"/g) ?? []).length, 1);
    assert.equal((dialogue.match(/class="submitted-question-entry"/g) ?? []).length, 3);
    assert.equal((dialogue.match(/class="submitted-choices"/g) ?? []).length, 2);
    assert.match(dialogue, /submitted-text">还想知道怎么分担车费。/);
    assert.match(dialogue, /submitted-question-prompt">你遇到过什么？<\/span><p class="submitted-text">我也在外地工作。<\/p>/);
    assert.match(dialogue, /submitted-follow-up">希望口语一点。/);
  }
});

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
