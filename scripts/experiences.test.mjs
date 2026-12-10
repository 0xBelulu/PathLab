import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentTestEnv } from "./helpers/agent-test-env.mjs";
import { transpiledRequire as revisitTestLoader } from "./helpers/transpile.mjs";

test("回到原探索定位到原分支与卡片，不会误开同 ID 的卡片", async () => {
  const loader = revisitTestLoader(import.meta.url);
  const { resolveRevisit } = loader.require("../lib/client/experience-view.ts");
  loader.restore();
  const target = { branchId: "fork", cardId: "card" };
  const current = {
    id: "exploration", revision: 7, status: "ready", otherBranches: [{ id: "fork", title: "另一条路径" }],
    experiences: { groups: [{ id: "wrong" }], items: [{ id: "card", groupId: "wrong" }] },
  };
  const archived = {
    ...current, branchId: "fork", revision: 8,
    experiences: { groups: [{ id: "correct" }], items: [{ id: "card", groupId: "correct" }] },
  };
  let calls = 0;
  const result = await resolveRevisit(current, target, undefined, async (branchId, revision) => {
    calls++;
    assert.equal(branchId, "fork");
    assert.equal(revision, 7);
    return archived;
  });
  assert.deepEqual(result.landing, { view: { groupId: "correct", personId: "card" } });
  assert.equal(result.detail, archived);
  assert.equal(calls, 1);
  const unexpectedSwitch = async () => assert.fail("不应切换分支");
  const missed = await resolveRevisit({ ...archived, experiences: { groups: [], items: [] } }, target, undefined, unexpectedSwitch);
  assert.deepEqual(missed.landing.view, {});
  assert.match(missed.landing.notice, /原卡片/);
  const offline = await resolveRevisit(current, target, "未联网", unexpectedSwitch);
  assert.deepEqual(offline.landing, { view: {}, notice: "未联网" });
  const running = await resolveRevisit({ ...current, status: "running" }, target, undefined, unexpectedSwitch);
  assert.match(running.landing.notice, /正在运行/);
  const rejected = await resolveRevisit(current, target, undefined, async () => { throw new Error("changed"); });
  assert.deepEqual(rejected.landing.view, {});
  assert.match(rejected.landing.notice, /暂时无法切回/);
});

const {
  answerFromDraft,
  emptyQuestionDraft,
  questionDraftKey,
  require,
  transpiledRequire,
  environment,
  ApiError,
  llmOptions,
  llmSettings,
  search,
  parseModelJson,
  CardDraftTracker,
  modelStream,
  recordProbe,
  replayPlayer,
  replayTimeline,
  createDebugSession,
  debugEnabled,
  parseQuestions,
  validateQuestionAnswers,
  createConversation,
  resumableRunId,
  createProbeStream,
  callExperienceTool,
  canvasCheckpoint,
  resolveCanvasAction,
  registerSources,
  callModel,
  runProbe,
  HistoryPanel,
  CanvasQuestionCard,
  StageButton,
  QuestionsForm,
  api,
  probeRecovery,
  readProbe,
  readProbeTurn,
  localHistory,
  Workbench,
  applyReplayStep,
  reduceChat,
  InlineCall,
  writtenCanvasQuestions,
  ConversationQuestion,
  ModelDraftRows,
  modelDraftActivity,
  ExperienceGallery,
  experienceAvatar,
  AgentStatus,
  QuotaIndicator,
  contextSegments,
  diffSegments,
  buildSnapshot,
  initialSnapshot,
  summarizeModelUsage,
  completedModelCalls,
  React,
  renderToStaticMarkup,
  settings,
  source,
  searchOutput,
  withFetch,
  withFetchImpl
} = createAgentTestEnv(import.meta.url);
const { restoreCanvasTool } = require("../lib/server/agent/experiences.ts");

function singleDirection(label, request = label) {
  return { invitation: label, directions: [{ id: "next", label, request }] };
}

test("experience cards bind actual sources, keep IDs and support partial CRUD and targeted reads", () => {
  const conversation = createConversation("owner", crypto.randomUUID(), "外地工作");
  const excerpt = "真实来源里的经历。".repeat(500);
  const { items: [{ ref }] } = registerSources(conversation.sources, { scope: "zhihu", hasMore: false, items: [{
    id: "first", title: "作者亲历", summary: excerpt, url: "https://example.com/person", author: "来源作者",
  }] });
  const card = { sourceRef: ref, title: "一段异地经历", summary: "来源摘要", relevance: "相似的异地条件",
    sections: [{ heading: "当时", text: "作者接受了外地工作。" }] };
  const groupTitle = "去了外地工作";
  const result = callExperienceTool("edit_canvas", conversation, { groups: [{ title: groupTitle, people: [card, { ...card, sourceRef: "invented" }] }] });
  assert.equal(result.added.length, 1);
  assert.equal(result.warnings.length, 1);
  assert.deepEqual(result.changes.filter(({ kind }) => !kind).map(({ operation, status, label }) => ({ operation, status, label })), [
    { operation: "add", status: "success", label: card.title }, { operation: "add", status: "skipped", label: card.title },
  ]);
  const id = result.added[0];
  const overview = callExperienceTool("read_canvas", conversation);
  assert.equal(overview.items[0].id, id);
  assert.equal(overview.items[0].sections, undefined);
  const full = callExperienceTool("read_canvas", conversation, { ids: [id, "missing"] });
  assert.equal(full.items[0].source.excerpt, excerpt.slice(0, 200) + "…（来源节选，全文以检索结果为准）");
  assert.equal(full.items[0].source.author, "来源作者");
  assert.deepEqual(full.missing, ["missing"]);
  const upsert = callExperienceTool("edit_canvas", conversation, { groups: [{ title: groupTitle, people: [{ ...card, title: "再次提交同一来源" }] }] });
  assert.equal(upsert.changes[0].operation, "update", "upserts report the actual action");
  assert.deepEqual(upsert.changes[0].fields, ["title"]);
  assert.equal(conversation.experiences.items.length, 1);
  assert.equal(conversation.experiences.items[0].id, id);
  callExperienceTool("edit_canvas", conversation, { update: [{ id, identity: "来源明确的背景" }] });
  assert.equal(conversation.experiences.items[0].identity, "来源明确的背景");
  assert.equal(conversation.experiences.items[0].summary, card.summary);
  const rebound = callExperienceTool("edit_canvas", conversation, { update: [{ id, sourceRef: "unretrieved" }] });
  assert.equal(rebound.warnings.length, 1);
  assert.equal(conversation.experiences.items[0].source.ref, ref, "edits cannot rebind an old story to a different source");
  const revision = conversation.experiences.revision;
  assert.throws(() => callExperienceTool("edit_canvas", conversation, { groups: [{ title: groupTitle, people: [card] }], remove: "bad" }), /remove/);
  assert.equal(conversation.experiences.revision, revision, "malformed batches cannot partly mutate before validation");
  const removal = callExperienceTool("edit_canvas", conversation, { remove: [id] });
  assert.deepEqual(removal.changes, [{ operation: "remove", status: "success", id, label: "再次提交同一来源" },
    { kind: "group", operation: "remove", status: "success", id: overview.groups[0].id, label: groupTitle }]);
  assert.equal(result.changes[1].label, card.title, "old receipts keep the name at the time of the action");
  assert.equal(conversation.experiences.items.length, 0);
  assert.equal(conversation.experiences.groups.length, 0);
  assert.ok(conversation.sources.has(ref), "removing a card keeps the retrieved source available");
});


test("an archived edit restores people, questions, experiments and row layouts", () => {
  const conversation = createConversation("owner", crypto.randomUUID(), "工作以后读研");
  const excerpt = "一位物流员工辞职跨考。另一位运营边工作边读非全。";
  const { items: [{ ref }] } = registerSources(conversation.sources, { scope: "zhihu", hasMore: false, items: [{
    id: "article", title: "工作后读研的两个人", summary: excerpt, url: "https://example.com/two-people",
  }] });
  const first = { sourceRef: ref, nickname: "阿野", title: "辞职跨考", summary: "物流员工辞职跨考。", relevance: "同样辞职读研。",
    sections: [{ heading: "经历", text: "一位物流员工辞职跨考。" }] };
  const second = { ...first, personRef: "非全日制运营", nickname: "阿栗", title: "在职读非全", summary: "运营边工作边读非全。",
    sections: [{ heading: "经历", text: "另一位运营边工作边读非全。" }] };
  const saved = restoreCanvasTool("edit_experiences", conversation, {
    groups: [{ title: "辞职跨考", people: [first] }, { title: "在职读非全", people: [second] }],
    questions: [{ id: "read", question: "读研想拿到什么？", type: "text" }],
    experiments: [{ id: "money", ref: "money", title: "读研账本",
      inputs: [{ id: "savings", kind: "range", label: "存款", min: 50_000, max: 800_000, step: 20_000, initial: 240_000 }],
      outputs: [{ id: "left", label: "余额", operation: "difference", values: ["savings", 200_000] }] }],
    layout: { rows: [{ columns: [["question:read"]] }, { columns: [["paths"]] }, { full: "experiment:money" }] },
  }, {});
  const { questions: [question], experiments: [experiment], groups, items } = conversation.experiences;
  assert.equal(saved.warnings, undefined);
  assert.equal(saved.added.length, 2);
  assert.deepEqual(saved.order, [`question:${question.id}`, ...groups.map(({ id }) => `path:${id}`), `experiment:${experiment.id}`]);
  assert.notEqual(question.id, "read");
  assert.notEqual(experiment.id, "money");
  assert.deepEqual(saved.changes.filter(({ kind }) => kind === "question" || kind === "experiment")
    .map(({ operation, status }) => [operation, status]), [["add", "success"], ["add", "success"]]);
  assert.deepEqual(items.map(({ source, nickname }) => [source.ref, nickname]), [[ref, "阿野"], [ref, "阿栗"]]);
  assert.equal(callExperienceTool("read_canvas", conversation).items[1].personRef, second.personRef);
  assert.equal(experiment.inputs[0].step, "any");
  assert.equal(experiment.inputs[0].initial, 240_000);
  assert.match(resolveCanvasAction(conversation.experiences,
    { type: "share_experiment", id: experiment.id, version: experiment.version, values: { savings: 800_000 } }).message, /余额：600,000/);
  assert.throws(() => resolveCanvasAction(conversation.experiences,
    { type: "share_experiment", id: experiment.id, version: experiment.version, values: { savings: 800_001 } }), /不在可选范围内/);

  const retried = restoreCanvasTool("edit_experiences", conversation, {
    groups: [{ id: groups[1].id, people: [second] }, { title: "重复归类", people: [first] }],
    questions: [{ id: crypto.randomUUID(), question: "过时的修改", type: "text" }],
  }, {});
  assert.deepEqual(retried.updated, [items[1].id]);
  assert.equal(retried.count, 2);
  assert.equal(retried.groupCount, 2);
  assert.equal(conversation.experiences.questions.length, 1);
  assert.match(retried.warnings[0], /阿野.*personRef/);
  assert.match(retried.warnings[1], /找不到该问题 ID/);
  const drafted = new CardDraftTracker();
  drafted.append(JSON.stringify({ groups: [{ title: "同篇材料", people: [first, second] }] }));
  const draftPaths = drafted.preview;
  assert.equal(draftPaths[0].people[1].personRef, second.personRef);
  const markup = renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "新探索", collection: { ...conversation.experiences, groups: [], items: [], order: [] }, running: true, snapshot: true, draftPaths,
  }));
  assert.equal([...markup.matchAll(/class="group-card-portrait"/g)].length, 2);
});


