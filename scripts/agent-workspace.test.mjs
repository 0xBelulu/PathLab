import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { withFetch } from "./helpers/mock-fetch.mjs";
import { transpiledRequire } from "./helpers/transpile.mjs";

const { require, restore } = transpiledRequire(import.meta.url);
const { AgentWorkspace } = require("../components/agent/agent-workspace.tsx");
const { AgentComposer } = require("../components/agent/agent-composer.tsx");
const { interviewQuestions } = require("../components/atlas/atlas-interview.tsx");
const { MessageComments } = require("../components/agent/message-comments.tsx");
const { MessageQuoteDisclosure } = require("../components/agent/message-quotes.tsx");
const { reduceAgentTurn } = require("../lib/client/agent-turn.ts");
const { readAgentTurnResult } = require("../lib/client/client-api.ts");
const { runAgentTurn } = require("../lib/server/agent/agent-runtime.ts");
const { draftBodyPreview } = require("../lib/server/agent/consultation.ts");
const { formatQuestionResponse, hasQuestionAnswer, nextUnansweredQuestion, normalizeQuestionAnswer } = require("../lib/agent-questions.ts");
const { readQuestionResponse } = require("../lib/server/agent/ask-user-question.ts");
const { consultationReplayWindow, restoreRecordedConsultation } = require("../lib/client/consultation-session.ts");
const { consultationDraftDiff, consultationParagraphChanges, consultationUpdatedParagraphs } = require("../lib/consultation-diff.ts");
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

test("a new browser restores recorded consultation branches, quotes and draft versions", () => {
  const original = "谢谢你分享这段经历。\n\n想问你后来怎么安排的？";
  const previousVersion = "谢谢你分享这段经历。\n\n你后来安排了多久？";
  const working = "谢谢你写下这段经历。\n\n想问你后来怎么安排的？";
  const revised = "谢谢你写下这段经历。\n\n你是怎么定下时间的？";
  const quotes = [{ source: "draft", start: working.indexOf("想问"), text: "想问你后来怎么安排的？", comment: "问具体一点" }];
  const recorded = (id, sessionBranchId, previousId, draft, body, extra = {}) => ({
    id, sessionBranchId, previousId, submittedAt: Date.now(), response: { text: `请教 ${id}` }, draft,
    frames: [{ atMs: 100, event: { type: "consultation.draft", body } },
      { atMs: 120, event: { type: "assistant.delta", id, text: "改好了一版。" } },
      { atMs: 140, event: { type: "run.end", elapsedMs: 140 } }],
    ...extra,
  });
  const records = [
    recorded("opening", "original", null, "", original),
    recorded("old-revision", "original", "opening", original, previousVersion),
    recorded("new-revision", "fork", "opening", working, revised, { quotes, draftBase: original }),
  ];
  const originalHead = { id: "original", headId: "old-revision" };
  const forkHead = { id: "fork", headId: "new-revision" };
  const restored = restoreRecordedConsultation(records, [forkHead, originalHead]);
  assert.equal(restored.branchId, "fork");
  assert.deepEqual(restored.turns.map(({ message }) => message), ["请教 opening", "请教 new-revision"]);
  assert.equal(restored.turns[1].status, "done");
  assert.equal(restored.turns[1].elapsedMs, 140);
  assert.deepEqual(restored.turns[1].quotes, quotes);
  const { current, versions } = restored.turns[1].draftsBefore;
  assert.equal(versions[current], working);
  assert.equal(restored.drafts.versions[restored.drafts.current], revised);
  assert.equal(restored.archives[0]?.id, "original");
  assert.equal(restored.archives[0].drafts.versions[restored.archives[0].drafts.current], previousVersion);
  const reverted = restoreRecordedConsultation(records, [{ id: "fork", headId: null }, originalHead]);
  assert.deepEqual(reverted.turns, []);
  assert.equal(reverted.chat, "想向这篇原文的作者请教");
  assert.equal(reverted.archives[0].turns.at(-1).recordingId, "old-revision");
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

test("consultation highlights only the updated text area paragraphs after an agent revision", () => {
  const base = "你好 👋🏻\r\n\r\n原来的长段落\r\n第二行\r\n\r\n保留此段\r\n\r\n最后一句";
  const draft = "你好 👋🏻\r\n\r\n改过的长段落\r\n第二行\r\n\r\n保留此段\r\n\r\n补充一句\r\n\r\n最后一句";
  const value = draft.replace(/\r\n/g, "\n");
  assert.deepEqual(consultationUpdatedParagraphs(base, draft).map(({ from, to }) => value.slice(from, to)), ["改过的长段落\n第二行", "补充一句"]);
  assert.deepEqual(consultationUpdatedParagraphs(base, base.replace(/\r\n/g, "\n")), []);
  assert.deepEqual(consultationUpdatedParagraphs(base, "你好 👋🏻\n\n保留此段\n\n最后一句"), []);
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
    questions: { id: "self-answer", items, answers, layout: "inline", onChange() {} },
  }));
  assert.match(markup, /class="agent-composer-question-cue">选一项<\/span>/);
  assert.match(markup, /<legend>你最想问什么？<\/legend>/);
  assert.match(markup, /aria-expanded="true"[^>]*>[\s\S]*自己填写/);
  assert.match(markup, /textarea[^>]*>  那段时间怎么和同伴商量？  <\/textarea>/);
  assert.doesNotMatch(markup, /<input[^>]*checked/);
  assert.match(markup, /<button class="primary send-button" type="submit" aria-label="发送 1 项回答"/);
});

test("interview directions keep the full answer while displaying the title, details and refresh separately", () => {
  const question = "下面这几件小事，哪件你最想先做出来一个？";
  const option = "编个竹编杯垫：网购竹篾，一晚能出一个成品";
  const refresh = "换一批方向";
  const group = interviewQuestions({ id: "directions", reply: { text: "先挑一件小事。", options: [], questions: [
    { label: "方向", question, type: "single_choice", options: [option, "捏几个黏土小摆件：不用烧窑，晾干就能摆", refresh] },
    { label: "条件", question: "你能留出多长时间？", type: "text" },
  ] } });
  const markup = renderToStaticMarkup(createElement(AgentComposer, {
    draft: "", onDraftChange() {}, models: [], onChangeSelection() {},
    questions: { ...group, answers: [], onChange() {} },
  }));
  const directions = markup.match(/class="agent-composer-question-options" data-detailed="true">(.*?)<\/div>/s)?.[1];
  assert.ok(directions);
  assert.ok(directions.includes(`aria-label="${option}"`));
  assert.match(directions, /<span>编个竹编杯垫<\/span><small>网购竹篾，一晚能出一个成品<\/small>/);
  assert.ok(!directions.includes(refresh));
  assert.match(markup, /class="agent-composer-question-actions"><label[^>]*data-secondary="true">.*换一批方向.*自己填写/s);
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
  assert.match(status, /复制本轮诊断/);
  assert.match(status, /3 次请求 · 2 次工具/);
  assert.ok(status.includes(role.prompt));
});
