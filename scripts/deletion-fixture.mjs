import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const waiting = "测试待答状态删除";
const answering = "测试答题期间删除";
const expanding = "测试展开期间删除";
const scene = { title: "邮件待回复", scene: "你准备回复招聘方。", profile: "周五答复。", choices: [
  { label: "先谈安排", preview: "确认见面日期。", query: "测试异地删除" },
] };

export function deletionResponse(input, index, toolCall) {
  const system = input.messages[0].content;
  const last = input.messages.at(-1);
  const seed = input.messages.find(({ role, content }) => role === "user" && [waiting, answering, expanding].some((text) => content.startsWith(text)))?.content;
  let content = null;
  let calls = [];
  let holdStream = false;
  if (system.startsWith("你是 PathLab 的主对话助手") && seed) {
    if (last.role === "user" && [waiting, answering].some((text) => last.content.startsWith(text))) {
      calls = [toolCall("delete-while-answering", "ask_user_questions", { questions: [
        { id: "duration", question: "可以接受多久？", type: "text" },
      ] })];
    } else if (last.tool_call_id === "delete-while-answering") {
      content = "已收到答案，接下来继续分析。";
      holdStream = true;
    } else if (last.role === "user" && last.content.startsWith(expanding)) {
      calls = [toolCall("opening-for-deletion", "start_simulation", scene)];
    } else content = "可以选择行动了。";
  } else if (system.startsWith("你是 PathLab 的分支 Agent") && input.messages[1].content.includes(expanding)) {
    content = JSON.stringify(scene);
    holdStream = true;
  } else return;
  return { holdStream, output: { id: "deletion-" + index, model: input.model, choices: [{ index: 0,
    finish_reason: calls.length ? "tool_calls" : "stop", message: { role: "assistant", content,
      reasoning_content: "fixture deletion reasoning", ...(calls.length && { tool_calls: calls }),
    },
  }] } };
}

export async function verifyDeletion({ origin, cookie, otherCookie, post, request, readEvents, readProbeStream, calls, initialize }) {
  const remove = (id, owner = cookie) => request(origin, "/api/conversations", owner, "DELETE", { id });
  const detail = (id) => request(origin, "/api/conversations?id=" + id, cookie);
  const reserved = randomUUID();
  assert.equal((await remove(reserved)).status, 200);
  assert.equal((await remove(reserved)).status, 200, "Deletion is idempotent");
  const late = await post(origin, "/api/probe", { operationId: reserved, mode: "simulation", message: waiting }, cookie);
  assert.equal(late.status, 409, "Deleting before submission acknowledgment must prevent a delayed create");
  assert.equal((await detail(reserved)).status, 404);

  const initializing = randomUUID();
  await initialize(initializing);
  assert.equal((await remove(initializing)).status, 200, "Initialization and a missing checkpoint must not block deletion");
  assert.equal((await detail(initializing)).status, 404);

  const asked = await readProbeStream(origin, cookie, { mode: "simulation", message: waiting });
  assert.equal(asked.at(-1).type, "run.waiting");
  const waitingId = asked[0].conversationId;
  assert.equal((await remove(waitingId, otherCookie)).status, 404);
  assert.equal((await remove(waitingId)).status, 200);
  assert.equal((await detail(waitingId)).status, 404);

  const beforeAnswer = await readProbeStream(origin, cookie, { mode: "simulation", message: answering });
  const answeringId = beforeAnswer[0].conversationId;
  let deleted = false;
  const resumed = await readProbeStream(origin, cookie, { conversationId: answeringId,
    questionId: beforeAnswer.at(-1).id, answers: { duration: "两个月" },
  }, async (event) => {
    if (deleted || event.type !== "assistant.delta") return;
    deleted = true;
    const { conversation } = await (await detail(answeringId)).json();
    assert.equal(conversation.status, "running");
    assert.equal((await remove(answeringId, otherCookie)).status, 404);
    assert.equal((await remove(answeringId)).status, 200);
  });
  assert.equal(deleted, true);
  assert.equal(resumed.at(-1).type, "run.stopped");
  assert.equal((await detail(answeringId)).status, 404);

  const opened = await readProbeStream(origin, cookie, { mode: "simulation", message: expanding });
  const expandingId = opened[0].conversationId;
  const root = opened.findLast(({ type }) => type === "simulation.update").simulation.nodes[0];
  const offset = calls.length;
  const response = await post(origin, "/api/probe/expand", { conversationId: expandingId, nodeId: "root", choiceId: root.choices[0].id }, cookie);
  const events = readEvents(response);
  let held;
  for (let attempt = 0; attempt < 100 && !held; attempt++) {
    held = calls.slice(offset).find(({ releaseStream }) => releaseStream);
    if (!held) await delay(20);
  }
  assert.ok(held, "The branch model must be in flight");
  try {
    assert.equal((await remove(expandingId)).status, 200);
  } finally { held.releaseStream(); }
  assert.equal((await events).at(-1).error.code, "operation_interrupted");
  assert.equal((await detail(expandingId)).status, 404, "Late model output cannot recreate a deleted conversation");
  const manifest = await (await request(origin, "/api/conversations", cookie)).json();
  assert.deepEqual(manifest.conversations, []);
  console.log("PASS  提交确认前、初始化、待答、答题续跑和分支生成期间均可删除，重复删除安全，迟到结果无法恢复对话");
}
