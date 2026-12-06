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
  if (prompt.startsWith("你为 PathLab 整理一位群聊")) {
    const { name, original } = JSON.parse(input.messages[1].content);
    const experience = originalFacts.find((text) => original.includes(text)) ?? original.split("\n")[0];
    held = original.startsWith("串行验收");
    const voice = name === "小满" && input.reasoning_effort === "none" ? "" : "从一件具体的小事聊起。";
    message = { role: "assistant", content: JSON.stringify({
      experience, voice,
    }) };
  } else if (prompt.startsWith("为这桌 AI 分身写三句")) {
    message = { role: "assistant", content: null, tool_calls: [toolCall("group-warmup-" + index, "ask_user_question", {
      items: [{ label: "开场", question: "今天想聊哪一段？", type: "single_choice",
        options: ["谁最先试了一件小事？", "你为那段尝试留了多少时间？", "谁最先发现有人真的用上了？"] }],
    })] };
  } else if (prompt.startsWith("你是 PathLab 群里被唤醒的")) {
    const { self } = JSON.parse(input.messages[1].content);
    const latest = input.messages.filter((entry) => entry.role === "user")
      .flatMap((entry) => JSON.parse(entry.content).groupMessages ?? []).at(-1);
    held = latest?.text === slowMessage;
    const text = latest?.text === slowMessage ? "这条旧回复不该出现在群里。"
      : latest?.text === verboseOpening ? briefReply + "后面还有一整段不该铺在聊天里的复述。".repeat(10)
      : `我是 ${self} 号。我想到了一件以前做过的小事，从那里接着说吧。`;
    message = { role: "assistant", content: null, tool_calls: [
      toolCall("group-speech-" + index, "send_message", { text, ...(latest && { replyTo: latest.seq }) }),
    ] };
  } else return;
  if (input.reasoning_effort !== "none") message.reasoning_content = "分身群聊测试思考 " + index;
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

export async function verifyGroupChat({ origin, cookie, otherCookie, calls, post, request, seed, billing }) {
  const path = "/api/group-chat";
  const roomId = randomUUID();
  const people = await seed();
  const modelId = "deepseek";
  const settings = { modelId, levels: { identity: "high", warmup: "low", speech: "low" } };
  const send = (action, fields = {}) => post(origin, path, { action, id: roomId, ...fields }, cookie);
  const detail = (session = cookie) => request(origin, path + "?id=" + roomId, session);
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
  assert.equal((await stream(await send("identity", { member: "2" }))).at(-1).room.members[1].identity, "");
  assert.equal((await stream(await send("identity", { member: "1" }))).at(-1).status, 409);
  assert.equal(calls.length, first + 1);
  await json(await send("settings", { settings: { ...settings, levels: { ...settings.levels, identity: "max" } } }));
  held.releaseGroupChat();
  const firstEvents = await stream(await firstStream);
  assert.ok(firstEvents.some(({ type, text }) => type === "group-chat.preview" && text.includes("三个月")));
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
  room = await json(await send("start"));
  assert.equal(room.openers, undefined);
  const warmup = await stream(await send("warmup"));
  assert.ok(warmup.some(({ type }) => type === "group-chat.preview"));
  assert.equal(warmup.at(-1).room.openers.length, 3);
  assert.equal(calls.at(-1).input.reasoning_effort, "low");
  assert.doesNotMatch(calls.at(-1).input.messages[1].content, /只该留在旧档案里/);

  const user = async (text) => {
    const operation = randomUUID();
    const result = await json(await send("send", { text, operation }));
    assert.equal((await json(await send("send", { text, operation }))).messages.length, result.messages.length);
    return result;
  };
  const speech = (room) => send("speech", { round: room.round.id, step: room.round.tried.length });
  room = await user(verboseOpening);
  room = (await stream(await speech(room))).at(-1).room;
  assert.deepEqual(room.messages.map(({ speaker }) => speaker), ["user", "1"]);
  assert.equal(room.round, undefined);
  assert.equal(room.messages.at(-1).text, briefReply);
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
  assert.deepEqual(replay.find(({ role }) => role === "assistant"), { ...savedAssistant, tool_calls: [
    { ...originalTool, function: { ...originalTool.function, arguments: JSON.stringify({ text: briefReply, replyTo: 1 }) } },
  ] });
  assert.ok(replay.some(({ role, content }) => role === "tool" &&
    JSON.parse(content).seq === 2 && JSON.parse(content).text === briefReply));
  assert.equal(JSON.parse(replay[1].content).identity, "原文经历\n用户更新的完整设定\n\nAI 演绎\n从具体小事聊起。");
  assert.deepEqual(replay.filter(({ role }) => role === "user").flatMap(({ content }) =>
    (JSON.parse(content).groupMessages ?? []).map(({ seq }) => seq)), [1, rewindTo]);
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
  const saved = await json(await send("rollback", { seq: 1 }));
  assert.equal(saved.members[0].identity, versionOne);
  assert.equal(saved.messages.length, 0);
  assert.deepEqual(await json(await detail()), saved);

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
  assert.equal(calls.length, beforeFailure + 1, "A validation error does not silently rerun a billable call");
  const pending = await json(await request(origin, path + "?id=" + retryRoomId, cookie));
  assert.deepEqual(pending.members.map(({ identity }) => identity), [firstIdentity, ""]);
  assert.equal(pending.attempts.at(-1).outcome, "生成失败");
  await json(await send("settings", { id: retryRoomId, settings }));
  const recovered = (await identityRequest("2")).at(-1).room;
  assert.equal(recovered.members[0].identity, firstIdentity);
  assert.ok(recovered.members[1].identity.includes(originalFacts[2]));
  await json(await send("delete", { id: retryRoomId }));
  const delta = await billing();
  assert.equal(delta.count - initialBilling.count, calls.length - first);
  assert.equal(delta.settled - initialBilling.settled, calls.length - first);
  assert.equal(delta.cost - initialBilling.cost, (calls.length - first) * 540_000);
  await json(await send("delete"));
  assert.equal((await detail()).status, 404);
  assert.equal((await billing()).count, delta.count);
  console.log("PASS  分身群聊短设定与历史兼容、短发言、工具续接、当前成员重试、串行防重和计费");
}