test("person labels and fact tags survive partial edits without overwriting the story or source", () => {
  const conversation = createConversation("owner", crypto.randomUUID(), "工作与关系");
  const { items: [{ ref }] } = registerSources(conversation.sources, { scope: "zhihu", hasMore: false, items: [{
    id: "person", title: "亲历来源", summary: "我去外地工作，每月回去见伴侣。", url: "https://example.com/card-tags", author: "原始作者昵称",
  }] });
  callExperienceTool("edit_canvas", conversation, { groups: [{ title: "去了外地，每月见面", people: [{ sourceRef: ref, title: "每个月往返的后来",
    personLabel: "为工作去外地的人", tags: ["每月见面", " 每月见面 ", "", "外地工作"],
    summary: "一段关于往返的经历。", relevance: "相同的工作安排。", sections: [{ heading: "当时", text: "当事人去了外地工作。" }],
  }] }] });
  const original = structuredClone(conversation.experiences.items[0]);
  assert.deepEqual(original.tags, ["每月见面", "外地工作"]);
  const outline = callExperienceTool("read_canvas", conversation);
  assert.equal(outline.items[0].personLabel, original.personLabel);
  assert.deepEqual(outline.items[0].tags, original.tags);
  callExperienceTool("edit_canvas", conversation, { update: [{ id: original.id, personLabel: "定期回去见面的人" }] });
  const edited = conversation.experiences.items[0];
  assert.equal(edited.personLabel, "定期回去见面的人");
  assert.deepEqual(edited.tags, original.tags);
  assert.equal(edited.title, original.title);
  assert.deepEqual(edited.source, original.source);
  const invalid = callExperienceTool("edit_canvas", conversation, { update: [{ id: original.id, tags: "擅自改成字符串" }] });
  assert.equal(invalid.warnings.length, 1);
  assert.deepEqual(conversation.experiences.items[0].tags, original.tags);
  callExperienceTool("edit_canvas", conversation, { update: [{ id: original.id, tags: [] }] });
  assert.deepEqual(conversation.experiences.items[0].tags, [], "explicitly clearing tags is supported");
});


test("reading nicknames and optional gender persist across edits, reads and source upserts", () => {
  const conversation = createConversation("owner", crypto.randomUUID(), "读取昵称");
  const { items: [{ ref }] } = registerSources(conversation.sources, { scope: "zhihu", hasMore: false, items: [{
    id: "nicknamed", title: "来源", summary: "当事人说自己是男性，每月往返两座城。", url: "https://example.com/nickname", author: "作者的原网名",
  }] });
  const card = { sourceRef: ref, title: "每月往返的经历", nickname: " 阿舟 ", personLabel: "每月往返两座城", gender: " male ",
    tags: [], summary: "当事人往返两地。", relevance: "相似处境。", sections: [{ heading: "当时", text: "当事人去了外地工作。" }] };
  const saved = callExperienceTool("edit_canvas", conversation, { groups: [{ title: "每月往返两座城", people: [card] }] });
  const id = saved.added[0];
  assert.equal(saved.changes[1].label, "阿舟");
  assert.equal(conversation.experiences.items[0].nickname, "阿舟");
  assert.equal(conversation.experiences.items[0].gender, "male");
  assert.equal(conversation.experiences.items[0].source.author, "作者的原网名");
  assert.match(canvasCheckpoint(conversation.experiences, conversation.title), /"nickname":"阿舟"/);
  const outline = callExperienceTool("read_canvas", conversation).items[0];
  assert.equal(outline.nickname, "阿舟");
  assert.ok(!("gender" in outline) && !("identity" in outline), "the outline stays navigation-only");
  callExperienceTool("edit_canvas", conversation, { update: [{ id, summary: "更新摘要。" }] });
  const { nickname: _nickname, gender: _gender, ...olderAdd } = card;
  callExperienceTool("edit_canvas", conversation, { groups: [{ id: outline.groupId, people: [olderAdd] }] });
  assert.equal(conversation.experiences.items[0].nickname, "阿舟", "upserts without presentation fields preserve the saved name");
  assert.equal(conversation.experiences.items[0].gender, "male");
  for (const gender of [null, "", "unknown", "不清楚", "不知道", "unexpected", {}, 0]) {
    const result = callExperienceTool("edit_canvas", conversation, { update: [{ id, gender }] });
    assert.equal(result.warnings, undefined, "an optional avatar hint must not reject an otherwise valid edit");
    assert.equal(conversation.experiences.items[0].gender, "unknown");
    assert.equal(conversation.experiences.items[0].nickname, "阿舟");
  }
  callExperienceTool("edit_canvas", conversation, { update: [{ id, gender: "FEMALE", nickname: "小禾" }] });
  const read = callExperienceTool("read_canvas", conversation, { ids: [id] }).items[0];
  assert.equal(read.gender, "female");
  assert.equal(read.nickname, "小禾");
  assert.equal(read.source.author, "作者的原网名");
  const removed = callExperienceTool("edit_canvas", conversation, { remove: [id] });
  assert.equal(removed.changes[0].label, "小禾");
  assert.equal(saved.changes[1].label, "阿舟", "renaming does not rewrite earlier receipts");
});


test("experience avatars are stable clay illustrations keyed by source and person", () => {
  const source = "source-one";
  const older = experienceAvatar(source);
  assert.match(older, /^\/pathlab\/group-chat\/avatars\/\w+\.webp$/);
  assert.equal(older, experienceAvatar(source, ""));
  const people = ["同行甲", "同行乙", "同学", "答主"].map((personRef) => experienceAvatar(source, personRef));
  assert.ok(new Set(people).size > 1);
  assert.equal(people[0], experienceAvatar(source, "同行甲"));
});


test("category cards include title, count, portraits and at most two person clues", () => {
  const base = { id: "person", groupId: "group", title: "详情里的经历标题", identity: "已知背景", summary: "保存的摘要。", relevance: "相关性。",
    sections: [{ heading: "当时", text: "来源材料。" }], source: { ref: "saved-source", author: "突兀的原始昵称", title: "来源", url: "https://example.com/saved", excerpt: "摘录" } };
  const collection = { query: "问题", revision: 2,
    groups: [{ id: "group", title: "去了外地，但每周见面" }], order: ["path:group"],
    items: [
      { ...base, nickname: "小禾", personLabel: "靠请假凑见面", gender: "female", tags: ["280 公里", "休息日错开"] },
      { ...base, id: "older", title: "只能周末往返" },
      { ...base, id: "third", nickname: "阿远", personLabel: "搬家后改坐高铁" },
    ] };
  const render = (collection) => renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "外地工作与两城生活", collection, running: false, failed: false,
  }));
  const current = render(collection);
  assert.match(current, /<h1[^>]*>外地工作与两城生活<\/h1>/);
  assert.match(current, /class="canvas-query-toggle"[^>]* aria-expanded="false"[^>]*>.*从你的问题出发<\/button>/);
  assert.match(current, /class="disclosure-panel people-query"[^>]* aria-hidden="true"[^>]*>.*<p>问题<\/p>/);
  assert.match(current, /aria-label="去了外地，但每周见面，3 位"/);
  assert.match(current, /class="group-card-count">3 位/);
  const portraits = current.match(/<img(?=[^>]* class="group-card-portrait")[^>]*>/g) ?? [];
  assert.equal(portraits.length, 3);
  assert.ok(portraits.some((portrait) => portrait.includes(`src="${experienceAvatar("saved-source")}"`) &&
    portrait.includes('alt=""') && portrait.includes('aria-hidden="true"')));
  assert.equal([...current.matchAll(/class="group-card-preview-row"/g)].length, 2);
  assert.match(current, /class="group-card-preview-row"><strong>小禾<\/strong><span>靠请假凑见面<\/span>/);
  assert.match(current, /class="group-card-preview-row"><span>只能周末往返<\/span>/);
  assert.match(current, /aria-describedby="([^"]+)".*id="\1" hidden="">小禾，靠请假凑见面。只能周末往返<\/span>/);
  assert.match(current, /class="group-card-link">Ta们走过的路/);
  assert.match(render({ ...collection, items: collection.items.slice(0, 1) }), /class="group-card-link">Ta走过的路/);
  assert.doesNotMatch(current, /person-postcard|阿远|280 公里|突兀的原始昵称|详情里的经历标题/);

  const mixed = render({ ...collection, questions: [{ id: "care", question: "多久回一次家？", type: "text", version: 1 }],
    order: ["path:group", "question:care"] });
  assert.doesNotMatch(current + mixed, /他们走过的路|canvas-section-break/);
  assert.ok(mixed.indexOf('id="category-group"') < mixed.indexOf('id="canvas-question-care"'));
});

test("person cards reject registered web results even when they have a firsthand excerpt", () => {
  const conversation = createConversation("owner", crypto.randomUUID(), "外地工作");
  const [item] = registerSources(conversation.sources, { scope: "web", hasMore: false, items: [{
    title: "两个人轮流奔波", summary: "我去外地工作，每月回去见伴侣。", url: "https://example.com/web-person",
  }] }).items;
  const card = { sourceRef: item.ref, title: item.title, summary: item.summary, relevance: "同样异地工作。",
    nickname: "小舟", personLabel: "每月往返两地", tags: [], sections: [{ heading: "当时", text: item.summary }] };
  const result = callExperienceTool("edit_canvas", conversation, { groups: [{ title: "外地工作", people: [card] }] });
  assert.deepEqual(result.added, []);
  assert.match(result.warnings.join("\n"), /人物卡必须引用实际检索到、含来源材料的知乎 ref/);
  assert.deepEqual(conversation.experiences.items, []);
});

