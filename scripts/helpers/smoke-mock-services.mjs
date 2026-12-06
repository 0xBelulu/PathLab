import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { setImmediate, setTimeout as delay } from "node:timers/promises";
import { deletionResponse } from "../deletion-fixture.mjs";
import { recoveryResponse, resumeQueries } from "../recovery-fixture.mjs";
import { lastMessage, lastUser, seamText, toolCall, searchCall } from "./fixture-llm.mjs";
import { experiencesResponse, experienceSearchItems } from "../experiences-fixture.mjs";
import { interviewDirectionSearches, interviewResponse } from "../interview-fixture.mjs";
import { consultationResponse } from "../consultation-fixture.mjs";
import { groupChatResponse } from "../group-chat-fixture.mjs";

export const prompts = {
  stopModel: "测试中止模型",
  stopSearch: "测试中止搜索",
  success: "测试校园二手交易想法",
  publicFact: "听说遥桥市最近把市图书馆周末开放时间延到晚上十点了，真的假的？只要一句话。",
  followUp: "继续说说如何验证迁移意愿",
  atlasCards: "把这次探索的问题写到画布上",
  degraded: "测试自习室预约想法",
  repeatedSearch: "测试同一轮继续检索",
  liveChunks: "测试逐段回复",
  brokenStream: "测试流式工具参数中断",
  rawToolCall: "测试正文里的工具调用",
  quotaBill: "测试账号额度结算",
};
export const answers = {
  [prompts.stopModel]: "第一段已经收到。停止前的正文。",
  [prompts.stopSearch]: "搜索中止前已写入的整理卡仍保留。",
  [prompts.success]: "材料支持群消息不易查找，迁移意愿仍需验证。",
  [prompts.publicFact]: "市图书馆公告显示，周末开放时间已延长到晚上十点。",
  [prompts.followUp]: "先试用一份可搜索的商品清单，记录主动从清单发起的询价。",
  [prompts.atlasCards]: "这次的问题已经写在画布上。",
  [prompts.degraded]: "站内两次检索受限，预约需求仍需验证。",
  [prompts.repeatedSearch]: "已完成两批检索。",
  [prompts.liveChunks]: "第一段已经收到。第二段随后到达。",
  [prompts.rawToolCall]: "已改用正式工具调用写入整理卡。",
};
export const noteDrafts = [
  { title: "验证什么", content: "分别记录商品难找和交易缺少信任的情况。" },
  { title: "先找谁聊", content: "先问买家，再问卖家和群管理员。" },
  { title: "时间限制", content: "这周先聊三个人。" },
];
export const publicFactQuery = "遥桥市图书馆 周末 延长开放时间 公告";
// 这些提示词由本文件的通用响应脚本负责；experiences-fixture 的 catch-all 分支不得接管。
const smokePrompts = new Set([...Object.values(prompts), "我想先知道下一步。"]);
function isSmokePrompt(input) {
  const user = lastUser(input.messages)?.content ?? "";
  const text = seamText(user);
  return smokePrompts.has(text) || text === "测试截断" || text.startsWith("上条回复中的工具调用未被处理");
}

