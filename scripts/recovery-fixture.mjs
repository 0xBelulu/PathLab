import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const interrupted = "测试中断上下文，先确认我能接受多久异地。";
const disconnected = "测试网页断线后继续生成。";
const crashed = "测试执行进程退出后恢复。";
const partial = "我会按你确认的两个月继续分析，先看";
const answer = "最多两个月，超过就重新商量。";
const finished = "已经接上保存的进度。";
const opening = {
  title: "先谈两个月的安排", scene: "你打开日历，准备讨论未来两个月。", profile: answer,
  choices: ["谈见面安排", "争取晚点入职", "先留在本地"].map((label, index) => ({
    label, preview: "下一步要确认安排 " + index, query: "测试异地恢复 " + index,
  })),
};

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
  const last = input.messages.at(-1);
  let content = null;
  let calls = [];
  let finishReason = "stop";
  let holdStream = false;
  if (last.role === "user" && last.content.startsWith(interrupted)) {
    calls = [toolCall("recover-question", "ask_user_questions", { questions: [
      { id: "duration", type: "text", question: "最多接受多久异地？" },
    ] })];
  } else if (last.tool_call_id === "recover-question") {
    assert.equal(JSON.parse(last.content).answers.duration, answer);
    calls = [toolCall("recover-opening", "start_simulation", opening)];
  } else if (last.tool_call_id === "recover-opening") {
    calls = [toolCall("recover-error", "update_context", { scope: "global", audience: "typo", text: "条件" })];
  } else if (last.tool_call_id === "recover-error") {
    assert.equal(JSON.parse(last.content).error.code, "invalid_context");
    content = partial;
    finishReason = "length";
  } else if (last.role === "user" && [disconnected, crashed].some((text) => last.content.startsWith(text))) {
    calls = [toolCall("recover-before-stream", "start_simulation", opening)];
  } else if (last.tool_call_id === "recover-before-stream") {
    content = "断线期间也会保存完整的回复。";
    holdStream = true;
  } else if (last.role === "user" && last.content.startsWith("继续中断的预演")) {
    checkProtocol(input.messages);
    const history = input.messages.slice(1, -1);
    const serialized = JSON.stringify(history);
    for (const text of [interrupted, answer, partial, "llm_length", "invalid_context", "start_simulation", "上轮运行未完成"]) {
      assert.ok(serialized.includes(text), "Missing saved progress " + text);
    }
    assert.ok(last.content.includes("预演已开始"));
    content = finished;
  } else if (last.role === "user" && last.content.startsWith("继续断线的预演")) {
    checkProtocol(input.messages);
    assert.ok(input.messages.some(({ role, content }) => role === "assistant" && content === "断线期间也会保存完整的回复。"));
    content = finished;
  } else if (last.role === "user" && last.content.startsWith("继续进程退出的预演")) {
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

export async function verifyRecovery({ origin, cookie, calls, post, request, readProbeStream, multi, restart, shortenLease, expire }) {
  const detail = async (id) => (await (await request(origin, "/api/conversations?id=" + id, cookie)).json()).conversation;
  const waiting = await readProbeStream(origin, cookie, { mode: "simulation", message: interrupted });
  const id = waiting[0].conversationId;
  const failed = await readProbeStream(origin, cookie, { conversationId: id, questionId: waiting.at(-1).id, answers: { duration: answer } });
  assert.equal(failed.at(-1).type, "run.error");
  assert.equal(failed.at(-1).error.code, "llm_length");
  const saved = await detail(id);
  assert.equal(saved.status, "ready", "Accepted answers must not require resubmission");
  assert.equal(saved.simulation.nodes.length, 1);
  assert.ok(saved.turns[0].events.some(({ type, output }) => type === "tool.finish" && output?.answers?.duration === answer));
  assert.equal(saved.turns[0].events.filter(({ type }) => type === "assistant.delta").map(({ text }) => text).join(""), partial);
  const continuation = await readProbeStream(origin, cookie, { conversationId: id, message: "继续中断的预演", ...(multi && { modelId: "spark" }) });
  assert.equal(continuation.at(-1).type, "run.end");
  assert.equal((await detail(id)).simulation.nodes.length, 1, "A committed opening must not be recreated");
  console.log("PASS  截断后保留用户原话、已提交答案、工具错误和半截回复，换模型续聊且复用已写入画布");

  for (const [message, followup] of [[disconnected, "继续断线的预演"], [crashed, "继续进程退出的预演"]]) {
    const before = calls.length;
    const fragment = await firstText(await post(origin, "/api/probe", { mode: "simulation", message }, cookie));
    const held = calls.slice(before).find(({ holdStream }) => holdStream);
    assert.equal(typeof held.releaseStream, "function");
    let current = await detail(fragment.conversationId);
    assert.equal(current.activeRunId, fragment.runId);
    assert.ok(current.turns[0].events.some(({ type, text }) => type === "assistant.delta" && text.includes(fragment.text)),
      "Every visible fragment must already be durable");
    if (message === disconnected) {
      await shortenLease(fragment.conversationId);
      await delay(5100);
      assert.equal((await detail(fragment.conversationId)).activeRunId, fragment.runId,
        "The running worker must renew an expiring lease even without visible output or a connected browser");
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