test("role sections pair only the same source person and retain stage-specific details", () => {
  const conversation = createConversation("owner", crypto.randomUUID(), "学高数时卡住");
  const { items: [{ ref: sourceRef }] } = registerSources(conversation.sources, { scope: "zhihu", hasMore: false, items: [{
    id: "calculus", title: "高数补课的经过", summary: "阿禾起初照抄例题，后来把错题按卡点归类。材料也记了同学的情况。",
    url: "https://example.com/calculus",
  }] });
  const mirror = { sourceRef, nickname: "阿禾", title: "只会照抄例题", gender: "female", personLabel: "换题就卡住",
    summary: "直到题目换一种问法，才发现自己只记住了步骤。", relevance: "同样卡在变式。",
    sections: [{ heading: "当时", text: "试过多抄几遍例题。" }] };
  const solution = { ...mirror, nickname: "另一昵称", gender: "male", title: "把错题按卡点归类",
    summary: "每次把卡住的一步写在题目旁。", sections: [{ heading: "转折", text: "按卡点整理错题。" }] };
  const other = { ...mirror, personRef: "同学", nickname: "小松", title: "从作业找练习", gender: "unknown" };
  const groups = [
    { role: "mirror", title: "做变式时卡住", ref: "early", people: [mirror] },
    { role: "solution", title: "从卡点找做法", ref: "later", people: [solution, other] },
    { title: "常规路径", people: [mirror] },
  ];
  const args = { groups, layout: { after: null, place: [
    { section: "先看看和你处境相似的人" }, "path:early",
    { section: "再看看从这里走出来的人是怎么做的" }, "path:later",
  ] } };
  const saved = callExperienceTool("edit_canvas", conversation, args);
  assert.equal(saved.warnings, undefined);
  assert.equal(saved.layoutHint, undefined);
  const collection = conversation.experiences;
  const [early, later, general] = collection.groups;
  const [before, after, unpaired, common] = collection.items;
  assert.deepEqual(collection.groups.map(({ role }) => role), ["mirror", "solution", undefined]);
  assert.equal(after.nickname, before.nickname);
  assert.equal(after.gender, before.gender);
  assert.notEqual(after.id, before.id);
  assert.deepEqual(after.sections, solution.sections);
  assert.deepEqual(callExperienceTool("read_canvas", conversation).groups, [early, later, general]);
  assert.deepEqual(collection.order.map((entry) => entry.section ?? entry), [
    "先看看和你处境相似的人", `path:${early.id}`, "再看看从这里走出来的人是怎么做的", `path:${later.id}`, `path:${general.id}`,
  ]);

  const render = (view = {}, content = collection, draftPaths) => renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "关于高数", collection: content, snapshot: true, draftPaths, shared: true,
    navigation: { view, onChange() {} },
  }));
  const overview = render();
  assert.match(overview, /class="canvas-section-break" data-role="mirror">先看看和你处境相似的人/);
  const divider = '<hr class="canvas-section-break"/>';
  assert.ok(!overview.includes(divider), "titled sections already separate the rows");
  const earlyRef = `path:${early.id}`, laterRef = `path:${later.id}`, generalRef = `path:${general.id}`;
  const unsectioned = { ...collection, order: [earlyRef, generalRef, laterRef] };
  assert.match(render({}, unsectioned), new RegExp(`category-${early.id}".*category-${general.id}".*${divider}.*category-${later.id}"`));
  assert.equal(render({}, { ...unsectioned, order: [earlyRef, generalRef, { id: "break", section: "" }, laterRef] })
    .split(divider).length, 2, "an existing divider is sufficient");
  assert.match(overview, /class="group-card-link">看看Ta经历过什么/);
  assert.match(overview, /class="group-card-link">Ta们是怎么走出来的/);
  assert.match(overview, /class="group-card-link">Ta走过的路/);
  assert.match(render({ groupId: early.id }), /class="person-cross-note">后来走出来了/);
  assert.match(render({ groupId: later.id }), /class="person-cross-note">有早期处境/);
  const beforeDetail = render({ groupId: early.id, personId: before.id });
  assert.match(beforeDetail, /class="letter-pair" data-role="mirror"[^>]*>.*class="letter-pair-kicker"[^>]*>.*后来的经历.*class="letter-pair-link">继续读.*把错题按卡点归类/);
  assert.doesNotMatch(beforeDetail, /letter-pair-end/);
  const afterDetail = render({ groupId: later.id, personId: after.id });
  assert.match(afterDetail, /class="letter-role-kicker">后来的经历/);
  assert.match(afterDetail, /class="letter-pair" data-role="solution"[^>]*>.*class="letter-pair-kicker"[^>]*>.*当时的经历.*class="letter-pair-link">回看.*只会照抄例题/);
  assert.doesNotMatch(afterDetail, /letter-pair-end/);
  assert.doesNotMatch(render({ groupId: later.id, personId: unpaired.id }), /letter-pair/);
  assert.doesNotMatch(render({ groupId: general.id, personId: common.id }), /letter-pair/);
  const singleSolution = { ...collection, items: collection.items.filter(({ id }) => id !== unpaired.id) };
  assert.match(render({}, singleSolution), /class="group-card-link">Ta是怎么走出来的/);
  const multipleMirrors = { ...collection, items: [...collection.items, { ...unpaired, id: "other-mirror", groupId: early.id }] };
  assert.match(render({}, multipleMirrors), /class="group-card-link">看看Ta们经历过什么/);

  const tracker = new CardDraftTracker();
  tracker.append(JSON.stringify(args));
  assert.deepEqual(tracker.preview.map(({ role }) => role), ["mirror", "solution", undefined]);
  const empty = { ...collection, groups: [], items: [], order: [] };
  const draft = render({}, empty, tracker.preview);
  assert.match(draft, /data-role="mirror"[^>]*data-draft-entry="true"/);
  assert.match(draft, /data-role="solution"[^>]*data-draft-entry="true"/);
  assert.match(draft, new RegExp(`data-role="mirror".*${divider}.*data-role="solution"`));
  assert.equal(draft.match(/class="group-card-portrait"/g).length, 4);
  const samePersonAvatar = experienceAvatar(sourceRef);
  const draftAvatars = [...draft.matchAll(/<img(?=[^>]* class="group-card-portrait")[^>]* src="([^"]+)"/g)]
    .map((match) => match[1]);
  assert.deepEqual(draftAvatars, [samePersonAvatar, samePersonAvatar, experienceAvatar(sourceRef, "同学"), samePersonAvatar]);
  const earlySaved = { ...empty, groups: [early], items: [before], order: [`path:${early.id}`] };
  assert.equal(render({}, earlySaved, tracker.preview).match(/class="group-card-portrait"/g).length, 4);
  assert.match(render({}, earlySaved, tracker.preview), new RegExp(`data-role="mirror".*${divider}.*data-role="solution"`));
  const laterSaved = { ...empty, groups: [later], items: [after], order: [laterRef] };
  assert.match(render({}, laterSaved, tracker.preview), new RegExp(`data-role="solution".*${divider}.*data-role="mirror"`));

  const rejected = callExperienceTool("edit_canvas", conversation, {
    groups: [
      { role: "mirror", title: "重复处境", people: [mirror] },
      { role: "general", title: "重复常规路径", people: [mirror] },
      { role: "invalid", title: "无效角色", people: [mirror] },
    ],
    update: [{ id: after.id, groupId: early.id }],
  });
  assert.equal(rejected.added.length, 0);
  assert.equal(rejected.warnings.length, 4);
  assert.deepEqual(conversation.experiences.items, [before, after, unpaired, common]);
  const updated = callExperienceTool("edit_canvas", conversation, { update: [{ id: after.id, nickname: "小禾", gender: "unknown" }] });
  assert.deepEqual(updated.changes.map(({ id, fields }) => [id, fields]), [
    [after.id, ["nickname", "gender"]], [before.id, ["nickname", "gender"]],
  ]);
  const retried = callExperienceTool("edit_canvas", conversation, { groups: [{ id: later.id, people: [solution] }] });
  assert.equal(retried.changes[0].id, after.id);
  assert.equal(conversation.experiences.items.find(({ id }) => id === after.id).nickname, "小禾");
  callExperienceTool("edit_canvas", conversation, { remove: [early.id] });
  assert.equal(conversation.experiences.order[0].section, "再看看从这里走出来的人是怎么做的");
  assert.doesNotMatch(render({ groupId: later.id, personId: after.id }), /letter-pair/);
});

test("two experience layers repair missing or mixed sections without blocking atomic writes", () => {
  const conversation = createConversation("owner", crypto.randomUUID(), "学高数时卡住");
  const { items: [{ ref: sourceRef }] } = registerSources(conversation.sources, { scope: "zhihu", hasMore: false, items: [{
    id: "calculus", title: "高数补课的经过", summary: "阿禾一开始照抄例题，后来把错题按卡点归类。同学试过从作业找练习。",
    url: "https://example.com/calculus",
  }] });
  const edit = (input) => callExperienceTool("edit_canvas", conversation, input);
  const person = { sourceRef, nickname: "阿禾", title: "只会照抄例题", personLabel: "换题就卡住",
    summary: "直到题目换一种问法，才发现自己只记住了步骤。", relevance: "同样卡在变式。",
    sections: [{ heading: "当时", text: "试过多抄几遍例题。" }] };
  const mirror = { role: "mirror", title: "换题就卡住", ref: "early", people: [person] };
  const solution = { role: "solution", title: "从卡点找做法", ref: "later", people: [{ ...person, title: "把错题按卡点归类" }] };
  const extraMirror = { role: "mirror", title: "作业和例题对不上", ref: "homework",
    people: [{ ...person, personRef: "同学", nickname: "小松" }] };
  const legacy = { title: "其他路线", people: [person] };
  const defaultMirror = "先看看处境相似的人", defaultSolution = "再看看走出来的人是怎么做的";
  const customMirror = "换个问法就卡住时", customSolution = "错题后来怎么改";
  const labels = (order) => order.map((entry) => entry.section ?? entry);

  const starter = edit({ groups: [legacy], notes: [{ title: "每周时间", content: "先看看一周有多少时间。" }] });
  assert.equal(starter.layoutHint, undefined);
  const collection = conversation.experiences;
  const original = structuredClone(collection);
  const input = { groups: [solution, mirror, extraMirror] };
  const preview = edit({ ...input, writeMode: "preview" });
  assert.equal(preview.valid, true);
  assert.match(preview.layoutHint, /自动.*分段/);
  assert.equal(preview.warnings, undefined);
  assert.deepEqual(collection, original);

  const saved = edit({ ...input, writeMode: "atomic" });
  const [later, early, homework] = collection.groups.slice(1).map(({ id }) => `path:${id}`);
  assert.equal(saved.added.length, 3);
  assert.equal(saved.warnings, undefined);
  assert.match(saved.layoutHint, /layout\.place/);
  assert.deepEqual(labels(saved.order), [...original.order, defaultMirror, early, homework, defaultSolution, later]);
  assert.deepEqual(saved.order, collection.order);
  assert.deepEqual(saved.changes.filter(({ kind }) => kind === "section").map(({ label }) => label), [defaultMirror, defaultSolution]);
  assert.equal(saved.revision, original.revision + 1);

  const [general, note] = original.order;
  const [oldMirror, oldSolution] = collection.order.filter((entry) => typeof entry === "object");
  const reordered = edit({
    writeMode: "atomic",
    remove: [oldMirror.id, oldSolution.id],
    notes: [{ ref: "next", title: "下一步练法", content: "先按题型归类。" }],
    layout: { after: null, place: [note, { section: "换题前的前提" }, general, later,
      "note:next", { section: customMirror }, homework, early] },
  });
  const nextNote = `note:${collection.notes[1].id}`;
  assert.equal(reordered.warnings, undefined);
  assert.match(reordered.layoutHint, /自动.*分段/);
  assert.deepEqual(labels(reordered.order), [note, "换题前的前提", general, customMirror, homework, early, defaultSolution, later, nextNote]);

  const repaired = edit({ writeMode: "atomic", layout: { after: early, place: [{ section: customSolution }, later] } });
  assert.equal(repaired.layoutHint, undefined);
  assert.deepEqual(labels(repaired.order), [note, "换题前的前提", general, customMirror, homework, early, customSolution, later, nextNote]);
  assert.equal(repaired.order[3].id, reordered.order[3].id);

  const stableOrder = structuredClone(collection.order);
  assert.equal(edit({}).layoutHint, undefined);
  assert.equal(collection.revision, repaired.revision);
  assert.deepEqual(collection.order, stableOrder);
  const invalid = edit({ writeMode: "atomic", layout: { place: ["path:missing", later] } });
  assert.equal(invalid.outcome, "rejected");
  assert.match(invalid.warnings[0], /path:missing/);
  assert.deepEqual(collection.order, stableOrder);

  for (const group of [mirror, solution, legacy]) {
    const single = createConversation("owner", crypto.randomUUID(), "怎样调整练习？");
    single.sources = conversation.sources;
    const written = callExperienceTool("edit_canvas", single, { groups: [group] });
    assert.equal(written.layoutHint, undefined);
    assert.deepEqual(single.experiences.order, [`path:${single.experiences.groups[0].id}`]);
  }
  const blankHeading = createConversation("owner", crypto.randomUUID(), "怎样调整练习？");
  blankHeading.sources = conversation.sources;
  const withBlank = callExperienceTool("edit_canvas", blankHeading, {
    groups: [mirror, solution], writeMode: "atomic",
    layout: { after: null, place: [{ section: "" }, "path:early", { section: customSolution }, "path:later"] },
  });
  assert.equal(withBlank.warnings, undefined);
  assert.match(withBlank.layoutHint, /自动.*分段/);
  assert.deepEqual(labels(withBlank.order).filter((entry) => !entry.startsWith("path:")), [defaultMirror, customSolution]);

  const followUpPerson = { ...person, personRef: "同组另一位同学", nickname: "小陆" };
  const followUp = edit({ writeMode: "atomic", groups: [
    { ...solution, title: "先按题型归类", people: [followUpPerson] },
    { ...mirror, title: "分不清出题条件", people: [followUpPerson] },
  ], notes: [{ title: "每天留点时间", content: "先试十分钟，再看效果。" }] });
  const [followUpSolution, followUpMirror] = collection.groups.slice(-2).map(({ id }) => `path:${id}`);
  const finalNote = `note:${collection.notes.at(-1).id}`;
  assert.deepEqual(followUp.order.slice(0, stableOrder.length), stableOrder);
  assert.deepEqual(labels(followUp.order.slice(stableOrder.length)),
    [defaultMirror, followUpMirror, defaultSolution, followUpSolution, finalNote]);
  const previousDelivery = structuredClone(collection.order);
  const lastEdit = edit({ thoughts: [{ title: "先试一小步", intro: "试着只做一道变式题。" }] });
  assert.equal(lastEdit.layoutHint, undefined);
  assert.deepEqual(collection.order, [...previousDelivery, `thought:${collection.thoughts[0].id}`]);
});

