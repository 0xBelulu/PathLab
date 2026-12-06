import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { toolCall } from "./helpers/fixture-llm.mjs";

const originalFacts = [
  "我离职时给自己留了三个月生活费，后来朋友介绍了第一份手册整理工作。",
  "我从每周三晚上拍一条街开始，给自己留了稳定的收入和能散步的晚上。",
  "我借来脱敏后的表格练习了六周，交给实际负责填表的同事确认。",
];
const slowMessage = "这条消息用于验证旧回复晚到。";
const verboseOpening = "@阿岚 你怎么开始的？";
const briefReply = "我先给自己留了三个月生活费。";
const legacyIdentity = "原文经历\n用户更新的完整设定\n\n原文依据\n只该留在旧档案里的长引文。\n\nAI 演绎\n从具体小事聊起。";

export function groupChatResponse(input, index) {
  const prompt = input.messages[0]?.content ?? "";
  let message;
  let held = false;
  let emptyThought = false;
  if (prompt.startsWith("你为 PathLab 整理一位群聊")) {
    const { name, original } = JSON.parse(input.messages[1].content);
    const experience = originalFacts.find((text) => original.includes(text)) ?? original.split("\n")[0];
    held = original.startsWith("串行验收");
    const voice = name === "小满" && input.reasoning_effort === "none" ? "" : "从一件具体的小事聊起。";
    message = { role: "assistant", content: null, tool_calls: [
      toolCall("group-identity-" + index, "write_identity", { experience, voice }),
    ] };
  } else if (input.tools?.some(({ function: tool }) => tool.name === "send_message")) {
    const { self, members } = JSON.parse(input.messages[1].content);
    const userInputs = input.messages.filter(({ role }) => role === "user").map(({ content }) => JSON.parse(content));
    const { wake } = userInputs.findLast((entry) => entry.wake);
    const latest = userInputs.flatMap((entry) => entry.groupMessages ?? []).at(-1);
    held = latest?.text === slowMessage || (!latest && members[0].name === "林屿");
    const name = members.find(({ id }) => id === self).name;
    const noToolFirst = wake.startsWith("你刚进群") && name === "小满";
    const tail = input.messages.at(-1);
    const correction = tail.role === "user" && JSON.parse(tail.content).error;
    emptyThought = wake.startsWith("你刚进群") && name === "林屿";
    const text = latest?.text === slowMessage ? "这条旧回复不该出现在群里。"
      : latest?.text === verboseOpening ? (tail.role === "tool" ? briefReply + "后面还有一整段不该铺在聊天里的复述。".repeat(10) : " ")
      : wake.startsWith("你刚进群") ? `大家好，我是${name}。我想起一件做过的小事。`
      : `我是 ${self} 号。我想到了一件以前做过的小事，从那里接着说吧。`;
    message = noToolFirst && !correction ? { role: "assistant", content: text } : { role: "assistant", content: null, tool_calls: [
      toolCall("group-speech-" + index, "send_message", { text, ...(latest && { replyTo: latest.seq }) }),
    ] };
  } else return;
  if (input.reasoning_effort !== "none") message.reasoning_content = emptyThought ? "" : "分身群聊测试思考 " + index;
  return { held, output: { id: "group-fixture-" + index, object: "chat.completion", model: input.model,
    created: Date.parse("2026-11-14T12:00:00+08:00") / 1_000,
    choices: [{ index: 0, message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }],
    usage: { prompt_tokens: 2400, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 2400, completion_tokens: 750 } } };
}

