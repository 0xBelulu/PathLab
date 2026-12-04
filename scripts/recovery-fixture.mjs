import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { lastMessage } from "./helpers/fixture-llm.mjs";

const interrupted = "测试中断上下文，先想清楚能接受的安排。";
const disconnected = "测试网页断线后继续生成。";
const crashed = "测试执行进程退出后恢复。";
const retryRequest = "测试直接恢复断开的模型请求。";
const retryActive = "测试立刻重试还在执行的模型请求。";
const retryToolBatch = "测试直接恢复尚未执行完的工具批次。";
const partial = "我先看你们各自能接受的时间安排，再";
const finished = "已经接上保存的进度。";
const unfinishedThinking = "这段未完成的思考仅供测试。";
export const resumeQueries = { saved: "恢复已保存搜索", pending: "恢复未完成搜索" };

function checkProtocol(messages) {
  const pending = new Set();
  for (const message of messages) {
    if (message.role === "tool") {
      assert.ok(pending.delete(message.tool_call_id), "Tool results must match an assistant call");
    } else {
      assert.equal(pending.size, 0, "Every assistant tool call needs a result before the next message");
      for (const call of message.tool_calls ?? []) pending.add(call.id);
    }
  }
  assert.equal(pending.size, 0);
}

export function recoveryResponse(input, index, toolCall, repeated) {
  if (!input.messages[0]?.content?.startsWith("你是 PathLab 的探索搭档")) return;
  const last = lastMessage(input.messages);
  let content = null;
  let calls = [];
  let finishReason = "stop";
  let holdStream = false;
  let breakStream = false;
  if (last.role === "user" && last.content.startsWith(interrupted)) {
    calls = [toolCall("recover-write", "edit_canvas", { notes: [{ title: "双方的时间安排", content: "先记下每个人能接受多久。" }] })];
  } else if (last.tool_call_id === "recover-write") {
    content = partial;
    finishReason = "length";
  } else if (last.role === "user" && [disconnected, crashed].some((text) => last.content.startsWith(text))) {
    calls = [toolCall("recover-before-stream", "edit_canvas", { notes: [{ title: "确认时间安排", content: "先把双方的空档列出来。" }] })];
  } else if (last.tool_call_id === "recover-before-stream") {
    content = "断线期间也会保存完整的回复。";
    holdStream = true;
  } else if (last.role === "user" && last.content.startsWith(retryRequest)) {
    calls = [toolCall("resume-before-model", "edit_canvas", { notes: [{ title: "验证恢复", content: "确认恢复前只写入一次。" }] })];
  } else if (last.tool_call_id === "resume-before-model") {
    checkProtocol(input.messages);
    breakStream = !repeated;
    content = breakStream ? partial : finished;
  } else if (last.role === "user" && last.content.startsWith(retryActive)) {
    calls = [toolCall("retry-active-write", "edit_canvas", { notes: [{ title: "验证接管", content: "已经写入的整理卡只保留一份。" }] })];
  } else if (last.tool_call_id === "retry-active-write") {
    checkProtocol(input.messages);
    holdStream = !repeated;
    content = holdStream ? partial : finished;
  } else if (last.role === "user" && last.content.startsWith(retryToolBatch)) {
    calls = [toolCall("resume-write", "edit_canvas", { notes: [{ title: "验证重启", content: "重启后仍只有这一张整理卡。" }] }),
      toolCall("resume-pending", "search_zhihu", { query: resumeQueries.pending }),
      toolCall("resume-saved", "search_zhihu", { query: resumeQueries.saved })];
  } else if (last.tool_call_id === "resume-saved") {
    checkProtocol(input.messages);
    content = finished;
  } else if (last.role === "user" && last.content.startsWith("继续中断的探索")) {
    checkProtocol(input.messages);
    const serialized = JSON.stringify(input.messages.slice(1, -1));
    for (const text of [interrupted, partial, "llm_length", "edit_canvas", "上轮运行未完成"]) {
      assert.ok(serialized.includes(text), "Missing saved progress " + text);
    }
    content = finished;
  } else if (last.role === "user" && last.content.startsWith("继续断线的探索")) {
    checkProtocol(input.messages);
    assert.ok(input.messages.some(({ role, content }) => role === "assistant" && content === "断线期间也会保存完整的回复。"));
    content = finished;
  } else if (last.role === "user" && last.content.startsWith("继续进程退出的探索")) {
    checkProtocol(input.messages);
    assert.ok(input.messages.some(({ content }) => content?.includes(crashed)));
    assert.ok(input.messages.some(({ content }) => content?.includes("edit_canvas")));
    assert.ok(JSON.stringify(input.messages).includes("run_interrupted"));
    content = finished;
  } else return;
  const message = { role: "assistant", content, ...(calls.length && { tool_calls: calls }),
    ...(breakStream ? { reasoning_content: unfinishedThinking }
      : input.reasoning_effort && { reasoning_content: "recovery fixture reasoning" }),
  };
  return { holdStream, breakStream, output: { id: "recovery-" + index, model: input.model,
    choices: [{ index: 0, message, finish_reason: calls.length ? "tool_calls" : finishReason }],
  } };
}