function modelResponse(input, index, deepseek) {
  const generic = input.model === "generic-chat";
  const last = lastMessage(input.messages);
  const user = seamText(lastUser(input.messages).content);
  let calls = [];
  let rawToolMarkup;
  if (user === prompts.stopSearch && last.role === "user") {
    calls = [
      toolCall("keep-notes", "edit_canvas", { notes: noteDrafts }),
      searchCall("stop-search", "search_zhihu", prompts.stopSearch),
    ];
  } else if (user === prompts.atlasCards && last.role === "user") {
    calls = [toolCall("atlas-notes", "edit_canvas", { title: "验证迁移意愿", notes: noteDrafts })];
  } else if (user === prompts.brokenStream && last.role === "user") {
    calls = [toolCall("unfinished-edit", "edit_canvas", { notes: noteDrafts })];
  } else if (user === prompts.success && last.role === "user") {
    calls = [searchCall("call-zhihu", "search_zhihu", "校园二手 微信群")];
  } else if (user === prompts.publicFact && last.role === "user") {
    calls = [searchCall("verify-public-fact", "search_web", publicFactQuery)];
  } else if (user === prompts.publicFact) {
    assert.equal(last.tool_call_id, "verify-public-fact");
    assert.equal(JSON.parse(last.content).scope, "web");
  } else if (user === prompts.degraded && last.role === "user") {
    calls = [searchCall("call-empty", "search_zhihu", "自习室预约空结果")];
  } else if (user === prompts.degraded && last.tool_call_id === "call-empty") {
    calls = [searchCall("call-timeout", "search_zhihu", "自习室预约超时")];
  } else if (user === prompts.repeatedSearch && (last.role === "user" || last.tool_call_id === "search-5")) {
    const first = last.role === "user" ? 1 : 6;
    const count = last.role === "user" ? 5 : 12;
    calls = Array.from({ length: count }, (_, i) => {
      const number = first + i;
      return searchCall(`search-${number}`, "search_zhihu", `连续检索 ${number}`);
    });
  } else if (last.role === "user" && last.content.includes("上条回复中的工具调用未被处理")) {
    calls = [toolCall("reissued", "edit_canvas", { notes: noteDrafts })];
  } else if (last.role === "user" && user === prompts.rawToolCall) {
    rawToolMarkup = '<| | DSML | | calls>\n<｜DSML｜ invoke name="edit_canvas">\n' +
      '<｜DSML｜ parameter name="notes" string="false">[{"title":"先保留这条线索","content":"留到下次验证。"}]</｜DSML｜ parameter>\n' +
      '</｜DSML｜ invoke>\n</｜DSML｜ calls>';
  }
  const message = calls.length
    ? { role: "assistant", content: null, tool_calls: calls }
    : { role: "assistant", content: rawToolMarkup ?? answers[user] ?? "这是本地测试端点。" };
  if (deepseek && !generic && input.reasoning_effort !== "none") {
    message.reasoning_content = `fixture reasoning ${index}`;
  }
  const truncated = user === "测试截断";
  if (truncated) message.content = null;
  return {
    id: `chatcmpl-fixture-${index}`,
    object: "chat.completion",
    created: 1794660000,
    model: input.model,
    choices: [{ index: 0, message, finish_reason: truncated ? "length" : calls.length ? "tool_calls" : "stop" }],
    usage: { prompt_tokens: 42, completion_tokens: 18, total_tokens: 60 },
  };
}

async function pauseInterviewStream(response, call, release) {
  if (!call.liveInterview) return;
  const gate = Promise.withResolvers();
  call[release] = gate.resolve;
  await Promise.race([gate.promise, once(response, "close")]);
}

