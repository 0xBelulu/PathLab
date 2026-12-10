import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { lastMessage, toolCall } from "./helpers/fixture-llm.mjs";

const drafts = ["你好，读到你的这段经历很有共鸣。\n\n想请教你当时具体怎么安排两地见面的？\n\n谢谢你写下这段经历。", "你好，你当时每个月安排见面的频率是怎么定下来的？"];
const manualBefore = "想请教你当时具体怎么安排两地见面的？";
const manualAfter = "你们当时会提前多久约好见面？";
const manualDraft = drafts[0].replace(manualBefore, manualAfter);
const question = { label: "请教方向", type: "single_choice", question: "你更想问当初怎么做决定，还是后来怎么安排见面？",
  options: ["怎么做决定", "怎么安排见面"] };
const detail = { label: "想听的细节", type: "multiple_choice", question: "你更想知道哪类细节？",
  options: ["关键的一次决定", "日常试过的做法"] };
const questions = { intro: "可以从原文里还没说清的安排问起。", items: [question, detail] };
const selected = [{ question: question.question, answer: question.options[1] }, { question: detail.question,
  answer: { choices: [detail.options[1]], custom: "临时改计划时怎么沟通" } }];
const customOnly = [{ question: question.question, answer: { choices: [], custom: "想问每个月的见面频率是怎么定的" } }];
const openingMessage = "想向这篇原文的作者请教";
const quoteOnly = { source: "reply:example", text: "当时先试了一段时间。" };
const originalDraft = "  这段重复。\n\n这段重复。\n";
const draftQuote = { source: "draft", start: originalDraft.lastIndexOf("这段重复。"), text: "这段重复。", comment: "第二段换个问法" };