async function disconnectAt(response, matches, resume) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let started;
  for (;;) {
    const { value, done } = await reader.read();
    assert.equal(done, false, "The held stream must deliver a visible fragment");
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line);
      if (event.type === "run.start") started = event;
      if (matches(event)) {
        await reader.cancel();
        return { ...started, event };
      }
      if (event.type === "run.handoff") {
        await reader.cancel();
        return disconnectAt(await resume(started), matches, resume);
      }
    }
  }
}

export async function verifyRecovery({ origin, cookie, calls, post, request, readProbeStream, multi, restart, shortenLease, expire, leaseRemaining }) {
  const detail = async (id) => (await (await request(origin, "/api/conversations?id=" + id, cookie)).json()).conversation;
  const failed = await readProbeStream(origin, cookie, { message: interrupted });
  assert.equal(failed.at(-1).type, "run.error");
  assert.equal(failed.at(-1).error.code, "llm_length");
  const id = failed[0].conversationId;
  const saved = await detail(id);
  assert.equal(saved.status, "ready", "An interrupted run must not keep the conversation locked");
  assert.equal(saved.experiences.notes.length, 1, "Cards written before the truncation stay saved");
  assert.equal(saved.turns[0].events.filter(({ type }) => type === "assistant.delta").map(({ text }) => text).join(""), partial);
  const continuation = await readProbeStream(origin, cookie, { conversationId: id, message: "继续中断的探索", ...(multi && { modelId: "backup" }) });
  assert.equal(continuation.at(-1).type, "run.end");
  assert.equal((await detail(id)).experiences.notes.length, 1, "A committed note must not be recreated");
  console.log("PASS  截断后保留用户原话、已写入卡片、工具错误和半截回复，换模型续聊且复用已写入画布");

  for (const [message, followup] of [[disconnected, "继续断线的探索"], [crashed, "继续进程退出的探索"]]) {
    const before = calls.length;
    const fragment = await disconnectAt(await post(origin, "/api/probe", { message }, cookie),
      (event) => event.type === "assistant.delta",
      ({ conversationId, runId }) => post(origin, "/api/probe", { conversationId, resume: { runId } }, cookie));
    const held = calls.slice(before).find(({ holdStream }) => holdStream);
    assert.equal(typeof held.releaseStream, "function");
    let current = await detail(fragment.conversationId);
    assert.equal(current.activeRunId, fragment.runId);
    assert.ok(current.turns[0].events.some(({ type }) => type === "model.start"),
      "In-flight model request metadata must be durable before completion");
    if (message === disconnected) {
      assert.equal(current.resumableRunId, undefined);
      assert.equal((await post(origin, "/api/probe", { conversationId: fragment.conversationId, resume: { runId: fragment.runId } }, cookie)).status, 409);
      await shortenLease(fragment.conversationId);
      // 直接观察租约被延长，给一次 8 秒的心跳及 D1 查询留出时间。
      let renewed = false;
      for (let retry = 0; retry < 200 && !renewed; retry++) {
        await delay(100);
        renewed = (await leaseRemaining(fragment.conversationId)) > Date.now() + 20_000;
      }
      assert.ok(renewed,
        "The running worker must renew an expiring lease even without visible output or a connected browser");
      assert.equal((await detail(fragment.conversationId)).activeRunId, fragment.runId);
      held.releaseStream();
      for (let retry = 0; retry < 80 && current.status === "running"; retry++) {
        await delay(100);
        current = await detail(fragment.conversationId);
      }
      assert.equal(current.status, "ready");
      assert.equal(current.turns[0].events.at(-1).type, "run.end");
      assert.equal(calls.length, before + 2, "Reconnecting must not generate a duplicate response");
    } else {
      await restart();
      held.releaseStream();
      await expire(fragment.conversationId);
      current = await detail(fragment.conversationId);
      assert.equal(current.turns[0].events.at(-1).error.code, "run_interrupted");
    }
    const resumed = await readProbeStream(origin, cookie, { conversationId: fragment.conversationId, message: followup });
    assert.equal(resumed.at(-1).type, "run.end");
  }
  console.log("PASS  断线运行续期、继续完成、可见片段先持久化、执行进程退出后的上下文恢复");
}

