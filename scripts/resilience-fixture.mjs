import assert from "node:assert/strict";

const prefix = "测试容错问答 ";
const extraMessage = "直接继续容错预演，未知条件以后再说。";
const profile = "这是用户已确认并需要保留的条件。".repeat(55);
const scene = {
  scene: "周五下午，你准备回复招聘方。", profile,
  choices: [
    { label: "先谈安排", query: "测试坏搜索结果" },
    null, { label: "先谈安排！", preview: "重复的行动" },
    { label: "推迟入职", preview: "你准备向招聘方提出新日期。" },
  ],
};

export function resilienceResponse(input, index, toolCall) {
  const system = input.messages[0].content;
  const last = input.messages.at(-1);
  const seed = input.messages.find(({ role, content }) => role === "user" && content.startsWith(prefix))?.content;
  let content = null;
  let calls = [];
  if (system.startsWith("你是 PathLab 的主对话助手") && seed) {
    if (last.role === "user" && last.content.startsWith(prefix)) {
      calls = [toolCall("resilient-questions", "ask_user_questions", { questions: [
        { id: "duration", question: "最多接受多久异地？", type: "text", options: [] },
        { id: "unknown", question: "还有什么已确认的限制？", type: "single_choice", options: [" A ", "A", null] },
        { question: "未来的安排确定了吗？", type: "text", options: null }, {},
      ] })];
    } else if (last.tool_call_id === "resilient-opening") {
      assert.ok(JSON.parse(last.content).warnings.length);
      content = "可以从已确认的情况继续预演。";
    } else {
      const reply = JSON.parse(input.messages.findLast(({ role, tool_call_id }) => role === "tool" && tool_call_id === "resilient-questions").content);
      assert.equal(reply.questions.length, 3);
      if (seed.includes("partial")) assert.equal(reply.answers.duration, "最多两个月");
      else assert.ok(Object.values(reply.answers).every((answer) => answer === null));
      assert.equal(reply.answers.unknown, null);
      if (seed.includes("message")) {
        assert.equal(reply.message, extraMessage);
        assert.equal(last.role, "user");
        assert.equal(last.content, extraMessage);
      }
      calls = [toolCall("resilient-opening", "start_simulation", {
        ...scene, profile: seed.includes("partial") ? profile : "用户希望继续预演，其他条件暂未确认。",
      })];
      calls[0].function.arguments = "```json\n" + calls[0].function.arguments + "\n```";
    }
  } else if (system.startsWith("你是 PathLab 的分支 Agent") && input.messages[1].content.includes(prefix)) {
    content = input.messages.some(({ role }) => role === "assistant")
      ? "下面是修正后的场景。\n" + JSON.stringify({ ...scene, choices: scene.choices.filter(Boolean) })
      : '{"scene":"还没写完';
  } else if (system.startsWith("你是 PathLab 的经历对比 Agent") && input.messages[1].content.includes("容错来源")) {
    content = JSON.stringify(input.messages.some(({ role }) => role === "assistant")
      ? { limit: "这条经历的城市和预算条件不同。" } : { transferable: "可以借鉴轮流见面的安排。" });
  } else return;
  return { output: { id: "resilience-" + index, model: input.model, choices: [{ index: 0,
    finish_reason: calls.length ? "tool_calls" : "stop", message: { role: "assistant", content,
      reasoning_content: "fixture resilience reasoning", ...(calls.length && { tool_calls: calls }),
    },
  }] } };
}

export async function verifyResilience({ origin, cookie, post, request, readEvents, readProbeStream, multi }) {
  if (multi) {
    const { modelCatalog } = await (await request(origin, "/api/session", cookie)).json();
    assert.deepEqual(modelCatalog.models.map(({ id }) => id).sort(), ["deepseek", "spark"]);
    assert.ok(modelCatalog.warnings.some((text) => text.includes("broken")));
  }
  for (const mode of ["partial", "skip", "message"]) {
    const asked = await readProbeStream(origin, cookie, { mode: "simulation", message: prefix + mode });
    const waiting = asked.at(-1);
    assert.equal(waiting.type, "run.waiting");
    assert.equal(waiting.questions.length, 3);
    assert.equal(new Set(waiting.questions.map(({ id }) => id)).size, 3);
    const conversationId = asked[0].conversationId;
    const payload = mode === "message" ? { conversationId, message: extraMessage }
      : { conversationId, questionId: waiting.id, answers: mode === "partial" ? { duration: "最多两个月" } : {} };
    const resumed = await readProbeStream(origin, cookie, payload);
    assert.equal(resumed.at(-1).type, "run.end", JSON.stringify(resumed.at(-1)));
    const simulation = resumed.findLast(({ type }) => type === "simulation.update").simulation;
    const root = simulation.nodes[0];
    assert.equal(root.choices.length, 2);
    assert.equal(root.choices[0].preview, "");
    assert.equal(root.choices[1].query, root.choices[1].label);
    assert.ok(root.warnings.length);
    if (mode === "partial") assert.equal(simulation.profile, profile);
    const expanded = await readEvents(await post(origin, "/api/probe/expand", {
      conversationId, nodeId: "root", choiceId: root.choices[0].id,
    }, cookie));
    assert.equal(expanded.at(-1).type, "run.end");
    const child = expanded.findLast(({ type }) => type === "simulation.update").simulation.nodes.find(({ id }) => id === root.choices[0].id);
    assert.equal(child.experiences.length, 2, "Malformed search entries must leave valid sources available");
    assert.equal(child.choices.length, 2);
    const compared = await post(origin, "/api/probe/compare", { conversationId, nodeId: child.id, experienceId: child.experiences[0].id }, cookie);
    assert.equal(compared.status, 200, await compared.clone().text());
    const comparison = (await compared.json()).simulation.nodes.find(({ id }) => id === child.id).experiences[0].comparison;
    assert.equal(comparison.transferable, "可以借鉴轮流见面的安排。");
    assert.equal(comparison.limit, "这条经历的城市和预算条件不同。");
  }
  console.log("PASS  部分回答、跳过和自由消息续聊，保留有效行动与长画像，分支自动修正，坏搜索条目隔离，对比自动补全");
}