async function sendModelStream(response, call) {
  const { input, output } = call;
  const prompt = seamText(lastUser(input.messages).content);
  const alt = input.model === "deepseek-alt" || input.model === "generic-chat";
  const { choices: [{ message, finish_reason }], usage, ...metadata } = output;
  const frame = (choices, extra) => `data: ${JSON.stringify({ ...metadata, ...extra,
    object: "chat.completion.chunk", choices })}\r\n\r\n`;
  const deltaFrame = (delta) => frame([{ index: 0, delta, finish_reason: null }]);
  response.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
  response.write(": keep-alive\r\n\r\n");
  response.write(deltaFrame({ role: "assistant" }));
  if (message.reasoning_content) {
    response.write(deltaFrame({ reasoning_content: message.reasoning_content.slice(0, 7) }));
    if (call.liveInterview) await pauseInterviewStream(response, call, "releaseInterviewThought");
    if (call.liveConsultation) await Promise.race([once(response, "close"), delay(450, undefined, { ref: false })]);
    if (response.destroyed) return;
    response.write(deltaFrame({ reasoning_content: message.reasoning_content.slice(7) }));
  }
  if (call.draftCheckpoint && message.content) response.write(deltaFrame({ content: message.content }));
  if (message.tool_calls) {
    const splitAt = ({ function: { arguments: args } }) => {
      if (!call.draftCheckpoint) return Math.ceil(args.length / 2);
      const secondPerson = args.indexOf('"sourceRef":"unretrieved"');
      const detail = secondPerson < 0 ? -1 : args.indexOf('"text":"', secondPerson);
      assert.ok(detail >= 0, "the draft checkpoint must be inside the second person's details");
      return detail + '"text":"'.length + 2;
    };
    const splits = message.tool_calls.map(splitAt);
    const initialSplits = call.draftCheckpoint ? message.tool_calls.map(({ function: { arguments: args } }) => {
      const detail = args.indexOf('"text":"');
      assert.ok(detail >= 0, "the first checkpoint must be inside the first person's details");
      return detail + '"text":"'.length + 2;
    }) : splits;
    const draftGate = call.draftCheckpoint ? Promise.withResolvers() : undefined;
    if (draftGate) call.releaseDraft = draftGate.resolve;
    const argumentsTail = message.tool_calls.map(({ function: fn }, index) => {
      return { index, function: { arguments: fn.arguments.slice(splits[index]) } };
    });
    response.write(deltaFrame({ tool_calls: message.tool_calls.map((tool, index) => ({
      ...tool, index, function: { name: tool.function.name, arguments: tool.function.arguments.slice(0, initialSplits[index]) },
    })) }));
    if (call.liveInterview) await pauseInterviewStream(response, call, "releaseInterviewTool");
    if (call.liveConsultation && message.tool_calls.some(({ function: fn }) => fn.name === "write_draft")) {
      await Promise.race([once(response, "close"), delay(900, undefined, { ref: false })]);
    }
    if (response.destroyed) return;
    if (draftGate) {
      await Promise.race([once(response, "close"), delay(400, undefined, { ref: false })]);
      if (response.destroyed) return;
      response.write(deltaFrame({ tool_calls: message.tool_calls.map(({ function: fn }, index) => ({
        index, function: { arguments: fn.arguments.slice(initialSplits[index], splits[index]) },
      })) }));
      await Promise.race([draftGate.promise, once(response, "close"), delay(5000, undefined, { ref: false })]);
      if (response.destroyed) return;
    }
    if (prompt === prompts.brokenStream) return response.end();
    response.write(deltaFrame({ tool_calls: argumentsTail.reverse() }));
  }
  if (message.content && !call.draftCheckpoint) {
    const chars = Array.from(message.content);
    const first = chars.splice(0, 1).join("");
    const bytes = Buffer.from(deltaFrame({ content: first }));
    const split = bytes.indexOf(Buffer.from(first)) + 1;
    response.write(bytes.subarray(0, split));
    await setImmediate();
    if (prompt === prompts.liveChunks || call.holdStream) {
      const ready = new Promise((resolve) => { call.releaseStream = resolve; });
      response.write(bytes.subarray(split));
      await Promise.race([ready, once(response, "close")]);
      if (response.destroyed) return;
    } else {
      response.write(bytes.subarray(split));
    }
    if (prompt === prompts.stopModel) return;
    if (call.breakStream) return response.end();
    response.write(deltaFrame({ content: chars.join("") }));
  }
  response.write(frame([{ index: 0, delta: {}, finish_reason }], alt ? undefined : { usage }));
  if (alt) response.write(frame([], { usage }));
  response.end("data: [DONE]\r\n\r\n");
}