export async function verifyResume({ origin, cookie, otherCookie, calls, resumeSearches, post, request, readEvents, readProbeStream,
  streaming, multi, restart, expire, submittedCount }) {
  const detail = async (id) => (await (await request(origin, "/api/conversations?id=" + id, cookie)).json()).conversation;
  const payload = ({ conversationId, runId }) => ({ conversationId, resume: { runId } });
  if (streaming) {
    const before = calls.length;
    const interrupted = await readProbeStream(origin, cookie, { message: retryRequest, reasoningLevel: "low", streamDetails: true });
    const start = interrupted.findLast(({ type }) => type === "run.start");
    const id = start.conversationId;
    const previous = interrupted.findLast(({ type }) => type === "model.start");
    assert.equal(interrupted.at(-1).error.code, "upstream_response");
    assert.equal(interrupted.filter(({ type, id, update }) =>
      type === "model.stream" && id === previous.id && update.kind === "reasoning").map(({ update }) => update.text).join(""), unfinishedThinking);
    assert.ok(interrupted.some(({ type, text }) => type === "assistant.delta" && partial.startsWith(text)));
    assert.equal((await detail(id)).resumableRunId, start.runId);
    assert.equal((await post(origin, "/api/probe", payload(start), otherCookie)).status, 404);
    assert.equal((await post(origin, "/api/probe", { ...payload(start), message: "继续" }, cookie)).status, 400);
    const responses = await Promise.all([1, 2].map(() => post(origin, "/api/probe", payload(start), cookie)));
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
    const resumed = await readEvents(responses.find(({ ok }) => ok));
    assert.deepEqual(resumed[0].resume, { runId: start.runId, discardedModelId: previous.id });
    assert.notEqual(resumed[0].runId, start.runId);
    assert.equal(resumed.at(-1).type, "run.end");
    assert.equal(calls.length, before + 3, "Both tabs must share the same retry, with the first model call reused");
    assert.equal(calls[before + 1].body, calls[before + 2].body, "The upstream must receive the byte-identical request body");
    assert.ok(calls[before + 2].body.includes("recovery fixture reasoning"));
    assert.ok(!calls[before + 2].body.includes(unfinishedThinking));
    assert.equal(resumed.filter(({ type }) => type === "assistant.delta").map(({ text }) => text).join(""), finished);
    const saved = await detail(id);
    assert.deepEqual(saved.turns.map(({ message }) => message), [retryRequest]);
    assert.equal(saved.experiences.notes.length, 1);
    assert.equal(saved.resumableRunId, undefined);
    assert.equal(await submittedCount(id), 1);
    const replay = await (await request(origin, `/api/conversations?id=${id}&replay=1`, cookie)).json();
    assert.deepEqual(replay.runs.map(({ turnIndex }) => turnIndex), [0, 0, 0, 0]);
    assert.deepEqual(replay.runs.at(-1).frames[0].body.resume, { runId: start.runId });
    assert.equal((await post(origin, "/api/probe", payload(start), cookie)).status, 409);
    console.log("PASS  同轮恢复原样重发断开的模型请求、完整推理保留、双标签去重、回放与提问计数");

    const activeOffset = calls.length;
    const active = await disconnectAt(await post(origin, "/api/probe", { message: retryActive }, cookie),
      (event) => event.type === "assistant.delta", (start) => post(origin, "/api/probe", payload(start), cookie));
    const activeId = active.conversationId;
    assert.equal((await detail(activeId)).activeRunId, active.runId);
    const takeover = { conversationId: activeId, resume: { runId: active.runId, retry: true } };
    try {
      const responses = await Promise.all([1, 2].map(() => post(origin, "/api/probe", takeover, cookie)));
      assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
      const resumed = await readEvents(responses.find(({ ok }) => ok));
      assert.equal(resumed[0].resume.runId, active.runId);
      assert.notEqual(resumed[0].runId, active.runId);
      assert.equal(resumed.at(-1).type, "run.end");
      assert.equal(calls[activeOffset + 1].body, calls[activeOffset + 2].body);
      const saved = await detail(activeId);
      assert.deepEqual(saved.turns.map(({ message }) => message), [retryActive]);
      assert.equal(saved.turns[0].events.at(-1).type, "run.end");
      assert.equal(saved.experiences.notes.length, 1);
      assert.equal(await submittedCount(activeId), 1);
    } finally {
      calls[activeOffset + 1].releaseStream();
    }
    console.log("PASS  旧请求仍持有租约时立即接管，从已保存的模型请求继续且保留已写入的卡片");
  }

  const offset = calls.length;
  const started = await disconnectAt(await post(origin, "/api/probe", {
    message: retryToolBatch, ...(multi && { modelId: "backup", reasoningLevel: "low" }),
  }, cookie), ({ type, output }) => type === "tool.finish" && output?.items?.[0]?.title === resumeQueries.saved,
  (start) => post(origin, "/api/probe", payload(start), cookie));
  const savedRef = started.event.output.items[0].ref;
  const id = started.conversationId;
  for (let retry = 0; retry < 20 && !resumeSearches.includes(resumeQueries.pending); retry++) await delay(10);
  assert.ok(resumeSearches.includes(resumeQueries.pending));
  await expire(id);
  await restart();
  const checkpoint = await detail(id);
  assert.equal(checkpoint.resumableRunId, started.runId);
  assert.equal(checkpoint.experiences.notes.length, 1);
  assert.equal(checkpoint.turns[0].events.find(({ type, callId }) => type === "tool.start" && callId === "resume-write").name, "edit_canvas");
  assert.equal(checkpoint.turns[0].events.at(-1).error.code, "run_interrupted");
  const resumed = await readProbeStream(origin, cookie, payload(started));
  assert.deepEqual(resumed[0].resume, { runId: started.runId });
  assert.deepEqual(resumed.filter(({ type }) => type === "tool.start").map(({ callId }) => callId), ["resume-pending", "resume-saved"]);
  assert.equal(resumed.at(-1).type, "run.end");
  assert.equal(calls.length, offset + 2, "A complete assistant tool request must not be generated again");
  assert.equal(resumeSearches.filter((query) => query === resumeQueries.saved).length, 2);
  assert.equal(resumeSearches.filter((query) => query === resumeQueries.pending).length, 2);
  const messages = calls[offset + 1].input.messages;
  assert.deepEqual(messages.slice(0, calls[offset].input.messages.length), calls[offset].input.messages);
  assert.equal(messages.flatMap(({ tool_calls }) => tool_calls ?? []).find(({ id }) => id === "resume-write").function.name, "edit_canvas");
  const results = messages.filter(({ role }) => role === "tool");
  assert.deepEqual(results.map(({ tool_call_id }) => tool_call_id), ["resume-write", "resume-pending", "resume-saved"]);
  assert.equal(JSON.parse(results.at(-1).content).items[0].ref, savedRef);
  assert.equal((await detail(id)).experiences.notes.length, 1);
  assert.equal(await submittedCount(id), 1);
  console.log("PASS  同轮恢复复用完整模型响应与已提交卡片，并重跑未落盘的并行搜索");
}