export function consultationResponse(input, index) {
  if (!input.messages[0].content.startsWith("你是 PathLab 的请教助手")) return;
  const userInputs = input.messages.filter(({ role, content }) => role === "user" && content.startsWith("{"))
    .map(({ content }) => JSON.parse(content));
  const seed = userInputs.find(({ experiences }) => experiences);
  assert.equal(input.stream, true);
  assert.ok(seed.canvasIndex.items.some(({ id }) => id === seed.experiences.selectedCardId));
  assert.ok(seed.experiences.cards[0].sections.length);
  assert.ok(seed.dialogue.recent.some(({ turn }) => turn >= 1));
  assert.doesNotMatch(JSON.stringify(seed.dialogue), /reasoning_content|tool_calls|【画布状态】/);
  const last = lastMessage(input.messages);
  const current = userInputs.findLast(({ consultation }) => consultation?.action).consultation;
  const { action, message, answers, quotes } = current;
  let call;
  let reply = null;
  if (message === "核对手动修改的问法" || message === "长对话后通读当前稿") {
    assert.ok(current.draft.hasBody);
    if (last.role === "user") {
      if (message === "核对手动修改的问法") {
        assert.deepEqual(current.draft.manualEdit.paragraphs,
          [{ fromParagraph: 2, toParagraph: 2, before: manualBefore, after: manualAfter }]);
        assert.ok(!last.content.includes("谢谢你写下这段经历。"));
        assert.ok(input.messages.some(({ role, content }) => role === "tool" && JSON.parse(content).items?.length === 2));
      } else assert.equal(current.draft.manualEdit, undefined);
      call = toolCall("read-working-draft", "read_draft", {});
    } else {
      assert.equal(last.tool_call_id, "read-working-draft");
      assert.deepEqual(JSON.parse(last.content), { revision: current.draft.revision, body: manualDraft });
      reply = "我看到了当前稿，会保留你改过的问法。";
    }
  } else if (quotes?.[0]?.comment === draftQuote.comment) {
    assert.deepEqual(quotes, [draftQuote]);
    assert.equal(seed.consultation.draft, originalDraft);
    assert.deepEqual(userInputs.find(({ consultation }) => consultation?.history).consultation.history, [{ message: "", quotes: [quoteOnly] }]);
    call = toolCall("edit-selected", "edit_draft", { quote: 1, replacement: "后来你是怎么调整的？" });
  } else if (message === "" && quotes) {
    assert.deepEqual(quotes, [quoteOnly]);
    reply = "你想问作者怎么判断这次尝试值不值得继续吗？";
  } else if (action === "open" || message === openingMessage) {
    assert.ok(input.tools.some(({ function: fn }) => fn.name === "ask_user_question"));
    if (typeof current.draft === "string") assert.ok(!input.tools.some(({ function: fn }) => fn.name === "write_draft"));
    call = toolCall("question", "ask_user_question", questions);
  } else if (action === "draft" || message === "先写一版") {
    if (action === "draft") assert.ok(!input.tools.some(({ function: fn }) => fn.name === "ask_user_question"));
    call = toolCall("direct", "write_draft", { body: drafts[0] });
  } else if (answers?.[0]?.answer === question.options[1] || answers?.[0]?.answer?.custom === customOnly[0].answer.custom ||
      message === "想问每个月的见面频率是怎么定的，帮我写一版。") {
    call = toolCall("focused", "write_draft", { body: drafts[1] });
  } else if (message !== "写两版短一点的草稿") reply = "可以从当时最难协调的一次见面问起。";
  else {
    assert.equal(seed.consultation.draft, "这是用户自行编辑的正文。");
    if (last.role === "user") call = toolCall("history", "read_context", { turns: [1] });
    else if (last.tool_call_id === "history") {
      const { turns } = JSON.parse(last.content);
      assert.equal(turns[0].turn, 1);
      assert.equal(turns[0].message, seed.dialogue.originalQuestion);
      assert.ok(turns[0].reply);
      call = toolCall("draft-one", "write_draft", { body: drafts[0], continue: true });
    } else {
      assert.deepEqual(JSON.parse(last.content), { version: 1, continue: true });
      call = toolCall("draft-two", "write_draft", { body: drafts[1] });
    }
  }
  const reasoning = input.reasoning_effort && input.reasoning_effort !== "none" ? "先对照当时和后来，再选原文里还没说清的细节。" : undefined;
  return { output: { id: `consultation-fixture-${index}`, object: "chat.completion", model: input.model,
    created: Date.parse("2026-11-14T12:00:00+08:00") / 1_000,
    choices: [{ index: 0, finish_reason: call ? "tool_calls" : "stop",
      message: { role: "assistant", content: reply, ...(reasoning && { reasoning_content: reasoning }),
        ...(call && { tool_calls: [call] }) } }],
    usage: { prompt_tokens: 35, completion_tokens: 12, prompt_cache_hit_tokens: 15 },
  } };
}