export function createModelMock({ calls, searches, resumeSearches, deepseek }) {
  let needsSearchRetry = true;
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname.startsWith("/zhihu/")) {
        searches.push(url.pathname);
        assert.equal(request.headers.authorization, "Bearer pathlab-test-zhihu");
        const query = url.searchParams.get("Query");
        if (interviewDirectionSearches.has(query)) {
          assert.equal(url.pathname, "/zhihu/global_search");
          assert.equal(url.searchParams.get("Count"), "6");
          const item = interviewDirectionSearches.get(query);
          response.writeHead(200, { "Content-Type": "application/json" });
          response.end(JSON.stringify(item ? { Code: 0, Data: { Items: [item], HasMore: false } } : { Code: 10001 }));
          return;
        }
        if (query === publicFactQuery) {
          assert.equal(url.pathname, "/zhihu/global_search");
          assert.equal(url.searchParams.get("Count"), "8");
          response.writeHead(200, { "Content-Type": "application/json" });
          response.end(JSON.stringify({ Code: 0, Data: { Items: [{
            ContentID: "fixture-web-1", Title: "市图书馆周末开放时间调整公告",
            ContentText: "即日起周末开放时间延长至 22:00。", Url: "https://example.com/library-notice", AuthorName: "市图书馆",
          }], HasMore: false } }));
          return;
        }
        if (query === "校园二手 微信群" && needsSearchRetry) {
          needsSearchRetry = false;
          response.writeHead(200, { "Content-Type": "application/json", "Retry-After": "0" });
          response.end(JSON.stringify({ Code: 30001 }));
          return;
        }
        if (query === resumeQueries.saved || query === resumeQueries.pending) {
          const repeated = resumeSearches.includes(query);
          resumeSearches.push(query);
          if (query === resumeQueries.pending && !repeated) return;
          response.writeHead(200, { "Content-Type": "application/json" });
          response.end(JSON.stringify({ Code: 0, Data: { Items: [{ Title: query, ContentText: "来源全文。",
            Url: `https://example.com/${query === resumeQueries.saved ? "saved" : "pending"}` }], HasMore: false } }));
          return;
        }
        if (query === "测试中止搜索" || query === "自习室预约超时") return;
        const items = query === "卡片样例 异地工作" ? experienceSearchItems : query === "测试坏搜索结果" ? [{}, {
          Title: "容错来源一", ContentText: "容错来源里两个人轮流见面。", Url: "https://example.com/resilience-one",
        }, null, {
          Title: "容错来源二", ContentText: "容错来源里的另一段经历。", Url: "https://example.com/resilience-two",
        }] : query === "校园二手 微信群" ? [{
          ContentID: "fixture-zhihu-1", Title: "群消息怎样才能更容易找到？",
          ContentText: "群消息难找，不能据此判断是否会迁移。", Url: "https://example.com/fixture-zhihu-1",
        }] : [];
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ Code: 0, Data: { Items: items, HasMore: false } }));
        return;
      }
      let body = "";
      for await (const chunk of request.setEncoding("utf8")) body += chunk;
      const input = JSON.parse(body);
      const generic = input.model === "generic-chat";
      const alt = input.model === "deepseek-alt" || generic;
      assert.equal(request.url, alt ? "/v2/chat/completions" : "/v1/chat/completions");
      assert.equal(request.headers.authorization, alt ? "Bearer pathlab-test-backup" : "Bearer pathlab-test-llm");
      const prompt = seamText(lastUser(input.messages).content);
      // deletion/recovery 只认各自的前缀，其余返回 undefined；experiences-fixture 的
      // catch-all 分支必须放在最后，避免接管其他 fixture 的提示词。
      const interview = interviewResponse(input, calls.length);
      const consultation = consultationResponse(input, calls.length);
      const groupChat = groupChatResponse(input, calls.length);
      const simulated = groupChat ?? consultation ?? interview ?? (isSmokePrompt(input) ? undefined : deletionResponse(input, calls.length, toolCall)
        ?? recoveryResponse(input, calls.length, toolCall, calls.some((call) => call.body === body))
        ?? experiencesResponse(input, calls.length, toolCall));
      if (!interview && !consultation && !groupChat) {
        assert.equal(input.stream, simulated || input.tools ? deepseek && !generic : prompt === prompts.liveChunks);
      }
      if ((prompt === prompts.stopModel || simulated?.holdStream) && !input.stream) {
        // Keep the response open until the app aborts the upstream request.
        return;
      }
      const output = simulated?.output ?? modelResponse(input, calls.length, deepseek);
      const quotaGate = prompt === prompts.quotaBill ? Promise.withResolvers() : undefined;
      const interviewGate = interview?.holdInterview ? Promise.withResolvers() : undefined;
      const groupChatGate = groupChat?.held ? Promise.withResolvers() : undefined;
      if (quotaGate) {
        // Saturday off-peak price. This response costs ¥0.02.
        output.created = Date.parse("2026-11-14T12:00:00+08:00") / 1_000;
        output.usage = { prompt_tokens: 0, completion_tokens: 5_000 };
      }
      const call = { body, input, output, holdStream: simulated?.holdStream, breakStream: simulated?.breakStream,
        draftCheckpoint: simulated?.draftCheckpoint, liveInterview: interview?.liveInterview, liveConsultation: Boolean(consultation),
        releaseQuota: quotaGate?.resolve, releaseInterview: interviewGate?.resolve, releaseGroupChat: groupChatGate?.resolve };
      calls.push(call);
      const gate = quotaGate ?? interviewGate ?? groupChatGate;
      if (gate) {
        await Promise.race([gate.promise, once(response, "close")]);
        if (response.destroyed) return;
      }
      if (input.stream) {
        await sendModelStream(response, call);
        return;
      }
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(output));
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      response.writeHead(500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: { message: error.message } }));
    }
  });
}