test("a drafting person hovers until the whole object closes and seeking shows the settled avatar", () => {
  const collection = { query: "问题", revision: 0, groups: [], items: [], order: [] };
  const render = (complete, snapshot, queued = []) => renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "工作几年再读研", collection, running: true, snapshot,
    draftPaths: [{ index: 0, title: "工作几年再读研", people: [{ index: 0, sourceRef: "source", nickname: "阿禾", complete }, ...queued] }],
  }));
  assert.match(render(false), /class="group-draft-paper-body"><img[^>]*>.*阿禾/);
  assert.doesNotMatch(render(false), /data-filing|class="group-card-portrait"|正在写/);
  assert.match(render(true), /class="group-draft-paper-body" data-filing="true"/);
  assert.doesNotMatch(render(true), /class="group-card-portrait"/);
  assert.match(render(true, true), /class="group-card-portrait"/);
  assert.doesNotMatch(render(true, true), /group-draft-pocket/);
  const queued = [{ index: 1, sourceRef: "second", nickname: "小舟", complete: false }];
  assert.doesNotMatch(render(true, false, queued), /小舟/, "the next sheet waits until the first has filed");
  assert.match(render(true, true, queued), /class="group-draft-paper" data-slot="1">.*小舟/);
});


test("card edits show named actions and confirmed outcomes instead of raw JSON", () => {
  const call = { kind: "tool", id: "edit", modelId: "model", callId: "tool-call", name: "edit_canvas",
    input: { remove: ["saved-card"] } };
  const render = (updates, ended = true) => renderToStaticMarkup(React.createElement(InlineCall, { call: { ...call, ...updates }, ended }));
  const completed = render({ durationMs: 3, output: { added: ["new-card"], updated: ["edited-card"], removed: ["saved-card"], count: 2, changes: [
    { operation: "add", status: "success", label: "新婚后去外地的人", id: "new-card" },
    { operation: "update", status: "success", label: "重新安排见面的人", id: "edited-card", fields: ["personLabel", "tags"] },
    { operation: "remove", status: "success", label: "为伴侣留下的人", id: "saved-card" },
    { operation: "add", status: "skipped", label: "没有来源的人", message: "缺少实际检索来源" },
  ] } });
  assert.match(completed, /class="disclosure-toggle inline-call-row" aria-expanded="false"/);
  for (const value of ["新建 1 张", "修改 1 张", "删除 1 张", "新婚后去外地的人", "重新安排见面的人", "为伴侣留下的人", "成功", "未成功", "已更新：处境说明、标签", "缺少实际检索来源"]) assert.ok(completed.includes(value), value);
  assert.doesNotMatch(completed, /<pre>|调用参数|工具返回|saved-card|edited-card|new-card/);
  assert.match(render({}, false), /处理中/);
  assert.match(render({}), /未确认/);
  const failed = render({ durationMs: 2, error: { code: "invalid_input", message: "参数需要是数组" } });
  assert.match(failed, /class="disclosure-panel" data-open="false"/);
  assert.match(failed, /参数需要是数组/);
  assert.match(failed, /未成功/);
  assert.doesNotMatch(failed, /invalid_input|<pre>/);
  const legacy = render({ durationMs: 3, output: { added: [], updated: [], removed: ["saved-card"], count: 0, warnings: ["remove：找不到指定卡片，其他操作已保留。"] } });
  assert.match(legacy, /删除 1 张/);
  assert.match(legacy, /找不到指定卡片/);
  assert.doesNotMatch(legacy, /saved-card|<pre>/);
});

test("notes use stable IDs and versions across previews, edits, layout and targeted reads", () => {
  const conversation = createConversation("owner", "notes", "安排复习");
  const { experiences } = conversation;
  const edit = (input) => callExperienceTool("edit_canvas", conversation, input);
  const read = (input) => callExperienceTool("read_canvas", conversation, input);
  const content = "## 今日安排\n\n先做一份往年卷。  \n然后归类错题。\n";
  const noteEdit = { ref: "schedule", title: "复习表", content };
  edit({ continuations: [singleDirection("要不要看看练题顺序？", "列出练题顺序。")] });
  const [pending] = experiences.continuations;
  const before = structuredClone(experiences);
  const input = { notes: [noteEdit], layout: { after: null, place: ["note:schedule"] } };
  const preview = edit({ ...input, writeMode: "preview" });
  assert.equal(preview.outcome, "preview");
  assert.equal(preview.valid, true);
  assert.deepEqual(preview.checks[0], { kind: "note", operation: "add", status: "valid", label: "复习表" });
  const rejected = edit({ ...input, writeMode: "atomic", notes: [noteEdit, { title: "缺正文" }, { id: "fake", ...noteEdit }] });
  assert.equal(rejected.outcome, "rejected");
  assert.match(rejected.warnings[0], /notes\[1\]\.content/);
  assert.match(rejected.warnings[1], /notes\[2\]\.id/);
  assert.deepEqual(experiences, before);

  const saved = edit({ ...input, writeMode: "atomic" });
  const [{ id, version }] = experiences.notes;
  assert.equal(saved.noteCount, 1);
  const note = { id, version, title: "复习表", content };
  assert.equal(version, 1);
  assert.deepEqual(experiences.notes, [note]);
  assert.deepEqual(saved.order, [`note:${id}`, `continuation:${pending.id}`]);
  const title = "复习表（周末版）";
  const renamed = edit({ notes: [{ id, title }] });
  assert.deepEqual(renamed.changes, [{ kind: "note", operation: "update", status: "success", id, label: title, fields: ["title"] }]);
  assert.deepEqual(read({ ids: [id] }).notes, [{ ...note, title, version: 2 }]);
  const revised = { ...note, title, content: "只做三道积分题。", version: 3 };
  const changed = edit({ notes: [{ id, content: revised.content }] });
  assert.deepEqual(changed.changes[0].fields, ["content"]);
  assert.deepEqual(experiences.order, saved.order);
  assert.deepEqual(experiences.continuations, [pending]);
  const unchanged = edit({ notes: [{ id, title }] });
  assert.equal(unchanged.revision, changed.revision);
  assert.deepEqual(unchanged.changes[0].fields, []);
  const indexEntry = { id, title, version: 3 };
  assert.deepEqual(read().notes, [indexEntry]);
  assert.deepEqual(JSON.parse(canvasCheckpoint(experiences, "").split("\n")[1]).notes, [indexEntry]);
  assert.deepEqual(read({ ids: [id, "missing"] }), { revision: changed.revision, items: [], notes: [revised], missing: ["missing"] });

  const removal = edit({ remove: [id], writeMode: "atomic" });
  assert.equal(removal.noteCount, 0);
  assert.deepEqual(removal.changes, [{ kind: "note", operation: "remove", status: "success", id, label: title }]);
  assert.deepEqual(experiences.order, [`continuation:${pending.id}`]);
  assert.deepEqual(read({ ids: [id] }).missing, [id]);
});

test("notes render safe Markdown and support favorites", () => {
  const { favoriteTargetPattern } = require("../lib/favorites.ts");
  const { AssistantMessage } = require("../components/workbench/conversation-body.tsx");
  const { hasExperienceCards } = require("../lib/experiences.ts");
  const conversation = createConversation("owner", "notes-ui", "安排复习");
  const collection = conversation.experiences;
  callExperienceTool("edit_canvas", conversation, { notes: [{
    title: "复习表",
    content: [
      "## 本周安排", "", "| 时间 | 做法 |", "| --- | --- |", "| 周末 | **重做错题** |", "",
      "[参考](https://example.com/ref) [不安全](javascript:alert%281%29) [内页](/admin) [带凭证](https://user@example.com)", "",
      "![外链图片](https://example.com/photo.png)", "", '<img src="https://example.com/raw.png" onerror="alert(1)">',
    ].join("\n"),
  }] });
  const [note] = collection.notes;
  const target = `note:${note.id}`;
  assert.ok(hasExperienceCards(collection));
  assert.ok(favoriteTargetPattern.test(target));
  assert.equal(favoriteTargetPattern.test("note:"), false);
  assert.equal(favoriteTargetPattern.test("notes:another"), false);
  const render = (saved, version = 1, shared = false) => renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "新探索", collection: { ...collection, notes: [{ ...note, version }] }, shared,
    favorites: shared ? undefined : { saved: new Set(saved ? [target] : []), onSave() {} },
  }));
  const { noteScrollState } = require("../components/experiences/experience-note.tsx");
  assert.deepEqual(noteScrollState({ scrollHeight: 240, scrollTop: 0, clientHeight: 240 }), { overflows: false, atBottom: false });
  assert.deepEqual(noteScrollState({ scrollHeight: 241, scrollTop: 0, clientHeight: 240 }), { overflows: false, atBottom: false });
  assert.deepEqual(noteScrollState({ scrollHeight: 800, scrollTop: 0, clientHeight: 400 }), { overflows: true, atBottom: false });
  assert.deepEqual(noteScrollState({ scrollHeight: 800, scrollTop: 398, clientHeight: 400 }), { overflows: true, atBottom: true });

  const markup = render(false);
  assert.ok(markup.includes(`data-favorite-quote="${target}"`));
  assert.doesNotMatch(markup, /data-expanded=/);
  assert.match(markup, /class="note-body".*class="note-scroll".*class="note-markdown"/);
  assert.match(markup, /class="note-head".*收藏整理/);
  assert.match(markup, /class="note-table"><table><thead><tr><th>时间<\/th><th>做法<\/th>.*<td><strong>重做错题<\/strong><\/td>/);
  assert.doesNotMatch(markup, /已更新/);
  assert.match(render(true, 2), /已更新.*aria-pressed="true".*已收藏/);
  assert.doesNotMatch(render(false, 1, true), /data-favorite-|收藏整理/);
  const reply = renderToStaticMarkup(React.createElement(AssistantMessage, { text: note.content }));
  for (const html of [markup.slice(markup.indexOf("<article")), reply]) {
    assert.match(html, /<a href="https:\/\/example\.com\/ref" target="_blank" rel="noreferrer">参考<\/a>/);
    assert.doesNotMatch(html, /<img|href="(?:javascript:|\/admin|https:\/\/user@)/);
    assert.match(html, /不安全 内页 带凭证/);
  }
});

test("收藏经历使用工作室信笺，并在原卡已修改或离线时读取快照", () => {
  const { FavoriteReader } = require("../components/favorites/favorite-reader.tsx");
  const { favoriteExperienceBody } = require("../lib/favorites.ts");
  const original = {
    title: "三十多岁才想找天赋",
    nickname: "阿砚",
    personLabel: "在舒适区里找天赋",
    summary: "三十多岁工作变得重复，提不起劲。".repeat(160),
    relevance: "她尝试了每周留五小时给好奇心。",
    sections: [
      { heading: "卡住的地方", text: "工作变得重复，收入也没多大变化。".repeat(50) },
      { heading: "先拆掉那个说法", text: "从**完全没用但好奇**的事开始。" },
    ],
  };
  const entry = {
    id: "favorite", kind: "person", conversationId: "exploration", target: "person:card", createdAt: 1,
    title: original.title, exploration: "一定要找到热爱的事吗", text: original.summary.slice(0, 2400),
    body: favoriteExperienceBody(original), attribution: "作者 · 原文标题",
  };
  const render = (card) => renderToStaticMarkup(React.createElement(FavoriteReader, {
    entry, original: card, headingRef: React.createRef(), onBack() {}, onRemove() {},
  }));

  const matching = render(original);
  assert.match(matching, /返回列表.*revisit-reader-letter.*revisit-preview-head.*阿砚.*已收藏/);
  assert.match(matching, /在舒适区里找天赋.*为什么找到这段经历/);
  for (const markup of [matching, render(undefined), render({ ...original, summary: "更新后的摘要" })]) {
    assert.ok(markup.includes(original.summary));
    assert.doesNotMatch(markup, /更新后的摘要/);
    assert.match(markup, /经历脉络.*01.*卡住的地方.*02.*先拆掉那个说法/);
    assert.match(markup, /<strong>完全没用但好奇<\/strong>/);
    assert.match(markup, /aria-pressed="true" aria-label="取消收藏"/);
  }
  assert.doesNotMatch(render(undefined), /为什么找到这段经历/);
});