export async function verifyConsultation({ origin, cookie, otherCookie, target, post, request, multi, consultationUsage }) {
  const path = "/api/consultation";
  const recordingPath = `${path}?${new URLSearchParams(target)}`;
  const input = { ...target, action: "open", history: [], draft: "" };
  const originalPath = "/api/conversations?id=" + target.conversationId;
  const original = await (await request(origin, originalPath, cookie)).json();
  assert.equal((await post(origin, path, input)).status, 401);
  assert.equal((await post(origin, path, input, otherCookie)).status, 404);
  assert.equal((await post(origin, path, { ...input, branchId: "unrelated" }, cookie)).status, 409);
  assert.equal((await request(origin, recordingPath)).status, 401);
  assert.equal((await request(origin, recordingPath, otherCookie)).status, 404);
  const sessionBranchId = randomUUID();
  const openingId = randomUUID();
  const writeId = randomUUID();
  const answeredId = randomUUID();
  const editId = randomUUID();
  async function run(fields) {
    const response = await post(origin, path, { ...input, ...fields }, cookie);
    const body = await response.text();
    assert.equal(response.status, 200, body);
    const events = body.split("\n").filter(Boolean).map((line) => JSON.parse(line));
    assert.equal(events.at(-1).type, "run.end", JSON.stringify(events.at(-1)));
    for (const { id, model } of events.filter(({ type }) => type === "model.start")) {
      const charge = model === "deepseek-flash" ? 6_830 : null;
      assert.deepEqual({ ...await consultationUsage(id) }, { model, input: 35, output: 12, cost: charge,
        quota: charge, pending: charge === null ? null : 0 });
    }
    return events;
  }
  const modern = multi ? { modelId: "deepseek", reasoningLevel: "high" } : {};
  const opening = await run({ action: "chat", message: openingMessage, replay: [],
    operationId: openingId, sessionBranchId, currentBranch: { id: "original", headId: null }, ...modern });
  assert.deepEqual(opening.find(({ type, output }) => type === "tool.finish" && output?.items)?.output, questions);
  assert.equal(opening.filter(({ type, name }) => type === "tool.start" && name === "ask_user_question").length, 1);
  assert.equal(opening.find(({ type }) => type === "assistant.delta")?.text, questions.intro);
  assert.ok(!opening.some(({ type }) => type === "consultation.draft" || type === "consultation.draft.preview"));
  if (multi) {
    const thought = opening.findIndex(({ type, update }) => type === "model.stream" && update.kind === "reasoning");
    assert.ok(thought >= 0 && thought < opening.findIndex(({ type }) => type === "tool.start"));
  }
  const askReplay = opening.find(({ type }) => type === "consultation.replay").turn;
  const writeRequest = { action: "chat", message: "先写一版", replay: [askReplay],
    operationId: writeId, sessionBranchId, previousId: openingId, currentBranch: { id: sessionBranchId, headId: openingId }, ...modern };
  const direct = await run(writeRequest);
  assert.deepEqual(direct.filter(({ type }) => type === "consultation.draft").map(({ body }) => body), [drafts[0]]);
  const preview = direct.find(({ type }) => type === "consultation.draft.preview");
  assert.ok(preview.body.length > 0 && preview.body.length < drafts[0].length && drafts[0].startsWith(preview.body));
  const write = direct.findIndex(({ type, name }) => type === "tool.start" && name === "write_draft");
  assert.ok(direct.indexOf(preview) < write && write < direct.findIndex(({ type }) => type === "consultation.draft"));
  const receipt = direct.findIndex(({ type, id }) => type === "tool.finish" && id === direct[write].id);
  assert.ok(receipt > write && receipt < direct.findIndex(({ type }) => type === "assistant.delta"));
  assert.match(direct.filter(({ type }) => type === "assistant.delta").map(({ text }) => text).join(""), /我帮你.*草稿/);
  assert.equal(direct.filter(({ type }) => type === "model.start").length, 1, "a successful draft receipt adds no model call");
  const originalRequest = opening.find(({ type }) => type === "model.start").input;
  const directRequest = direct.find(({ type }) => type === "model.start").input;
  assert.deepEqual(directRequest.messages.slice(0, -1), [originalRequest.messages[0], ...askReplay.messages]);
  assert.deepEqual(directRequest.tools, originalRequest.tools);
  const writeReplay = direct.find(({ type }) => type === "consultation.replay").turn;
  const review = await run({ action: "chat", message: "核对手动修改的问法", replay: [askReplay, writeReplay],
    draft: manualDraft, draftBase: drafts[0], ...modern });
  const reviewRequest = review.find(({ type }) => type === "model.start").input;
  assert.deepEqual(reviewRequest.messages.slice(0, -1), [originalRequest.messages[0], ...askReplay.messages, ...writeReplay.messages]);
  const patch = JSON.parse(reviewRequest.messages.at(-1).content).consultation.draft;
  assert.equal(patch.manualEdit.fromRevision, direct.find(({ type, output }) => type === "tool.finish" && output?.revision).output.revision);
  const compacted = await run({ action: "chat", message: "长对话后通读当前稿", replay: [], draft: manualDraft, ...modern });
  assert.ok(compacted.some(({ type, name }) => type === "tool.start" && name === "read_draft"));
  const invalidReplay = await post(origin, path, { ...input, replay: [{ modelId: "deepseek", messages: [
    { role: "user", content: "继续" }, { role: "tool", tool_call_id: "missing", content: "没有对应调用" },
  ] }] }, cookie);
  assert.equal(invalidReplay.status, 400);
  const history = [{ message: openingMessage, questions: questions.items.map(({ question }) => question) }];
  const answered = await run({ action: "chat", message: "想问得口语一点。", answers: selected, history,
    operationId: answeredId, sessionBranchId: randomUUID(), previousId: openingId });
  const answerStart = answered.find(({ type }) => type === "model.start");
  const modelInput = JSON.parse(answerStart.input.messages[1 + answerStart.historyLength].content).consultation;
  assert.deepEqual(modelInput.answers, selected);
  assert.deepEqual(JSON.parse(answerStart.input.messages[1].content).consultation.history, history);
  assert.equal(modelInput.message, "想问得口语一点。");
  const partial = await run({ action: "chat", answers: customOnly, history });
  const partialStart = partial.find(({ type }) => type === "model.start");
  assert.deepEqual(JSON.parse(partialStart.input.messages[1 + partialStart.historyLength].content).consultation.answers, customOnly);
  const focused = await run({ action: "chat", message: "想问每个月的见面频率是怎么定的，帮我写一版。" });
  for (const events of [answered, partial, focused]) {
    assert.deepEqual(events.filter(({ type }) => type === "consultation.draft").map(({ body }) => body), [drafts[1]]);
    assert.ok(!events.some(({ type, name }) => type === "tool.start" && name === "ask_user_question"));
  }
  const chat = await run({ action: "chat", message: "先聊聊哪种问法更好。" });
  assert.ok(chat.some(({ type }) => type === "assistant.delta"));
  assert.ok(!chat.some(({ type }) => type === "consultation.draft"));
  const quoted = await run({ action: "chat", quotes: [quoteOnly] });
  assert.match(quoted.filter(({ type }) => type === "assistant.delta").map(({ text }) => text).join(""), /想问作者/);
  const edited = await run({ action: "chat", quotes: [draftQuote], draft: originalDraft, history: [{ message: "", quotes: [quoteOnly] }],
    operationId: editId, sessionBranchId, previousId: writeId });
  assert.deepEqual(edited.filter(({ type }) => type === "consultation.draft").map(({ body }) => body),
    ["  这段重复。\n\n后来你是怎么调整的？\n"]);
  assert.ok(edited.some(({ type, name }) => type === "tool.start" && name === "edit_draft"));
  const replayedWrite = await run(writeRequest);
  assert.equal(replayedWrite.find(({ type }) => type === "model.start").id, direct.find(({ type }) => type === "model.start").id);
  assert.deepEqual(replayedWrite.filter(({ type }) => type === "consultation.draft").map(({ body }) => body), [drafts[0]]);
  assert.equal((await post(origin, path, { ...input, ...writeRequest, message: "换个问题" }, cookie)).status, 409);
  const turns = [];
  let before;
  do {
    const recording = await request(origin, before ? `${recordingPath}&before=${before}` : recordingPath, cookie);
    assert.equal(recording.status, 200, await recording.clone().text());
    const page = await recording.json();
    assert.ok(page.nextBefore === undefined || before === undefined || page.nextBefore < before);
    turns.unshift(...page.turns);
    before = page.nextBefore;
  } while (before);
  const scripted = turns.filter(({ id }) => [openingId, writeId, editId].includes(id));
  assert.equal(scripted.length, 3);
  const openingTurn = scripted.find(({ id }) => id === openingId);
  const writeTurn = scripted.find(({ id }) => id === writeId);
  const editTurn = scripted.find(({ id }) => id === editId);
  const answeredTurn = turns.find(({ id }) => id === answeredId);
  assert.ok(scripted.every((turn) => turn.sessionBranchId === sessionBranchId && turn.submittedAt > 0));
  assert.equal(openingTurn.response.text, openingMessage);
  assert.equal(writeTurn.previousId, openingId);
  assert.equal(editTurn.previousId, writeId);
  assert.equal(answeredTurn.previousId, openingId);
  assert.deepEqual(answeredTurn.response, { text: "想问得口语一点。", answers: selected });
  assert.equal(editTurn.draft, originalDraft);
  assert.deepEqual(editTurn.quotes, [draftQuote]);
  assert.ok(openingTurn.frames.some(({ event }) => event.type === "tool.finish" && event.output?.items?.length === 2));
  if (multi) assert.ok(openingTurn.frames.some(({ event }) => (event.type === "model.stream" && event.update.kind === "reasoning") ||
    (event.type === "model.finish" && event.output?.choices?.[0]?.message?.reasoning_content)));
  assert.ok(writeTurn.frames.some(({ event }) => event.type === "consultation.draft.preview"));
  assert.deepEqual(editTurn.frames.filter(({ event }) => event.type === "consultation.draft").map(({ event }) => event.body),
    ["  这段重复。\n\n后来你是怎么调整的？\n"]);
  for (const { frames } of scripted) {
    assert.equal(frames.at(-1).event.type, "run.end");
    assert.ok(frames.every(({ atMs }, index) => atMs >= (frames[index - 1]?.atMs ?? 0)));
    const requests = frames.filter(({ event }) => event.type === "model.start");
    assert.equal(requests.filter(({ event }) => event.input).length, 1);
  }
  assert.deepEqual(writeTurn.frames.find(({ event }) => event.type === "model.start").event.input, directRequest);
  assert.equal(editTurn.frames.find(({ event }) => event.type === "model.start").event.historyLength, 1);
  const rewrites = await run({ action: "chat", message: "写两版短一点的草稿", draft: "这是用户自行编辑的正文。",
    ...(multi && { modelId: "backup", reasoningLevel: "high" }) });
  assert.deepEqual(rewrites.filter(({ type }) => type === "consultation.draft").map(({ body }) => body), drafts);
  assert.ok(rewrites.some(({ type, name }) => type === "tool.start" && name === "read_context"));
  assert.match(rewrites.at(-2).text, /我帮你写了 2 版/);
  if (multi) {
    const requests = rewrites.filter(({ type }) => type === "model.start");
    assert.equal(requests.length, 3);
    assert.ok(requests.every(({ model, reasoning, input }) =>
      model === "deepseek-alt" && reasoning.id === "high" && input.reasoning_effort === "high"));
    const genericDraft = await run({ action: "draft", modelId: "generic" });
    const started = genericDraft.find(({ type }) => type === "model.start");
    assert.equal(started.model, "generic-chat");
    assert.equal(started.reasoning, undefined);
    assert.equal(started.input.reasoning_effort, undefined);
    const invalid = await post(origin, path, { ...input, modelId: "generic", reasoningLevel: "high" }, cookie);
    const terminal = (await invalid.text()).trim().split("\n").map((line) => JSON.parse(line)).at(-1);
    assert.equal(terminal.error.code, "invalid_reasoning");
  }
  const readBranches = async () => (await (await request(origin, recordingPath, cookie)).json()).branches;
  const [currentBranch] = await readBranches();
  const switchBranch = { ...target, currentBranch, action: "switch_branch", targetBranchId: sessionBranchId };
  assert.equal((await post(origin, path, switchBranch, otherCookie)).status, 404);
  assert.equal((await post(origin, path, switchBranch, cookie)).status, 200);
  const switched = { id: sessionBranchId, headId: editId };
  assert.deepEqual((await readBranches())[0], switched);
  const revert = { ...target, currentBranch: switched, action: "revert", targetTurnId: editId };
  assert.equal((await post(origin, path, revert, cookie)).status, 200);
  const reverted = { id: sessionBranchId, headId: writeId };
  assert.deepEqual((await readBranches())[0], reverted);
  assert.equal((await post(origin, path, revert, cookie)).status, 409);
  assert.equal((await post(origin, path, { ...revert, currentBranch: reverted, targetTurnId: openingId }, cookie)).status, 200);
  assert.deepEqual((await readBranches())[0], { id: sessionBranchId, headId: null });
  assert.deepEqual(await (await request(origin, originalPath, cookie)).json(), original);
  assert.equal((await post(origin, "/api/revisit", { ...target, viewedAt: Date.now() }, cookie)).status, 200);
  console.log("PASS  请教 Agent 分组提问、引用改稿、流式草稿、跨轮重放与 D1 归档");
}
