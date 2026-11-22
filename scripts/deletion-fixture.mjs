import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const deleting = "测试运行期间删除";
const canvasMark = "【画布状态】";
const isCanvas = (message) => message.role === "user" && typeof message.content === "string" &&
  message.content.startsWith(canvasMark);
const lastMessage = (messages) => messages.findLast((message) => !isCanvas(message));

export function deletionResponse(input, index, toolCall) {
  if (!input.messages[0]?.content?.startsWith("你是 PathLab 的探索搭档")) return;
  const last = lastMessage(input.messages);
  let content = null;
  let calls = [];
  let holdStream = false;
  if (last.role === "user" && last.content.startsWith(deleting)) {
    calls = [toolCall("delete-write", "edit_experiences", { questions: [{ ref: "kept", question: "可以先保留哪些线索？" }] })];
  } else if (last.tool_call_id === "delete-write") {
    content = "问题卡已经写入，剩余内容还在生成。";
    holdStream = true;
  } else return;
  return { holdStream, output: { id: "deletion-" + index, model: input.model, choices: [{ index: 0,
    finish_reason: calls.length ? "tool_calls" : "stop", message: { role: "assistant", content,
      ...(calls.length && { tool_calls: calls }),
    },
  }] } };
}

export async function verifyDeletion({ origin, cookie, otherCookie, post, request, readEvents, calls, initialize }) {
  const remove = (id, owner = cookie) => request(origin, "/api/conversations", owner, "DELETE", { id });
  const detail = (id) => request(origin, "/api/conversations?id=" + id, cookie);
  const reserved = randomUUID();
  assert.equal((await remove(reserved)).status, 200);
  assert.equal((await remove(reserved)).status, 200, "Deletion is idempotent");
  const late = await post(origin, "/api/probe", { operationId: reserved, message: deleting }, cookie);
  assert.equal(late.status, 409, "Deleting before submission acknowledgment must prevent a delayed create");
  assert.equal((await detail(reserved)).status, 404);

  const initializing = randomUUID();
  await initialize(initializing);
  assert.equal((await remove(initializing)).status, 200, "Initialization and a missing checkpoint must not block deletion");
  assert.equal((await detail(initializing)).status, 404);

  const offset = calls.length;
  let target;
  let held;
  let deleted = false;
  const events = await readEvents(await post(origin, "/api/probe", { message: deleting }, cookie), async (event) => {
    if (event.type !== "run.start") return;
    target = { conversationId: event.conversationId };
    for (let attempt = 0; attempt < 200 && !held; attempt++) {
      held = calls.slice(offset).find(({ holdStream }) => holdStream);
      if (!held) await delay(20);
    }
    assert.ok(held, "The final model call must still be in flight");
    assert.equal((await (await detail(target.conversationId)).json()).conversation.status, "running");
    assert.equal((await remove(target.conversationId, otherCookie)).status, 404);
    assert.equal((await remove(target.conversationId)).status, 200);
    deleted = true;
    held.releaseStream?.();
  });
  assert.equal(deleted, true);
  assert.ok(target);
  assert.equal(events.at(-1).type, "run.stopped");
  assert.equal((await detail(target.conversationId)).status, 404, "Late model output cannot recreate a deleted conversation");
  const manifest = await (await request(origin, "/api/conversations", cookie)).json();
  assert.deepEqual(manifest.conversations, []);
  console.log("PASS  提交确认前、初始化和运行期间均可删除，重复删除安全，迟到结果无法恢复对话");
}