test("非标准经历快照保留原 Markdown 的代码块", () => {
  const { readFavoriteExperience } = require("../lib/favorites.ts");
  const body = "摘要\n\n## 正文\n\n```text\n\n## 示意\n\n文字\n```";
  const reading = readFavoriteExperience({ title: "经历", text: "摘要", body });
  assert.deepEqual(reading.sections, []);
  assert.equal(reading.markdown, body);
});

test("SafeMarkdown parses CJK punctuation emphasis without inserting hidden characters", () => {
  const { SafeMarkdown } = require("../components/ui/markdown.tsx");
  const { AssistantMessage } = require("../components/workbench/conversation-body.tsx");
  const sample = [
    "**第一周不碰证明题，只练计算主线。**这三块",
    "**最后一周不学新东西，**只做错题和公式表。",
    "做了**「先定范围再读全书」**的路子，用**React(19)**开发",
    "2 * 3 * 4 和 `**源码。**这` 和 \\*\\*转义。\\*\\*这",
    "| 做法 |\n| --- |\n| **方案A。**适合你 |",
  ].join("\n\n");
  for (const html of [
    renderToStaticMarkup(React.createElement(SafeMarkdown, { text: sample, tableClass: "note-table" })),
    renderToStaticMarkup(React.createElement(AssistantMessage, { text: sample })),
  ]) {
    assert.ok(!html.includes("\u200B"));
    assert.match(html, /<strong>第一周不碰证明题，只练计算主线。<\/strong>这三块/);
    assert.match(html, /<strong>最后一周不学新东西，<\/strong>只做错题和公式表。/);
    assert.match(html, /做了<strong>「先定范围再读全书」<\/strong>的路子，用<strong>React\(19\)<\/strong>开发/);
    assert.match(html, /2 \* 3 \* 4 和 <code>\*\*源码。\*\*这<\/code> 和 \*\*转义。\*\*这/);
    assert.match(html, /<td><strong>方案A。<\/strong>适合你<\/td>/);
  }
});

test("note drafts report their current Markdown field and completed count", () => {
  const tracker = new CardDraftTracker();
  const progress = tracker.append('{"notes":[{"title":"复习表","content":"## 安排');
  assert.deepEqual([progress.operation, progress.note, progress.noteField, progress.notes], ["notes", 1, "content", undefined]);
  assert.equal(modelDraftActivity({ 0: { kind: "cards", progress } }), "正在写参考文档");
  const completed = tracker.append('"}]}');
  assert.equal(completed.notes, 1);
  assert.match(renderToStaticMarkup(React.createElement(ModelDraftRows, {
    drafts: { 0: { kind: "cards", progress: { ...progress, notes: 1 } } },
  })), /正在写参考文档正文.*已写完 1 份参考文档草稿/);
});


test("archived question edits keep saved order and current layouts can anchor on them", () => {
  const conversation = createConversation("owner", "layout", "怎么调整一周的安排？");
  const archivedEdit = (fields) => restoreCanvasTool("edit_canvas", conversation, fields, {});
  const saved = archivedEdit({
    questions: [
      { ref: "one", question: "周六能留几个小时？", type: "text" },
      { ref: "two", question: "周日需要往返吗？", type: "text" },
      { question: "工作日也能调整吗？", type: "text" },
    ],
    layout: { after: "question:one", place: [{ section: "接下来看看周日" }, "question:two"] },
  });
  const [first, second, spare] = conversation.experiences.questions;
  const [firstRef, secondRef, spareRef] = [first, second, spare].map(({ id }) => `question:${id}`);
  const section = saved.order[1];
  assert.deepEqual(saved.order, [firstRef, { id: section.id, section: "接下来看看周日" }, secondRef, spareRef]);
  assert.equal(saved.changes.find(({ kind }) => kind === "section").id, section.id);
  const markup = renderToStaticMarkup(React.createElement(ExperienceGallery, { title: "新探索", collection: conversation.experiences }));
  for (const question of [first, second, spare]) {
    assert.equal(markup.split(`id="canvas-question-${question.id}"`).length, 2, "every card renders exactly once");
  }
  const heading = '<h2 class="canvas-section-break">接下来看看周日</h2>';
  assert.ok(markup.indexOf(`id="canvas-question-${first.id}"`) < markup.indexOf(heading));
  assert.ok(markup.indexOf(heading) < markup.indexOf(`id="canvas-question-${second.id}"`));

  const before = structuredClone(conversation.experiences);
  resolveCanvasAction(conversation.experiences, { type: "answer", id: first.id, version: first.version, answer: "留两小时" }).apply();
  const refused = callExperienceTool("edit_canvas", conversation, {
    questions: [{ id: first.id, question: "能不能改已提交的题干？" }],
    remove: [first.id],
  });
  assert.deepEqual(refused.changes.map(({ kind, status }) => [kind, status]), [["question", "skipped"], ["question", "skipped"]]);
  assert.equal(conversation.experiences.questions[0].question, first.question);
  const outdatedLayout = callExperienceTool("edit_canvas", conversation, {
    writeMode: "atomic", notes: [{ title: "本周安排", content: "把空闲时间留在周六。" }], layout: { rows: [{ full: secondRef }] },
  });
  assert.equal(outdatedLayout.outcome, "rejected");
  assert.match(outdatedLayout.warnings[0], /layout\.place/);
  assert.deepEqual(conversation.experiences.notes, before.notes);

  const partial = callExperienceTool("edit_canvas", conversation, {
    questions: [
      { id: second.id, question: "周日几点出发？", type: "text" },
      { title: "日常空档", items: [
        { id: "rest", question: "什么时候休息？", type: "text" },
        { id: "block", question: "周六通常怎么排？", type: "single_choice", options: ["留整块时间", "分散安排"] },
      ] },
    ],
    layout: { place: [secondRef, "question:missing"] },
  });
  assert.equal(partial.changes.find(({ kind }) => kind === "layout").status, "success");
  assert.match(partial.warnings[0], /question:missing/);
  const appendedRef = `question:${conversation.experiences.questions[3].id}`;
  assert.deepEqual(conversation.experiences.order, [firstRef, section, spareRef, appendedRef, secondRef]);
  assert.equal(conversation.experiences.questions[1].version, 2);
  assert.equal(conversation.experiences.questions[3].items.length, 2);

  const answeredSkipped = callExperienceTool("edit_canvas", conversation, { remove: [first.id] });
  assert.equal(answeredSkipped.changes[0].status, "skipped");
  const removedSpare = callExperienceTool("edit_canvas", conversation, { remove: [spare.id] });
  assert.equal(removedSpare.changes[0].status, "success");
  assert.deepEqual(conversation.experiences.order, [firstRef, section, appendedRef, secondRef]);
  callExperienceTool("edit_canvas", conversation, {
    continuations: [singleDirection("要不要看看周末只留一段空档的人？", "找一些周末只留一段空档的人。")],
  });
  const [offer] = conversation.experiences.continuations;
  assert.equal(conversation.experiences.order.at(-1), `continuation:${offer.id}`);
  const withOffer = renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "新探索", collection: conversation.experiences, canStage: true,
  }));
  assert.match(withOffer, /<hr class="canvas-section-break"\/><section class="canvas-exhibit canvas-continuation"/);
  assert.match(withOffer, /data-grouped="true"/);
  assert.match(withOffer, /class="q-stepper-dots"/);
  assert.match(withOffer, /class="q-foot"/);
  assert.equal((withOffer.match(/class="canvas-exhibit canvas-question"/g) ?? []).length, 3);
  assert.equal((withOffer.match(/class="continuation-row"/g) ?? []).length, 1);
  assert.match(withOffer, /class="continuation-row-arrow"/);
  assert.match(withOffer, /暂存想法/);
  callExperienceTool("edit_canvas", conversation, { layout: { after: firstRef, place: [{ section: "" }] } });
  assert.equal(conversation.experiences.order.at(-1), `continuation:${offer.id}`);
  const divided = renderToStaticMarkup(React.createElement(ExperienceGallery, { title: "新探索", collection: conversation.experiences }));
  assert.match(divided, /<hr class="canvas-section-break"\/>/);

  resolveCanvasAction(conversation.experiences, { type: "continue_exploration", id: offer.id, version: offer.version, directionId: "next" }).apply();
  callExperienceTool("edit_canvas", conversation, {
    continuations: [singleDirection("要不要顺便看看工作日的安排？", "找一些工作日留出空档的人。")],
  });
  const secondOffer = conversation.experiences.continuations.at(-1);
  const removedOffers = callExperienceTool("edit_canvas", conversation, { remove: [offer.id, secondOffer.id] });
  assert.deepEqual(conversation.experiences.continuations, [offer]);
  assert.ok(conversation.experiences.order.includes(`continuation:${offer.id}`));
  assert.ok(!conversation.experiences.order.includes(`continuation:${secondOffer.id}`));
  assert.deepEqual(removedOffers.changes, [
    { kind: "continuation", operation: "remove", status: "skipped", id: offer.id, label: offer.invitation,
      message: "已提交的继续邀请不能删除。" },
    { kind: "continuation", operation: "remove", status: "success", id: secondOffer.id, label: secondOffer.invitation },
  ]);
  const receiptMarkup = renderToStaticMarkup(React.createElement(InlineCall, {
    ended: true,
    call: { kind: "tool", id: "remove-offers", modelId: "model", callId: "call-remove", name: "edit_canvas",
      durationMs: 2, input: { remove: [offer.id, secondOffer.id] }, output: removedOffers },
  }));
  assert.match(receiptMarkup, /删除 1 继续邀请/);
  assert.match(receiptMarkup, /继续邀请 · 要不要看看周末只留一段空档的人？/);
  const { experiencesPrompt, experienceTools } = require("../lib/server/agent/experiences.ts");
  assert.ok(experiencesPrompt.startsWith("你是 PathLab 的探索搭档"));
  assert.match(experiencesPrompt, /画布按探索进程自然增量生长/);
  assert.match(experiencesPrompt, /只有内容确实进入另一个主题或阶段时/);
  assert.match(experiencesPrompt, /禁止在首轮使用 questions 问题卡/);
  assert.match(experiencesPrompt, /区分 Thought（启发）与 Question（对齐）/);
  assert.match(experiencesPrompt, /每节用自然段叙述，不拆项目列表、不用 > 引用块或 # 标题/);
  assert.match(experiencesPrompt, /可少用 \*\*短语\*\* 标 1–2 处关键点/);
  const editTool = experienceTools.find(({ function: fn }) => fn.name === "edit_canvas");
  const sectionsSchema = editTool.function.parameters.properties.groups.items.properties.people.items.properties.sections;
  assert.match(sectionsSchema.description, /每节 text 用自然段叙述[\s\S]*可少用 \*\*短语\*\*/);
  const questionSchema = editTool.function.parameters.properties.questions;
  assert.equal(questionSchema.maxItems, 2);
  assert.equal(questionSchema.items.properties.items.maxItems, 3);
  assert.match(questionSchema.description, /左右切题和跳过并一次暂存/);
  assert.match(editTool.function.parameters.properties.remove.description, /继续邀请/);
});

