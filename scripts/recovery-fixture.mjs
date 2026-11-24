import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { isCanvas, lastMessage } from "./helpers/fixture-llm.mjs";

const interrupted = "测试中断上下文，先想清楚能接受的安排。";
const disconnected = "测试网页断线后继续生成。";
const crashed = "测试执行进程退出后恢复。";
const partial = "我先看你们各自能接受的时间安排，再";
const finished = "已经接上保存的进度。";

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

export function recoveryResponse(input, index, toolCall) {
  if (!input.messages[0]?.content?.startsWith("你是 PathLab 的探索搭档")) return;
  const last = lastMessage(input.messages);
  let content = null;
  let calls = [];
  let finishReason = "stop";
  let holdStream = false;
  if (last.role === "user" && last.content.startsWith(interrupted)) {
    calls = [toolCall("recover-write", "edit_experiences", { questions: [{ question: "你们各自能接受多久？" }] })];
  } else if (last.tool_call_id === "recover-write") {
    content = partial;
    finishReason = "length";
  } else if (last.role === "user" && [disconnected, crashed].some((text) => last.content.startsWith(text))) {
    calls = [toolCall("recover-before-stream", "edit_experiences", { questions: [{ question: "先确认时间安排。" }] })];
  } else if (last.tool_call_id === "recover-before-stream") {
    content = "断线期间也会保存完整的回复。";
    holdStream = true;
  } else if (last.role === "user" && last.content.startsWith("继续中断的探索")) {
    checkProtocol(input.messages);
    const serialized = JSON.stringify(input.messages.slice(1, -1));
    for (const text of [interrupted, partial, "llm_length", "edit_experiences", "上轮运行未完成"]) {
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
    assert.ok(input.messages.some(({ role, content }) => role === "assistant" && content.includes("未完成")));
    assert.ok(JSON.stringify(input.messages).includes("run_interrupted"));
    content = finished;
  } else return;
  const message = { role: "assistant", content, ...(calls.length && { tool_calls: calls }),
    ...(input.reasoning_effort && { reasoning_content: "recovery fixture reasoning" }),
  };
  return { holdStream, output: { id: "recovery-" + index, model: input.model,
    choices: [{ index: 0, message, finish_reason: calls.length ? "tool_calls" : finishReason }],
  } };
}

async function firstText(response) {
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
      if (event.type === "assistant.delta") {
        await reader.cancel();
        return { ...started, text: event.text };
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
  assert.equal(saved.experiences.questions.length, 1, "Cards written before the truncation stay saved");
  assert.equal(saved.turns[0].events.filter(({ type }) => type === "assistant.delta").map(({ text }) => text).join(""), partial);
  const continuation = await readProbeStream(origin, cookie, { conversationId: id, message: "继续中断的探索", ...(multi && { modelId: "spark" }) });
  assert.equal(continuation.at(-1).type, "run.end");
  assert.equal((await detail(id)).experiences.questions.length, 1, "A committed question must not be recreated");
  console.log("PASS  截断后保留用户原话、已写入卡片、工具错误和半截回复，换模型续聊且复用已写入画布");

  for (const [message, followup] of [[disconnected, "继续断线的探索"], [crashed, "继续进程退出的探索"]]) {
    const before = calls.length;
    const fragment = await firstText(await post(origin, "/api/probe", { message }, cookie));
    const held = calls.slice(before).find(({ holdStream }) => holdStream);
    assert.equal(typeof held.releaseStream, "function");
    let current = await detail(fragment.conversationId);
    assert.equal(current.activeRunId, fragment.runId);
    assert.ok(current.turns[0].events.some(({ type, text }) => type === "assistant.delta" && text.includes(fragment.text)),
      "Every visible fragment must already be durable");
    if (message === disconnected) {
      await shortenLease(fragment.conversationId);
      // 心跳每秒续期一次；直接观察租约被延长，而不是等它过期再判断。
      let renewed = false;
      for (let retry = 0; retry < 50 && !renewed; retry++) {
        await delay(100);
        renewed = (await leaseRemaining(fragment.conversationId)) > Date.now() + 30_000;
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