export function groupChatSeed(owner, held = false) {
  const id = randomUUID();
  const sql = (value) => "'" + value.replaceAll("'", "''") + "'";
  const names = ["阿岚", "林屿", "小满", "资料缺失"];
  const people = names.map((_, index) => ({ conversationId: id, personKey: JSON.stringify([`group-source-${index}`, ""]) }));
  const items = names.map((nickname, index) => ({
    id: "group-card-" + index, nickname, groupId: "group-fixture", title: ["给自己留三个月", "把摄影留在周三", "练了六周表格", "只有卡片摘要"][index],
    identity: "", summary: "一段可供选人的本地测试经历。", relevance: "", sections: [],
    source: { ref: "group-source-" + index, author: nickname, title: "本地测试原文",
      url: "https://www.zhihu.com/question/1/answer/" + (index + 1),
      excerpt: index < 3 ? (held && index === 0 ? "串行验收\n" : index === 2 ? "这里还有一则旁人的故事。\n" : "") +
        originalFacts[index] : "" },
  }));
  const state = JSON.stringify({ experiences: { query: "本地群聊验收", revision: 1,
    groups: [{ id: "group-fixture", title: "本地群聊验收" }], items } });
  const command = `INSERT INTO conversations (id, owner, title, updated_at) VALUES (${sql(id)}, ${sql(owner)}, '本地群聊验收', ${Date.now()});
    INSERT INTO conversation_parts (conversation_id, section, ordinal, chunk, body) VALUES (${sql(id)}, 'state', 0, 0, ${sql(state)});
    ${people.map(({ personKey }, index) =>
      `INSERT INTO person_visits (owner, conversation_id, person_key, card_id, viewed_at)
      VALUES (${sql(owner)}, ${sql(id)}, ${sql(personKey)}, 'group-card-${index}', ${Date.now() + 1 - index});`).join("\n")}`;
  return { people, command };
}