test("continuation directions validate, stage and render with the same rows for one to three choices", () => {
  const { previewCanvasAction, restoreTurnInput } = require("../lib/client/canvas-submissions.ts");
  const { CanvasSubmissionCard } = require("../components/canvas/canvas-submission.tsx");
  const conversation = createConversation("owner", crypto.randomUUID(), "试排一周");
  const collection = conversation.experiences;
  const invitation = "接下来先试哪一步？";
  const directions = [
    { id: "time", label: "算算业余空档", hint: "先扣掉通勤", request: "做一个周末时长实验。" },
    { id: "search", label: "看看周末试错的经历", request: "搜周末低成本试错的案例。" },
    { id: "filter", label: "按每周两小时重筛", request: "移除不匹配的旧卡再搜。" },
  ];
  const write = (fields) => callExperienceTool("edit_canvas", conversation, { continuations: [fields] });
  for (const fields of [
    { invitation, directions: [] },
    { invitation, directions: [...directions, directions[0]] },
    { invitation, directions: [directions[0], { ...directions[1], id: " time " }] },
    { invitation, directions: [{ ...directions[0], request: " " }] },
    { directions },
    { invitation, request: "旧式单条请求。" },
    { invitation, directions, request: "不能同时给旧式请求。" },
    { invitation, directions, ref: "无效" },
  ]) assert.equal(write(fields).changes[0].status, "skipped");
  assert.equal(collection.revision, 0);

  const render = (options = {}) => renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "试排一周", collection, canStage: true, finished: true, ...options,
  }));
  for (const count of [1, 2, 3]) {
    const written = write({ invitation, directions: directions.slice(0, count) });
    assert.equal(written.changes.at(-1).status, "success");
    assert.equal(collection.continuations.length, 1);
    const markup = render();
    assert.equal((markup.match(/class="continuation-row-arrow"/g) ?? []).length, count);
    assert.match(markup, /先扣掉通勤/);
    assert.doesNotMatch(markup, /做一个周末时长实验/);
  }
  const [offer] = collection.continuations;
  const action = { type: "continue_exploration", id: offer.id, version: offer.version };
  assert.throws(() => resolveCanvasAction(collection, action), { status: 400 });
  assert.throws(() => resolveCanvasAction(collection, { ...action, directionId: "missing" }), { status: 400 });
  assert.equal(previewCanvasAction(collection, { ...action, directionId: "missing" }), undefined);
  assert.equal(resolveCanvasAction(collection, { ...action, text: "好" }).message, "好");
  const selected = { ...action, directionId: "time", text: "先留出半天休息" };
  assert.equal(resolveCanvasAction(collection, { ...action, directionId: "search" }).message, directions[1].request);
  const resolved = resolveCanvasAction(collection, selected);
  assert.equal(resolved.message, "做一个周末时长实验。\n补充：先留出半天休息");
  const response = { direction: { id: "time", label: "算算业余空档" }, text: selected.text };
  assert.deepEqual(resolved.canvasSubmission.response, response);
  assert.deepEqual(restoreTurnInput(collection, { canvasAction: selected }).items, [{ action: selected, preview: resolved.canvasSubmission }]);
  assert.match(render({ stagedActionFor: () => selected }), /aria-pressed="true" title="取消暂存".*已暂存.*先留出半天休息/);
  const sharedMarkup = render({ shared: true });
  assert.match(sharedMarkup, /看看周末试错的经历/);
  assert.doesNotMatch(sharedMarkup, /class="continuation-row-arrow"|class="continuation-custom"/);
  assert.match(renderToStaticMarkup(React.createElement(CanvasSubmissionCard, { submission: resolved.canvasSubmission })),
    /算算业余空档.*补充：先留出半天休息/);
  resolved.apply();
  assert.match(render(), /已继续.*算算业余空档.*补充：先留出半天休息/);
  assert.doesNotMatch(render(), /class="continuation-custom"/);

  restoreCanvasTool("edit_canvas", conversation, { continuations: [{ request: "找些周六出门的经历。", invitation: "周六能去哪？" }] }, {});
  const legacy = collection.continuations.at(-1);
  const legacyAction = { ...action, id: legacy.id };
  const legacyAccepted = resolveCanvasAction(collection, { ...legacyAction, text: "好，继续。" });
  assert.equal(legacyAccepted.message, legacy.request);
  assert.equal(legacyAccepted.canvasSubmission.response, legacy.request);
  assert.equal(resolveCanvasAction(collection, { ...legacyAction, text: "我想只看室内" }).message, "我想只看室内");
  assert.equal(resolveCanvasAction(collection, { ...legacyAction, directionId: legacy.id, text: "只看免费的" }).message,
    legacy.request + "\n补充：只看免费的");
});

test("continuation replacement and the per-turn limit commit only with the canvas edit", () => {
  const conversation = createConversation("owner", "continuation-transaction", "周末怎么安排？");
  const collection = conversation.experiences;
  const run = {};
  const edit = (fields) => callExperienceTool("edit_canvas", conversation, fields, run);
  const legacy = { id: "old", version: 1, invitation: "还要看看别的经历吗？", request: "搜其他经历。" };
  const receipt = { ...legacy, id: "answered", response: legacy.request };
  collection.continuations = [legacy, receipt, { ...legacy, id: "another-pending" }];
  collection.order = collection.continuations.map(({ id }) => `continuation:${id}`);
  const before = structuredClone(collection);
  const next = { ref: "next", ...singleDirection("做一个周末安排实验。") };
  const batch = { notes: [{ ref: "time", title: "周末有多少空闲？", content: "先留出半天休息。" }], continuations: [next],
    layout: { place: ["continuation:next", "note:time"] } };
  assert.throws(() => callExperienceTool("offer_continuation", conversation, next, run), { code: "unknown_tool" });
  const legacyCall = { kind: "tool", id: "legacy", modelId: "model", callId: "legacy-call", name: "offer_continuation", input: {}, output: legacy, durationMs: 1 };
  assert.match(renderToStaticMarkup(React.createElement(InlineCall, { call: legacyCall, ended: true })), /留下继续邀请.*还要看看别的经历吗/);
  const loader = transpiledRequire(import.meta.url);
  try {
    const { restoreShareTurns, shareCanvasSnapshot } = loader.require("../lib/share-snapshot.ts");
    const turns = restoreShareTurns([{ message: "继续", events: [
      { type: "tool.start", id: legacyCall.id, modelId: legacyCall.modelId, callId: legacyCall.callId, name: legacyCall.name, input: {} },
      { type: "tool.finish", id: legacyCall.id, output: legacy, durationMs: 1 },
    ] }]);
    const shared = shareCanvasSnapshot("周末怎么安排？", collection, turns);
    assert.match(JSON.stringify(shared), /offer_continuation.*还要看看别的经历吗/);
    assert.doesNotMatch(JSON.stringify(shared), /搜其他经历/);
  } finally {
    loader.restore();
  }

  const preview = edit({ ...batch, writeMode: "preview" });
  assert.equal(preview.valid, true);
  assert.deepEqual(preview.checks.filter(({ kind }) => kind === "continuation").map(({ operation, status }) => [operation, status]),
    [["remove", "valid"], ["remove", "valid"], ["add", "valid"]]);
  assert.equal(edit({ ...batch, writeMode: "atomic", layout: { place: ["continuation:missing"] } }).outcome, "rejected");
  assert.deepEqual(collection, before);
  assert.deepEqual(run, {});
  assert.match(edit({ continuations: [next, next] }).warnings[0], /每次最多/);
  assert.deepEqual(collection, before);

  const result = edit({ ...batch, writeMode: "atomic" });
  const saved = collection.continuations.at(-1);
  assert.equal(result.revision, before.revision + 1);
  assert.equal(run.offeredContinuationId, saved.id);
  assert.deepEqual(collection.continuations, [receipt, saved]);
  assert.deepEqual(collection.order, [`continuation:${receipt.id}`, `continuation:${saved.id}`, `note:${collection.notes[0].id}`]);
  assert.deepEqual(result.changes.filter(({ kind }) => kind === "continuation").map(({ operation, id }) => [operation, id]),
    [["remove", legacy.id], ["remove", "another-pending"], ["add", saved.id]]);
  assert.throws(() => resolveCanvasAction(collection, { type: "continue_exploration", id: legacy.id, version: legacy.version }),
    { code: "continuation_stale" });
  assert.deepEqual(edit({ continuations: [next] }).changes, []);
  assert.match(edit({ continuations: [singleDirection("改做工作日安排。")] }).warnings[0], /本轮已留下继续邀请/);
  assert.equal(collection.revision, result.revision);
  assert.deepEqual(collection.continuations, [receipt, saved]);

  // Removing the offered continuation in the same turn (even together with the replacement) allows rewriting it cleanly.
  const revised = singleDirection("改做工作日安排。");
  const rewritten = edit({ remove: [saved.id], continuations: [revised] });
  const rewrittenOffer = collection.continuations.at(-1);
  assert.equal(rewritten.warnings, undefined);
  assert.equal(run.offeredContinuationId, rewrittenOffer.id);
  assert.deepEqual(rewritten.changes.filter(({ kind }) => kind === "continuation").map(({ operation, id, status }) => [operation, id, status]),
    [["remove", saved.id, "success"], ["add", rewrittenOffer.id, "success"]]);
  assert.deepEqual(collection.continuations, [receipt, rewrittenOffer]);
  assert.equal(collection.order.at(-1), `continuation:${rewrittenOffer.id}`);

  // Atomic remove clears run.offeredContinuationId so a follow-up edit can add a fresh continuation, while rejected atomic preserves it.
  const failedRewrite = edit({ writeMode: "atomic", remove: [rewrittenOffer.id], continuations: [{ invitation: "", directions: [] }] });
  assert.equal(failedRewrite.outcome, "rejected");
  assert.equal(run.offeredContinuationId, rewrittenOffer.id);
  assert.deepEqual(collection.continuations, [receipt, rewrittenOffer]);

  const removedOnly = edit({ writeMode: "atomic", remove: [rewrittenOffer.id] });
  assert.equal(removedOnly.warnings, undefined);
  assert.equal(run.offeredContinuationId, undefined);
  assert.deepEqual(collection.continuations, [receipt]);
  const readded = edit({ continuations: [singleDirection("重新补回继续卡。")] });
  assert.equal(readded.warnings, undefined);
  assert.equal(run.offeredContinuationId, collection.continuations.at(-1).id);
  assert.equal(collection.order.at(-1), `continuation:${run.offeredContinuationId}`);
});

test("pending continuations stay at the bottom and default continuation:next when ref is omitted", () => {
  const conversation = createConversation("owner", "continuation-bottom", "周末怎么爬山？");
  const { items: [{ ref: sourceRef }] } = registerSources(conversation.sources, { scope: "zhihu", hasMore: false, items: [{
    id: "hike", title: "周末爬山记录", summary: "阿岩总是被大小周打断，后来周日早上出门走三四小时。", url: "https://example.com/hike",
  }] });
  const edit = (fields) => callExperienceTool("edit_canvas", conversation, fields);
  const collection = conversation.experiences;
  edit({ thoughts: [{ title: "先看卡点", intro: "时间总被切碎。" }] });
  const thoughtRef = `thought:${collection.thoughts[0].id}`;

  const person = { sourceRef, nickname: "阿岩", personLabel: "周末碎片化", tags: ["大小周"],
    title: "凑出一个上午", summary: "走了七公里。", relevance: "相似卡点。",
    sections: [{ heading: "当时", text: "时间总被切碎。" }] };
  const makeGroups = (suffix, personRef) => [
    { ref: "m1", role: "mirror", title: `卡点-${suffix}`, people: [{ ...person, ...(personRef && { personRef }) }] },
    { ref: "s1", role: "solution", title: `走法-${suffix}`, people: [{ ...person, ...(personRef && { personRef }), title: "周日早起出门" }] },
  ];
  const makeExperiment = () => ({
    ref: "fit", title: "能走多久",
    inputs: [{ id: "free", kind: "range", label: "空档", min: 2, max: 8, initial: 6 }],
    outputs: [{ id: "walk", label: "净走", operation: "difference", values: ["free", 2] }],
  });

  // 1. Omitting ref on continuations[0] while referencing continuation:next in layout.place succeeds without warnings.
  const firstDelivery = edit({
    groups: makeGroups("1"),
    experiments: [makeExperiment()],
    continuations: [singleDirection("先对齐周末时段", "询问周末时段。")],
    layout: { place: [
      { section: "先看看和你处境相似的人" }, "path:m1",
      { section: "再看看怎么走" }, "path:s1",
      "experiment:fit", "continuation:next",
    ] },
  });
  assert.equal(firstDelivery.warnings, undefined);
  const firstOffer = collection.continuations[0];
  const [m1, s1] = collection.groups;
  const [fit] = collection.experiments;
  assert.deepEqual(firstDelivery.order.map((entry) => entry.section ?? entry), [
    thoughtRef, "先看看和你处境相似的人", `path:${m1.id}`, "再看看怎么走", `path:${s1.id}`,
    `experiment:${fit.id}`, `continuation:${firstOffer.id}`,
  ]);

  // 2. Omitting continuation from layout.place still keeps the pending continuation at the bottom (never in the middle).
  resolveCanvasAction(collection, { type: "continue_exploration", id: firstOffer.id, version: firstOffer.version, directionId: "next" }).apply();
  const secondDelivery = edit({
    groups: makeGroups("2", "小满"),
    continuations: [singleDirection("接着看装备", "整理轻量装备。")],
    layout: { place: [{ section: "新一轮处境" }, "path:m1", { section: "新一轮走法" }, "path:s1"] },
  });
  assert.equal(secondDelivery.warnings, undefined);
  const secondOffer = collection.continuations[1];
  const [m2, s2] = collection.groups.slice(-2);
  assert.deepEqual(secondDelivery.order.map((entry) => entry.section ?? entry), [
    thoughtRef, "先看看和你处境相似的人", `path:${m1.id}`, "再看看怎么走", `path:${s1.id}`,
    `experiment:${fit.id}`, `continuation:${firstOffer.id}`,
    "新一轮处境", `path:${m2.id}`, "新一轮走法", `path:${s2.id}`, `continuation:${secondOffer.id}`,
  ]);

  // 3. Adding new cards without replacing the unanswered continuation sinks it to the bottom; answered ones stay put.
  const noteAdded = edit({ notes: [{ title: "出门清单", content: "带水。" }] });
  const [note] = collection.notes;
  assert.equal(noteAdded.order.at(-1), `continuation:${secondOffer.id}`);
  assert.equal(noteAdded.order.at(-2), `note:${note.id}`);
  assert.ok(noteAdded.order.indexOf(`continuation:${firstOffer.id}`) < noteAdded.order.findIndex((entry) => entry.section === "新一轮处境"));

  // 4. A typo in layout.place warns clearly (including unaliased new note hint) while keeping continuation at the bottom.
  const typoResult = edit({
    notes: [{ title: "天气备选", content: "下雨改室内。" }],
    continuations: [singleDirection("还要补什么", "补充室内方案。")],
    layout: { place: ["note:missing_ref", "continuation:typo", `note:${note.id}`, `note:${note.id}`] },
  });
  const thirdOffer = collection.continuations.at(-1);
  const secondNote = collection.notes[1];
  assert.equal(typoResult.warnings.length, 3);
  assert.match(typoResult.warnings[0], new RegExp(`note:missing_ref.*未填写 ref.*${secondNote.id}`));
  assert.match(typoResult.warnings[1], new RegExp(`continuation:typo.*未填写 ref.*${thirdOffer.id}`));
  assert.match(typoResult.warnings[2], new RegExp(`note:${note.id}.*已在本次编排中放置`));
  assert.equal(typoResult.order.at(-1), `continuation:${thirdOffer.id}`);

  // 5. Explicit non-bottom placement stays intact when later edits only update an existing card without adding new ones.
  const explicit = edit({ layout: { after: `note:${secondNote.id}`, place: [`continuation:${thirdOffer.id}`, `note:${note.id}`] } });
  const offerPos = explicit.order.indexOf(`continuation:${thirdOffer.id}`);
  const notePos = explicit.order.indexOf(`note:${note.id}`);
  assert.equal(offerPos + 1, notePos);
  edit({ notes: [{ id: note.id, title: "出门清单（更新）" }] });
  assert.equal(collection.order.indexOf(`continuation:${thirdOffer.id}`) + 1, collection.order.indexOf(`note:${note.id}`));
});


test("Thought has its own section between saved cards and streamed drafts", () => {
  const thought = { id: "focus", version: 1, title: "热爱能有几种样子？", intro: "从一个生活片段想起。", branches: [] };
  const first = { id: "before", version: 1, type: "text", question: "这周有多少空闲时间？" };
  const second = { id: "after", version: 1, type: "text", question: "哪段时间可以腾出来？" };
  const collection = { query: "生活", revision: 1, groups: [], items: [], thoughts: [thought] };
  const render = (order, questions = [], draftPaths = []) => renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "热爱在生活里的样子", collection: { ...collection, questions, order }, draftPaths,
  }));
  const rule = '<hr class="canvas-section-break"/>';
  assert.doesNotMatch(render(["thought:focus"]), /canvas-section-break/);
  const between = render(["question:before", "thought:focus", "question:after"], [first, second]).split(rule);
  assert.equal(between.length, 3);
  assert.match(between[0], /id="canvas-question-before"/);
  assert.match(between[1], /class="canvas-exhibit canvas-thought"/);
  assert.match(between[2], /id="canvas-question-after"/);
  const labeled = render(["thought:focus", { id: "section", section: "接下来试试安排" }, "question:after"], [second]);
  assert.equal(labeled.match(/canvas-section-break/g).length, 1);
  assert.match(labeled, /class="canvas-section-break">接下来试试安排/);
  const drafted = render(["thought:focus"], [], [{ index: 0, title: "在周末给自己留一点时间", people: [] }]).split(rule);
  assert.equal(drafted.length, 2);
  assert.match(drafted[0], /class="canvas-exhibit canvas-thought"/);
  assert.match(drafted[1], /class="[^"]*\bgroup-postcard(?:\s|")/);
});


test("Thought validation identifies the card, branch and field to fix", () => {
  const conversation = createConversation("owner", "thought-validation", "怎么安排休息？");
  const thought = { title: "怎么休息", intro: "先选一个想聊的方向。" };
  const leaf = { id: "rest", label: "留一点空档" };
  const cases = [
    [[leaf, { ...leaf, children: [] }], /thoughts\[1\]\.branches\[1\]\.id.*thoughts\[1\]\.branches\[0\]\.id.*重复/],
    [[{ ...leaf, children: "rest" }], /thoughts\[1\]\.branches\[0\]\.children.*需要是数组/],
    [[{ ...leaf, children: [{ id: "later", label: "周末", question: " " }] }],
      /thoughts\[1\]\.branches\[0\]\.children\[0\]\.question/],
    [[{ ...leaf, children: [{ id: "later", label: "周末", children: [
      { id: "day", label: "星期六", children: [{ id: "morning", label: "上午" }] },
    ] }] }], /thoughts\[1\]\.branches\[0\]\.children\[0\]\.children\[0\]\.children.*第三层/],
  ];
  for (const [branches, message] of cases) {
    const result = callExperienceTool("edit_canvas", conversation, {
      writeMode: "preview", thoughts: [thought, { ...thought, branches }],
    });
    assert.equal(result.valid, false);
    assert.deepEqual(result.checks.map(({ status }) => status), ["valid", "skipped"]);
    assert.match(result.checks[1].message, message);
    assert.match(result.warnings[0], message);
    assert.equal(conversation.experiences.thoughts, undefined);
    assert.equal(conversation.experiences.revision, 0);
  }
});


test("canvas edit checks leave the title and cards untouched until an atomic batch passes", () => {
  const conversation = createConversation("owner", "edit-checks", "怎么安排休息？");
  const input = {
    title: "周末怎么休息",
    notes: [{ ref: "shift", title: "周末空档", content: "周六下午先留给自己。" }],
    thoughts: [{ ref: "rest", title: "留一点空档", intro: "有一段不用做计划的时间。",
      branches: [{ id: "later", label: "周末", question: "你想留出哪一段时间？", children: [] }] }],
    layout: { after: null, place: ["note:shift", "thought:rest"] },
  };
  const collection = conversation.experiences;
  const before = structuredClone(collection);
  const edit = (writeMode, fields = input) => callExperienceTool("edit_canvas", conversation, { ...fields, writeMode });
  const preview = edit("preview");
  assert.deepEqual([preview.outcome, preview.valid, preview.revision], ["preview", true, 0]);
  assert.ok(preview.checks.every(({ id, status }) => id === undefined && status === "valid"));
  assert.equal(preview.changes, undefined);
  const rendered = (output) => renderToStaticMarkup(React.createElement(InlineCall, { ended: true, call: {
    kind: "tool", id: "edit", modelId: "model", callId: "tool-call", name: "edit_canvas", durationMs: 1,
    input: { ...input, writeMode: "preview" }, output,
  } }));
  assert.match(rendered(preview), /试运行通过，画布未改动/);
  assert.deepEqual(writtenCanvasQuestions({ id: "edit", name: "edit_canvas", output: preview }), []);
  const rejected = edit("atomic", { ...input, layout: { place: ["note:shift", "thought:missing"] } });
  assert.deepEqual([rejected.outcome, rejected.valid, rejected.revision], ["rejected", false, 0]);
  assert.match(rejected.warnings[0], /thought:missing/);
  assert.match(rendered(rejected), /整批校验未通过，画布未改动/);
  assert.deepEqual(collection, before);
  assert.equal(conversation.title, "");

  const saved = edit("atomic");
  assert.equal(saved.revision, 1);
  assert.equal(conversation.title, input.title);
  const [thought] = collection.thoughts;
  assert.deepEqual(saved.order, ["note:" + collection.notes[0].id, "thought:" + thought.id]);
  assert.deepEqual(thought.branches, [{ id: "later", label: "周末", question: "你想留出哪一段时间？" }]);
  const cardWithThought = (value) => renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: input.title, collection: { ...collection, thoughts: [value] },
  }));
  assert.match(cardWithThought(thought), /aria-expanded="false".*thought-branch-reveal.*data-open="false".*你想留出哪一段时间？/);
  assert.match(cardWithThought({ ...thought, response: { choices: ["later"] } }), /thought-branch-question">你想留出哪一段时间？/);

  const partial = edit(undefined, { questions: [{ title: "周六空档", items: [{ type: "text", question: "周六能留几个小时？" }] }],
    thoughts: [{}], notes: [{ title: "另一份安排", content: "留一段空档。" }] });
  assert.deepEqual(partial.changes.map(({ status }) => status), ["success", "skipped", "success"]);
  assert.match(partial.warnings[0], /thoughts\[0\]\.title/);
  assert.equal(collection.questions.length, 1);
  assert.equal(collection.revision, 2);
});


test("short canvas edits preserve existing question options and Thought branches", () => {
  const conversation = createConversation("owner", "short-edits", "怎么安排休息？");
  const edit = (fields) => restoreCanvasTool("edit_canvas", conversation, fields, {});
  const collection = conversation.experiences;
  const branches = [{ id: "quiet", label: "安静休息", question: "哪里适合待一会儿？" }];
  edit({
    questions: [{ question: "怎么休息？" }, { question: "哪些时候有空？", type: "multiple_choice", options: ["周六", "周日"] }],
    thoughts: [{ title: "留一点空档", intro: "不用安排一整天。", branches }],
  });
  const [text, choice] = collection.questions;
  const [thought] = collection.thoughts;
  assert.equal(text.type, "text");

  const updated = edit({
    questions: [{ id: choice.id, question: "周末哪些时候有空？" }],
    thoughts: [{ id: thought.id, title: "给休息留点空档" }],
  });
  assert.deepEqual(updated.changes.map(({ fields }) => fields), [["question"], ["title"]]);
  assert.deepEqual(collection.questions[1], { ...choice, version: 2, question: "周末哪些时候有空？" });
  assert.deepEqual(collection.thoughts[0], { ...thought, version: 2, title: "给休息留点空档" });

  edit({ questions: [{ id: choice.id, type: "text" }], thoughts: [{ id: thought.id, branches: [] }] });
  assert.equal(collection.questions[1].type, "text");
  assert.equal(collection.questions[1].options, undefined);
  assert.deepEqual(collection.thoughts[0].branches, []);
});