export async function verifyGroupChat({ origin, cookie, otherCookie, calls, post, request, seed, clearSpeechWork, billing }) {
  const path = "/api/group-chat";
  const roomId = randomUUID();
  const people = await seed();
  const modelId = "deepseek";
  const settings = { modelId, levels: { identity: "high", speech: "low" } };
  const send = (action, fields = {}) => post(origin, path, { action, id: roomId, ...fields }, cookie);
  const detail = (session = cookie) => request(origin, path + "?id=" + roomId, session);
  const readThought = (seq, session = cookie) => request(origin, path + "?id=" + roomId + "&message=" + seq, session);
  const json = async (response) => { assert.equal(response.status, 200, await response.clone().text()); return response.json(); };
  async function stream(response) {
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.text()).split("\n").filter(Boolean).map((line) => JSON.parse(line));
  }
  async function awaitCall(index) {
    for (let count = 0; count < 100 && !calls[index]; count++) await delay(20);
    assert.ok(calls[index]?.releaseGroupChat, "Expected a held group chat model call");
    return calls[index];
  }
  const initialBilling = await billing();
  const first = calls.length;
  assert.equal((await request(origin, path)).status, 401);
  assert.equal((await post(origin, path, { action: "create", id: roomId, people: people.slice(0, 2), settings }, otherCookie)).status, 404);
  assert.equal((await send("create", { people: [people[0], people[3]], settings })).status, 404);
  let room = await json(await send("create", { people: people.slice(0, 3), settings }));
  assert.deepEqual(room.members.map(({ name, identity }) => [name, identity]), [["阿岚", ""], ["林屿", ""], ["小满", ""]]);
  assert.equal((await json(await send("create", { people: people.slice(0, 3), settings }))).id, roomId);
  assert.equal((await detail(otherCookie)).status, 404);
  assert.equal((await send("start")).status, 409);
  assert.equal(calls.length, first);

  const firstStream = send("identity", { member: "1" });
  const held = await awaitCall(first);
  assert.equal(held.input.reasoning_effort, "high");
  assert.deepEqual(held.input.thinking, { type: "enabled" });
  assert.equal((await stream(await send("identity", { member: "2" }))).at(-1).room.members[1].identity, "");
  assert.equal((await stream(await send("identity", { member: "1" }))).at(-1).status, 409);
  assert.equal(calls.length, first + 1);
  await json(await send("settings", { settings: { ...settings, levels: { ...settings.levels, identity: "max" } } }));
  held.releaseGroupChat();
  const firstEvents = await stream(await firstStream);
  const thoughtIndex = firstEvents.findIndex(({ type }) => type === "group-chat.thought");
  const draftIndex = firstEvents.findIndex(({ type, write }) => type === "group-chat.identity-write" && write.experience?.includes("三个月"));
  assert.ok(thoughtIndex > 0 && thoughtIndex < draftIndex, "模型思考先于工具起草");
  assert.deepEqual(firstEvents.filter(({ type }) => type === "group-chat.identity-write").slice(-2).map(({ write }) => write.status),
    ["writing", "saved"]);
  assert.equal(firstEvents.at(-1).room.attempts.at(-1).process.write.status, "saved");
  assert.match(firstEvents.at(-1).room.attempts.at(-1).process.thought, /^分身群聊测试思考/);
  assert.equal(firstEvents.at(-1).room.members[0].identity, `原文经历\n${originalFacts[0]}\n\nAI 演绎\n从一件具体的小事聊起。`);
  await stream(await send("identity", { member: "1" }));
  for (const member of ["2", "3"]) {
    const events = await stream(await send("identity", { member }));
    const person = events.at(-1).room.members[Number(member) - 1];
    assert.equal(person.version, 1);
    assert.equal(person.identity, `原文经历\n${originalFacts[Number(member) - 1]}\n\nAI 演绎\n从一件具体的小事聊起。`);
  }
  assert.deepEqual(calls.slice(first).map(({ input }) => [JSON.parse(input.messages[1].content).name, input.reasoning_effort]),
    [["阿岚", "high"], ["林屿", "max"], ["小满", "max"]]);
  await json(await send("edit", { member: "2", version: 1, text: legacyIdentity }));
  const beforeStart = calls.length;
  room = await json(await send("start"));
  assert.deepEqual((await json(await send("start"))).round, room.round);
  assert.equal(room.round.introducing, true);
  assert.equal(calls.length, beforeStart);
  const speech = (room, id = roomId) => send("speech", { id, round: room.round.id, step: room.round.tried.length });
  for (const [index, member] of ["1", "2", "3"].entries()) {
    const events = await stream(await speech(room));
    room = events.at(-1).room;
    assert.equal(room.messages.at(-1).speaker, member);
    assert.equal(room.messages.at(-1).work.id, events.find(({ type }) => type === "group-chat.running").writing.id);
    assert.equal(room.messages.at(-1).work.reason, "按入群顺序打招呼");
    const thoughts = events.filter(({ type }) => type === "group-chat.thought").map(({ text }) => text).join("");
    if (member === "2") assert.equal(thoughts, "", "低档调用也可能收到空思考");
    else {
      assert.match(thoughts, /^分身群聊测试思考/);
      assert.ok(events.findIndex(({ type }) => type === "group-chat.speech-sending") > events.findIndex(({ type }) => type === "group-chat.thought"));
    }
    assert.deepEqual(await json(await readThought(room.messages.at(-1).id)), { thought: thoughts });
    const call = calls.at(-1).input;
    assert.equal(call.reasoning_effort, "low");
    assert.deepEqual(call.thinking, { type: "enabled" });
    if (member === "3") {
      const feedback = JSON.parse(call.messages.at(-1).content);
      assert.match(feedback.error.message, /没有调用发送群消息/);
      assert.equal(call.messages.at(-2).role, "assistant");
      assert.match(call.messages.at(-2).content, /我是小满/);
      assert.equal(room.messages.at(-1).work.correction.code, "group_chat_output");
      assert.equal(room.attempts.at(-1).modelCalls, 2);
    }
    const intent = call.messages.filter(({ role }) => role === "user").map(({ content }) => JSON.parse(content)).findLast((entry) => entry.wake);
    assert.match(intent.wake, index ? /接刚才那个人的话/ : /第一个开口的人/);
    assert.match(call.messages[0].content.split("\n")[0], /结束本轮前必须调用一次 send_message.*text.*普通回复正文留空/);
    assert.equal(intent.submit, call.messages[0].content.split("\n")[0]);
    assert.equal(call.messages.filter(({ role }) => role === "user").flatMap(({ content }) =>
      JSON.parse(content).groupMessages ?? []).length, index);
    assert.doesNotMatch(call.messages[1].content, /只该留在旧档案里/);
  }
  assert.equal(calls.length, beforeStart + 4);
  assert.equal(room.round, undefined);
  const oldSpeech = room.messages[0].id;
  await clearSpeechWork(roomId, oldSpeech);
  room = await json(await detail());
  const intros = room.messages;
  assert.deepEqual(intros.map(({ speaker }) => speaker), ["1", "2", "3"]);
  assert.equal(intros[0].work, undefined);
  assert.match((await json(await readThought(oldSpeech))).thought, /^分身群聊测试思考/);
  assert.equal((await readThought(oldSpeech, otherCookie)).status, 404);
  assert.equal(calls.length, beforeStart + 4, "Reading speech thoughts does not rerun the model");

  const user = async (text) => {
    const operation = randomUUID();
    const result = await json(await send("send", { text, operation }));
    assert.equal((await json(await send("send", { text, operation }))).messages.length, result.messages.length);
    return result;
  };
  room = await user(verboseOpening);
  const firstUser = room.messages.at(-1).id;
  assert.equal((await readThought(firstUser)).status, 404);
  const repairedSpeech = await stream(await speech(room));
  room = repairedSpeech.at(-1).room;
  assert.equal(repairedSpeech.filter(({ type }) => type === "group-chat.correction").length, 1);
  assert.equal(room.attempts.at(-1).modelCalls, 2);
  assert.equal(room.attempts.at(-1).usage.output, 1_500);
  const toolError = calls.at(-1).input.messages.at(-1);
  assert.equal(toolError.role, "tool");
  assert.equal(JSON.parse(toolError.content).error.code, "group_chat_output");
  assert.deepEqual(room.messages.slice(-2).map(({ speaker }) => speaker), ["user", "1"]);
  assert.equal(room.round, undefined);
  assert.equal(room.messages.at(-1).text, briefReply);
  const firstReply = room.messages.at(-1).id;
  const firstSpeech = calls.at(-1);
  const versionOne = room.members[0].identity;
  await json(await send("edit", { member: "1", version: 1, text: legacyIdentity }));
  room = await user("@阿岚 后来呢？");
  const rewindTo = room.messages.at(-1).id;
  room = (await stream(await speech(room))).at(-1).room;
  const replay = calls.at(-1).input.messages;
  const savedAssistant = firstSpeech.output.choices[0].message;
  const originalTool = savedAssistant.tool_calls[0];
  assert.ok(JSON.parse(originalTool.function.arguments).text.length > 90);
  assert.deepEqual(replay.find(({ role, tool_calls }) => role === "assistant" && tool_calls?.[0].id === originalTool.id), {
    ...savedAssistant, tool_calls: [
    { ...originalTool, function: { ...originalTool.function, arguments: JSON.stringify({ text: briefReply, replyTo: firstUser }) } },
  ] });
  assert.ok(replay.some(({ role, content }) => role === "tool" && JSON.parse(content).error?.code === "group_chat_output"));
  assert.ok(replay.some(({ role, content }) => role === "tool" &&
    JSON.parse(content).seq === firstReply && JSON.parse(content).text === briefReply));
  assert.equal(JSON.parse(replay[1].content).identity, "原文经历\n用户更新的完整设定\n\nAI 演绎\n从具体小事聊起。");
  assert.deepEqual(replay.filter(({ role }) => role === "user").flatMap(({ content }) =>
    (JSON.parse(content).groupMessages ?? []).map(({ seq }) => seq)),
    [...intros.filter(({ speaker }) => speaker !== "1").map(({ id }) => id), firstUser, rewindTo]);
  assert.equal(room.versions["1"][1], versionOne);
  assert.equal(room.messages.at(-1).identityVersion, 2);

  room = await user(slowMessage);
  const lateIndex = calls.length;
  const interrupted = speech(room);
  const late = await awaitCall(lateIndex);
  const fresh = await user("我改主意了，聊聊小事。");
  late.releaseGroupChat();
  room = (await stream(await interrupted)).at(-1).room;
  assert.equal(room.round.id, fresh.round.id);
  assert.ok(room.messages.every(({ speaker, text }) => speaker === "user" || !text.includes("旧回复")));
  assert.equal(room.attempts.at(-1).outcome, "已中断");
  for (let index = 0; index < 3; index++) room = (await stream(await speech(room))).at(-1).room;
  assert.equal(room.round, undefined);
  const saved = await json(await send("rollback", { seq: firstUser }));
  assert.equal(saved.members[0].identity, versionOne);
  assert.deepEqual(saved.messages, intros);
  assert.deepEqual(await json(await detail()), saved);
  assert.equal((await readThought(firstReply)).status, 404);

  const retryRoomId = randomUUID();
  const identityRequest = (member) => send("identity", { id: retryRoomId, member }).then(stream);
  await json(await send("create", { id: retryRoomId, people: people.slice(1, 3), settings: {
    ...settings, levels: { ...settings.levels, identity: "off" },
  } }));
  const firstIdentity = (await identityRequest("1")).at(-1).room.members[0].identity;
  const beforeFailure = calls.length;
  const failed = (await identityRequest("2")).at(-1);
  assert.equal(failed.error.code, "group_chat_output");
  assert.match(failed.error.message, /说话方式/);
  assert.equal(calls.length, beforeFailure + 2, "At most one billable correction for a failed identity");
  assert.deepEqual(calls.at(-1).input.thinking, { type: "disabled" });
  assert.equal(JSON.parse(calls.at(-1).input.messages.at(-1).content).error.code, "group_chat_output");
  const pending = await json(await request(origin, path + "?id=" + retryRoomId, cookie));
  assert.deepEqual(pending.members.map(({ identity }) => identity), [firstIdentity, ""]);
  assert.equal(pending.attempts.at(-1).outcome, "生成失败");
  assert.equal(pending.attempts.at(-1).process.write.status, "failed");
  await json(await send("settings", { id: retryRoomId, settings }));
  const recovered = (await identityRequest("2")).at(-1).room;
  assert.equal(recovered.members[0].identity, firstIdentity);
  assert.ok(recovered.members[1].identity.includes(originalFacts[2]));
  const emptyRoom = await json(await send("start", { id: retryRoomId }));
  const introIndex = calls.length;
  const interruptedIntro = speech(emptyRoom, retryRoomId);
  const firstIntro = await awaitCall(introIndex);
  const interruptedBy = await json(await send("send", { id: retryRoomId, operation: randomUUID(), text: "@小满 想问你一个问题" }));
  firstIntro.releaseGroupChat();
  const afterInterrupt = (await stream(await interruptedIntro)).at(-1).room;
  assert.deepEqual(afterInterrupt.messages.map(({ speaker }) => speaker), ["user"]);
  assert.equal(afterInterrupt.round.id, interruptedBy.round.id);
  assert.equal(afterInterrupt.round.introducing, undefined);
  await json(await send("settings", { id: retryRoomId, settings: { ...settings, levels: { ...settings.levels, speech: "off" } } }));
  const afterReply = (await stream(await speech(afterInterrupt, retryRoomId))).at(-1).room;
  assert.deepEqual(afterReply.messages.map(({ speaker }) => speaker), ["user", "2"]);
  assert.deepEqual(await json(await request(origin, path + "?id=" + retryRoomId + "&message=" + afterReply.messages.at(-1).id, cookie)),
    { thought: "" });
  assert.equal(afterReply.round, undefined);
  await json(await send("delete", { id: retryRoomId }));
  const delta = await billing();
  assert.equal(delta.count - initialBilling.count, calls.length - first);
  assert.equal(delta.settled - initialBilling.settled, calls.length - first);
  assert.equal(delta.cost - initialBilling.cost, (calls.length - first) * 540_000);
  await json(await send("delete"));
  assert.equal((await detail()).status, 404);
  assert.equal((await billing()).count, delta.count);
  console.log("PASS  分身群聊下钻查看新旧发言的思考、写入回执、入群插话、工具续接、串行防重和计费");
}