test("conversation shows successful question writes and reads archived question receipts", () => {
  const question = { kind: "question", operation: "add", status: "success" };
  const call = { id: "edit", name: "edit_canvas", output: { changes: [
    { ...question, id: "saved", label: "准备哪天出发？" },
    { ...question, id: "removed", label: "准备去哪里？" },
    { ...question, id: "removed", operation: "remove" },
    { ...question, id: "skipped", status: "skipped", label: "未保存的题" },
    { ...question, id: "unchanged", operation: "update", fields: [], label: "重复的题" },
  ] } };
  assert.deepEqual(writtenCanvasQuestions(call), [{ key: "edit/saved", canvasId: "saved", question: "准备哪天出发？" }]);
});


test("shared question drafts compose the same answers for canvas and conversation", () => {
  const { answerFromDraft, emptyQuestionDraft, questionDraftKey } = require("../lib/canvas-interactions.ts");
  const single = { id: "q1", question: "去哪？", type: "single_choice", options: ["A", "B"], version: 2 };
  assert.equal(questionDraftKey(single), "q1@2");
  assert.equal(answerFromDraft(single, emptyQuestionDraft), undefined);
  assert.equal(answerFromDraft(single, { choices: ["B"], custom: "" }), "B");
  assert.deepEqual(answerFromDraft(single, { choices: ["B"], custom: " 自己写 " }), { choices: [], custom: "自己写" });
  const multiple = { ...single, type: "multiple_choice" };
  assert.deepEqual(answerFromDraft(multiple, { choices: ["A", "B"], custom: "" }), ["A", "B"]);
  assert.deepEqual(answerFromDraft(multiple, { choices: ["A"], custom: "补充" }), { choices: ["A"], custom: "补充" });
  const text = { id: "q2", question: "说说", type: "text", version: 1 };
  assert.equal(answerFromDraft(text, { choices: [], custom: "  " }), undefined);
  assert.equal(answerFromDraft(text, { choices: [], custom: "好" }), "好");
});


test("canvas question can stage a selected option and identifies a staged draft", () => {
  const question = { id: "q1", version: 1, question: "去哪？", type: "single_choice", options: ["A", "B"] };
  const props = { question, disabled: false, submitting: false, onStage() {}, onDraftChange() {} };
  const draft = { choices: ["B"], custom: "" };
  const stagedAction = (answer) => ({ type: "answer", id: question.id, version: question.version, answer });
  const render = (overrides) => renderToStaticMarkup(React.createElement(CanvasQuestionCard, { ...props, draft, ...overrides }));

  assert.match(render({ draft: { choices: [], custom: "" } }), /<button type="submit" disabled=""/);
  assert.match(render({ draft: { choices: [], custom: "" }, stagedAction: stagedAction("B") }), /<button type="submit" data-remove-staged="true">移除暂存<\/button>/);
  assert.match(render({ draft: { choices: [], custom: "" }, stagedAction: stagedAction("B"), disabled: true }), /<button type="submit" disabled="" data-remove-staged="true">移除暂存<\/button>/);
  assert.match(render(), /class="question-inline-row"/);
  assert.match(render(), /<button type="submit">/);
  assert.match(render({ stagedAction: stagedAction("B") }), /<button type="submit" disabled="" data-staged="true">已暂存/);
  assert.match(render({ stagedAction: stagedAction("A") }), /<button type="submit">更新暂存/);
  assert.match(render({ disabled: true }), /<button type="submit" disabled=""/);
  assert.match(render({ submitting: true }), /<button type="submit" disabled=""/);

  const second = { id: "q2", question: "考哪一册？", type: "single_choice", options: ["上册", "下册"] };
  const third = { id: "q3", question: "还有几天考试？", type: "text" };
  const groupCard = { id: "g1", version: 1, title: "范围与天数", items: [{ id: "q1", question: question.question, type: question.type, options: question.options }, second, third] };
  const groupedRender = (drafts, stagedAnswers) => renderToStaticMarkup(React.createElement(CanvasQuestionCard, {
    question: groupCard, disabled: false, submitting: false, onStage() {}, onUnstage() {},
    draftFor: (itemId) => drafts[itemId] ?? { choices: [], custom: "" },
    onDraftForChange() {},
    stagedAnswersFor: stagedAnswers,
  }));
  const multiReady = groupedRender({ q1: { choices: ["B"], custom: "" }, q2: { choices: ["上册"], custom: "" } });
  assert.match(multiReady, /data-grouped="true"/);
  assert.match(multiReady, /范围与天数/);
  assert.match(multiReady, /class="q-stepper-dots"/);
  assert.match(multiReady, /data-filled="true" data-current="true".*>01<\/span>/);
  assert.match(multiReady, /已答 2 \/ 3 题（未填跳过不暂存）/);
  assert.match(multiReady, /跳过这题|下一题/);
  assert.equal((multiReady.match(/type="submit"/g) ?? []).length, 1);
  assert.match(groupedRender(
    { q1: { choices: ["B"], custom: "" }, q2: { choices: ["上册"], custom: "" } },
    { q1: "B", q2: "上册" },
  ), /<button type="submit" disabled="" data-staged="true">已暂存/);
  assert.match(groupedRender(
    { q1: { choices: ["B"], custom: "" }, q2: { choices: ["下册"], custom: "" } },
    { q1: "B", q2: "上册" },
  ), /<button type="submit">更新暂存/);
  assert.match(groupedRender({}, { q1: "B" }), /data-remove-staged="true">移除暂存<\/button>/);

  const groupedAnswered = renderToStaticMarkup(React.createElement(CanvasQuestionCard, {
    question: { ...groupCard, answers: { q1: "B", q3: "10 天" } }, disabled: false, submitting: false,
  }));
  assert.match(groupedAnswered, /data-answered="true" data-grouped="true".*已提交.*已答 2 \/ 3 题/);
  assert.match(groupedAnswered, /q-answered-cell" data-skipped="true"><h4>考哪一册？<\/h4><p>已跳过（未暂存）<\/p>/);
  assert.match(renderToStaticMarkup(React.createElement(StageButton, {
    label: "暂存想法", staged: true, unchanged: false, remove: true, disabled: false, submitting: false,
  })), /<button type="submit" data-remove-staged="true">移除暂存<\/button>/);

  const { CanvasSubmissionCard } = require("../components/canvas/canvas-submission.tsx");
  const { resolveCanvasAction } = require("../lib/server/agent/canvas-interactions.ts");
  const collection = { items: [], groups: [], questions: [structuredClone(groupCard)] };
  const resolved = resolveCanvasAction(collection, { type: "answer", id: "g1", version: 1, answers: { q1: "B", q3: "10 天" } });
  assert.match(resolved.message, /画布问答｜范围与天数/);
  assert.match(resolved.message, /- 考哪一册？：（已跳过）/);
  resolved.apply();
  assert.deepEqual(collection.questions[0].answers, { q1: "B", q3: "10 天" });
  const bubble = renderToStaticMarkup(React.createElement(CanvasSubmissionCard, {
    submission: { type: "batch", items: [resolved.canvasSubmission] },
  }));
  assert.match(bubble, /范围与天数/);
  assert.match(bubble, /submitted-question-group/);
  assert.doesNotMatch(bubble, /submitted-question-prompt">考哪一册？/);
  assert.match(bubble, /已跳过 1 题/);
});


test("conversation question keeps options behind a collapsed head and shows a saved answer", () => {
  const question = { id: "q1", version: 1, question: "读完这三年，你最想拿到的是哪一样？", type: "single_choice", options: ["A", "B"] };
  const base = { question, draft: { choices: [], custom: "" }, onDraftChange() {}, disabled: false, onStage() {} };
  const markup = renderToStaticMarkup(React.createElement(ConversationQuestion, base));
  assert.match(markup, /留给你的问题/);
  assert.match(markup, /aria-expanded="false"/);
  assert.match(markup, /class="disclosure-panel"/);
  assert.match(markup, /data-open="false"/);
  assert.match(markup, /暂存回答/);
  assert.match(markup, /type="radio"/);
  const removeStaged = renderToStaticMarkup(React.createElement(ConversationQuestion, { ...base, stagedAnswer: "B" }));
  assert.match(removeStaged, /data-remove-staged="true">移除暂存<\/button>/);
  const answered = renderToStaticMarkup(React.createElement(ConversationQuestion, { ...base, question: { ...question, answer: "B" } }));
  assert.match(answered, /已提交/);

  const multiCard = {
    id: "g1", version: 1, title: "范围与天数",
    items: [
      { id: "scope", question: "考哪一册？", type: "single_choice", options: ["上册", "下册"] },
      { id: "days", question: "还剩几天？", type: "text" },
    ],
  };
  const multiSidebar = renderToStaticMarkup(React.createElement(ConversationQuestion, {
    question: multiCard, answeredInConversation: false,
    draftFor: () => ({ choices: ["上册"], custom: "" }), onDraftForChange() {},
    stagedAnswers: { scope: "上册" }, disabled: false, onStage() {},
  }));
  assert.match(multiSidebar, /已暂存 · 1\/2 题/);
  assert.match(multiSidebar, /class="cq-items-scroll"/);
  assert.match(multiSidebar, /考哪一册？.*还剩几天？/);
  assert.match(answered, />B</);
  assert.doesNotMatch(answered, /type="radio"/);
});

test("experiment value formatting keeps intuitive decimal precision", () => {
  const { formatExperimentValue } = require("../lib/canvas-interactions.ts");
  assert.equal(formatExperimentValue(14, "小时"), "14 小时");
  assert.equal(formatExperimentValue(2.3333, "小时"), "2.3 小时");
  assert.equal(formatExperimentValue(14.2857, "%"), "14.3 %");
  assert.equal(formatExperimentValue(600_000), "600,000");
  assert.equal(formatExperimentValue(0.6667), "0.67");
  assert.equal(formatExperimentValue(-0.6667), "-0.67");
  assert.equal(formatExperimentValue(0.00456), "0.0046");
  assert.equal(formatExperimentValue(0, "分钟"), "0 分钟");
});

test("More menu exposes Q&A and privacy dialog with quota and data boundaries", () => {
  const { WorkspaceTabs } = require("../components/workbench/workspace-tabs.tsx");
  const { QaDialog } = require("../components/workbench/help-dialog.tsx");
  const tabsMarkup = renderToStaticMarkup(React.createElement(WorkspaceTabs, {
    active: "start",
    startRef: () => {},
    favoritesRef: () => {},
    onFavorites() {},
    onSelect() {},
    onAbout() {},
    onTutorial() {},
    onManageShares() {},
    onOpenHelp() {},
  }));
  assert.match(tabsMarkup, /常见问题与隐私/);
  const qaMarkup = renderToStaticMarkup(React.createElement(QaDialog, { onClose() {} }));
  assert.match(qaMarkup, /常见问题与隐私/);
  assert.match(qaMarkup, /公开体验免费/);
  assert.match(qaMarkup, /每日免费额度按账号发放，北京时间 00:00 重置/);
  assert.match(qaMarkup, /Cloudflare D1/);
  assert.match(qaMarkup, /IndexedDB/);
  assert.match(qaMarkup, /探索上下文用于模型推理，搜索关键词发往知乎检索/);
});

