import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { canvasMark, isCanvas, lastMessage } from "./helpers/fixture-llm.mjs";

const usageTime = Date.parse("2026-11-20T10:00:00+08:00");
const canvasIndex = (content) => typeof content === "string" && content.includes(canvasMark)
  ? JSON.parse(content.split("\n").at(-1)) : undefined;
const latestCanvas = (messages) => {
  for (let index = messages.length - 1; index >= 0; index--) {
    const parsed = canvasIndex(messages[index]?.content);
    if (parsed) return parsed;
  }
};

export const experienceSearchItems = [
  {
    ContentID: "person-one", Title: "异地工作后，那些来回的周末", AuthorName: "周末往返的人",
    ContentText: "我是男性。" + "我接下了外地工作，伴侣留在原来的城市。起初我们约好每个月见面。后来发现车程和临时加班让计划经常变动，于是开始轮流安排见面，也把每次行程写进日历。收入增长并没有消除这些具体的麻烦。".repeat(25) + "最后，我们仍在尝试这套安排，原文没有交代更远的结局。",
    Url: "https://example.com/experience-one",
  },
  {
    ContentID: "person-two", Title: "留下来之后，我又做了一次决定", AuthorName: "留在原城的阿禾",
    ContentText: "我是女性。我当时放弃了一份外地机会，留在伴侣工作的城市。开始几个月，我常把工作上的失落归到这次选择上。后来我重新找本地岗位，也和伴侣说清楚自己的遗憾。写回答时我刚换了新工作，并没有说留下就是正确答案。",
    Url: "https://example.com/experience-two",
  },
  {
    ContentID: "person-three", Title: "一年到了，我们还是没有回到同一座城", AuthorName: "一年之后",
    ContentText: "我和伴侣当初说好只异地一年。我去了新的城市，对方留下工作。到了约定的时间，两边的工作都发生了变化，我们才发现当初没有谈过谁来搬、怎样找工作。我们重新讨论了时间表。原文没有交代最后是否团聚。",
    Url: "https://example.com/experience-three",
  },
];

function card(item, index) {
  const titles = ["每个月的见面，后来写进了日历", "留了下来，也重新找回自己的工作", "说好一年，却没谈过谁来搬"];
  const summaries = ["接下外地工作后，两人试着每月见面。车程和加班让计划反复变动，他们开始轮流安排，把行程写进日历。", "为伴侣留下后，工作上的失落仍在。当事人重新寻找本地岗位，也开始把自己的遗憾说出来。", "两个人以为一年后就能结束异地。到了约定的时间，才发现谁来搬、怎么找工作都还没有说清。"];
  return {
    sourceRef: item.ref, title: titles[index], identity: ["接受外地工作，伴侣留在原城", "曾放弃外地工作机会", "原本约定异地一年"][index],
    nickname: ["阿舟", "小禾", "阿岚"][index],
    personLabel: ["每月往返两座城", "留下后重新找工作", "说好只异地一年"][index],
    ...(index < 2 && { gender: ["male", "female"][index] }),
    tags: [["伴侣留在原城", "计划每月见面"], ["放弃外地机会", "重新找工作"], ["异地一年", "重谈团聚安排"]][index],
    summary: summaries[index], relevance: ["同样要面对外地机会与伴侣留在原城的安排。", "这段经历呈现了留下之后，当事人怎样处理工作上的失落。", "同样涉及一年的异地安排，可以看看当事人遇到了哪些未说清的条件。"][index],
    sections: [
      { heading: "当时的处境", text: item.summary.split("。").slice(0, 2).join("。") + "。" },
      { heading: "经历中的变化", text: summaries[index] },
      { heading: "来源讲到的后来", text: ["当事人仍在尝试这套安排，来源没有交代更远的结局。", "写回答时，当事人刚换了本地的新工作，没有把留下描述为标准答案。", "双方重新讨论了时间表，来源没有交代最后是否团聚。"][index] },
    ],
  };
}

const testExperiment = {
  title: "一周还剩多少空档",
  description: "用 20 小时试排通勤和陪伴，数字可以自己调。",
  inputs: [
    { id: "family", kind: "range", label: "陪伴", min: 0, max: 12, initial: 4, unit: "小时" },
    { id: "travel", kind: "choice", label: "往返", initial: 4, options: [{ label: "本周不往返", value: 0 }, { label: "坐一趟高铁", value: 4 }] },
  ],
  outputs: [
    { id: "used", label: "已用时间", operation: "sum", values: ["family", "travel"], meterMax: 20, unit: "小时" },
    { id: "free", label: "还剩", operation: "difference", values: [20, "used"], unit: "小时",
      feedback: [{ atLeast: 8, text: "还留得出一整天。" }] },
  ],
};

const timeQuestion = "哪段时间是你想留给自己的？";
const weekNote = {
  ref: "schedule", title: "周末安排对照表",
  content: "先确认要往返几次。\n\n| 时间 | 安排 |\n| --- | --- |\n| 周六 | 留给自己 |",
};
const revisedWeekNote = "## 周六下午\n\n先陪家人吃饭，再决定是否往返。";
const priorityQuestion = "你最想保留什么安排？";
const mirrorHeading = "先看看和你处境相似的人";
const fallbackSolutionHeading = "再看看走出来的人是怎么做的";
const mixedFollowUp = "把这些前提合在一起看。";
const stopPrompt = "测试经历主动停止";
const continuationOpening = "测试继续入口：请直接搜异地工作后固定见面的经历。";
const continuationOffer = {
  invitation: "要不要看看异地后仍然固定见面的人？",
  directions: [
    { id: "routine", label: "深挖固定见面的做法", hint: "看看怎么应付加班和改期", request: "找一些异地后仍然固定见面的人。" },
    { id: "weekend", label: "只看周末有空的经历", request: "按双方只有周末有空的条件重新筛选。" },
    { id: "budget", label: "试算往返成本", request: "做一个用车费和通勤时间比较见面频率的实验。" },
  ],
};
const nextOffer = {
  invitation: "要不要接着看看轮流安排行程的人？",
  directions: [
    { id: "take_turns", label: "看看轮流出发的做法", request: "找一些异地期间轮流安排行程的人。" },
    { id: "calendar", label: "看看怎样安排改期", request: "找一些用共享日历和备用日期处理改期的经历。" },
  ],
};
const weekendOffer = {
  request: "找一些只有周末才有空见面的人。",
};
const hobbyOffer = {
  invitation: "要不要看看和亲友一起发展爱好的人？",
  directions: [{ id: "hobby", label: "看看一起发展爱好的人", request: "找一些和亲友一起发展爱好的人。" }],
};
const customContinuation = "我想看只有周末有空的人。";
const weekendQuestion = "周末通常有连续几小时可以见面？";
function continuedFrom(content, invitation, label, request) {
  return content.startsWith(request) || content.startsWith(`继续邀请｜${invitation}\n${label}：${request}`);
}
const thoughtTitle = "人一定要找到自己热爱的事情吗？";
const explorationTitle = "外地工作与两城生活";
const renamedExplorationTitle = "工作机会与两城生活";
const thoughtDraft = {
  ref: "love", title: thoughtTitle,
  intro: "有人靠一件热爱的事认出自己，也有人把喜欢放在每天的小事里。",
  branches: [
    { id: "passion", label: "让热爱指路", question: "什么样的喜欢值得你改变方向？", children: [
      { id: "persist", label: "做很久也还想做", question: "如果还没有回报，你愿意怎么继续？", children: [
        { id: "time", label: "固定留一点时间", question: "这一周你会先留出哪一段时间？" },
        { id: "trial", label: "先做一次小尝试" },
      ] },
    ] },
    { id: "daily", label: "把热爱留在日常", children: [
      { id: "outside", label: "留在工作之外" },
    ] },
    { id: "unsure", label: "暂时说不清", question: "最近有哪件小事让你想做第二次？" },
  ],
};

export function experiencesResponse(input, index, toolCall) {
  if (!input.messages[0]?.content?.startsWith("你是 PathLab 的探索搭档")) return;
  assert.ok(!Object.hasOwn(input, "max_tokens") && !Object.hasOwn(input, "max_completion_tokens"));
  assert.deepEqual(input.tools.map(({ function: fn }) => fn.name).sort(), ["edit_canvas", "read_canvas", "search_web", "search_zhihu"]);
  const { description, parameters: { properties: fields } } = input.tools.find(({ function: fn }) => fn.name === "edit_canvas").function;
  for (const instructions of [input.messages[0].content, description]) {
    assert.match(instructions, /先单独调用 edit_canvas.*这一步只发工具调用，不输出正文/);
    assert.match(instructions, /changes 中对应项为 status: "success".*最新【画布状态】.*才能在后续正文/);
    for (const noWrite of ['outcome: "preview"', 'outcome: "rejected"', 'status: "skipped"']) {
      assert.ok(instructions.includes(noWrite));
    }
  }
  assert.match(input.messages[0].content, /不要用正文代写尚未成功写入的人物卡.*找不到能通过知乎 sourceRef 绑定的可靠亲历/);
  const { items: continuation, maxItems } = fields.continuations;
  assert.equal(maxItems, 1);
  assert.equal(continuation.properties.ref.type, "string");
  assert.deepEqual(continuation.required, ["invitation", "directions"]);
  assert.equal(continuation.properties.request, undefined);
  assert.deepEqual([continuation.properties.directions.minItems, continuation.properties.directions.maxItems], [1, 3]);
  assert.deepEqual(continuation.properties.directions.items.required, ["id", "label", "request"]);
  assert.deepEqual([fields.title.type, fields.title.maxLength], ["string", 20]);
  assert.equal(fields.questions.maxItems, 2);
  assert.equal(fields.questions.items.properties.title.maxLength, 100);
  assert.deepEqual([fields.questions.items.properties.items.minItems, fields.questions.items.properties.items.maxItems], [1, 3]);
  assert.match(fields.questions.description, /空画布首轮禁止使用/);
  assert.match(fields.thoughts.items.description, /新建 Thought 时填写 title 和 intro/);
  assert.deepEqual(fields.writeMode.enum, ["partial", "preview", "atomic"]);
  const branch = fields.thoughts.items.properties.branches.items;
  const leafFields = branch.properties.children.items.properties.children.items.properties;
  assert.equal(leafFields.question.type, "string");
  assert.ok(!Object.hasOwn(leafFields, "children"));
  assert.ok(fields.layout.properties.place && !Object.hasOwn(fields.layout.properties, "rows"));
  assert.match(fields.layout.description, /同批新增 mirror 和 solution 时，随 groups 提交 layout\.place/);
  assert.match(input.messages[0].content, /默认在画布上给一个有用的探索入口/);
  assert.match(input.messages[0].content, /空画布首轮.*一张通栏 Thought.*禁止在首轮使用 questions.*只有用户明确说「直接搜经历」/);
  assert.match(input.messages[0].content, /方法或困境类宽问题.*Thought 的引子和分层分支/);
  assert.match(input.messages[0].content, /从第 2 轮起.*经历、整理卡或实验.*通常.*本批末尾.*continuations.*2–3 个/);
  assert.match(input.messages[0].content, /继续卡或 Question 开启下一轮时，先兑现已确认的选择与对齐条件/);
  assert.match(input.messages[0].content, /没有写入新继续卡、话题方向也没被推翻时，默认保留旧的未回应继续卡/);
  assert.match(input.messages[0].content, /服务端自动移除旧的未回应继续卡/);
  assert.match(input.messages[0].content, /区分 Thought（启发）与 Question（对齐）.*1 张卡片里的 title 与 1–3 个关联小题/);
  assert.match(input.messages[0].content, /不要每轮都附带实验，能靠经历、整理卡或一句话说清时就不放/);
  assert.match(input.messages[0].content, /notes 整理卡只用来写用户需要留下来反复对照或照着执行.*原 id 原地更新.*日常过渡留在对话里/);
  assert.match(input.messages[0].content, /对齐 Question、细化经历、实验、整理卡和继续卡默认顺着画布末尾追加/);
  assert.equal(fields.notes.items.properties.content.type, "string");
  assert.match(input.messages[0].content, /只有内容确实进入另一个主题或阶段时/);
  assert.match(input.messages[0].content, /交付亲历结果时要有 solution/);
  assert.match(input.messages[0].content, /开放取舍的亲历用 role: general/);
  assert.match(input.messages[0].content, /优先把同一人同时写进两层/);
  const group = fields.groups.items;
  assert.deepEqual(group.properties.role.enum, ["mirror", "solution", "general"]);
  assert.equal(group.properties.role.default, "general");
  assert.ok(!group.required?.includes("role"));
  const people = fields.groups.items.properties.people;
  assert.equal(people.maxItems, 3);
  const addSchema = people.items;
  assert.ok(addSchema.required.includes("personLabel") && addSchema.required.includes("tags"));
  assert.ok(addSchema.required.includes("nickname"));
  assert.ok(addSchema.properties.gender && !addSchema.required.includes("gender"));
  assert.equal(addSchema.properties.tags.maxItems, 3);
  const last = lastMessage(input.messages);
  const truncation = input.messages[1]?.content?.startsWith("测试经历截断");
  let content = null, tools = [], finishReason;
  const holdStream = last.role === "user" && last.content.startsWith(stopPrompt);
  if (holdStream) {
    content = "正在整理，等待停止。";
  } else if (last.role === "user" && last.content.startsWith("测试继续入口")) {
    tools = [toolCall("continue-search", "search_zhihu", { query: "卡片样例 异地工作" })];
  } else if (last.tool_call_id === "continue-search") {
    const { items } = JSON.parse(last.content);
    tools = [toolCall("continue-write", "edit_canvas", {
      writeMode: "atomic", groups: [{ ref: "visits", title: "去了外地，轮流见面", people: [card(items[0], 0)] }],
      continuations: [{ ...continuationOffer, ref: "next" }], layout: { place: ["path:visits", "continuation:next"] },
    })];
  } else if (last.tool_call_id === "continue-write") {
    const result = JSON.parse(last.content);
    assert.ok(result.changes.some(({ kind, label }) => kind === "continuation" && label === continuationOffer.invitation));
    tools = [toolCall("continue-repeat", "edit_canvas", { continuations: [continuationOffer] }),
      toolCall("continue-extra", "edit_canvas", { continuations: [nextOffer] })];
  } else if (last.tool_call_id === "continue-extra") {
    const [original, repeated, extra] = ["continue-write", "continue-repeat", "continue-extra"]
      .map((id) => JSON.parse(input.messages.findLast(({ tool_call_id }) => tool_call_id === id).content));
    assert.deepEqual(repeated.changes, []);
    assert.equal(repeated.revision, original.revision);
    assert.match(extra.warnings[0], /本轮已留下继续邀请/);
    assert.equal(extra.revision, original.revision);
    content = "这段经历说到了怎样安排见面。";
  } else if (last.role === "user" && continuedFrom(last.content, continuationOffer.invitation, "接受邀请", continuationOffer.directions[0].request)) {
    assert.match(last.content, /补充：先看加班时怎么改期。/);
    tools = [toolCall("continue-next-search", "search_zhihu", { query: "卡片样例 异地工作" })];
  } else if (last.tool_call_id === "continue-next-search") {
    const { items } = JSON.parse(last.content);
    tools = [toolCall("continue-next", "edit_canvas", {
      groups: [{ title: "到了期限才重新谈时间表", people: [card(items[2], 2)] }],
      continuations: [nextOffer],
    })];
  } else if (last.tool_call_id === "continue-next") {
    content = "轮流安排也是一个可以继续看的方向。";
  } else if (last.role === "user" && continuedFrom(last.content, nextOffer.invitation, "我的想法", customContinuation)) {
    if (last.content.startsWith(customContinuation)) {
      assert.match(last.content, /发起这条补充的画布邀请\n要不要接着看看轮流安排行程的人？/);
    }
    tools = [toolCall("continue-weekend", "edit_canvas", {
      questions: [{ question: weekendQuestion }], continuations: [weekendOffer],
    })];
  } else if (last.role === "user" && last.content.startsWith("这个话题先放一放。")) {
    tools = [toolCall("continue-new", "edit_canvas", {
      thoughts: [thoughtDraft], questions: [{ ref: "free_time", question: timeQuestion }],
      experiments: [{ ...testExperiment, ref: "week" }], continuations: [{ ...hobbyOffer, ref: "next" }],
      layout: { place: ["thought:love", "question:free_time", "experiment:week", "continuation:next"] },
    })];
  } else if (last.tool_call_id === "continue-weekend" || last.tool_call_id === "continue-new") {
    content = "先把这些方向留在画布上。";
  } else if (last.role === "user" && last.content.startsWith("测试 Thought 开场")) {
    const title = "给热爱留空间";
    tools = [
      toolCall("thought-preview", "edit_canvas", { writeMode: "preview", title, thoughts: [thoughtDraft] }),
      toolCall("thought-reject", "edit_canvas", { writeMode: "atomic", title, thoughts: [
        { ...thoughtDraft, branches: [...thoughtDraft.branches, { id: "too-many", label: "第四个方向" }] },
      ] }),
    ];
  } else if (last.tool_call_id === "thought-reject") {
    const preview = JSON.parse(input.messages.findLast(({ tool_call_id }) => tool_call_id === "thought-preview").content);
    assert.deepEqual([preview.outcome, preview.valid, preview.revision], ["preview", true, 0]);
    assert.ok(preview.checks.every(({ status, id }) => status === "valid" && id === undefined));
    const rejected = JSON.parse(last.content);
    assert.deepEqual([rejected.outcome, rejected.valid, rejected.revision], ["rejected", false, 0]);
    assert.match(rejected.warnings[0], /thoughts\[0\]\.branches.*最多可填 3/);
    assert.deepEqual(latestCanvas(input.messages).thoughts ?? [], []);
    tools = [toolCall("thought-create", "edit_canvas", {
      writeMode: "atomic", title: "给热爱留空间", thoughts: [thoughtDraft], layout: { after: null, place: ["thought:love"] },
    })];
  } else if (last.tool_call_id === "thought-create") {
    const { changes } = JSON.parse(last.content);
    assert.deepEqual(changes.map(({ kind, status }) => [kind, status]), [["title", "success"], ["thought", "success"]]);
    assert.deepEqual(latestCanvas(input.messages).thoughts, [{ id: changes[1].id, title: thoughtDraft.title }]);
    content = "我把两种可以同时成立的方向放在画布上了。";
  } else if (last.role === "user" && last.content.startsWith("画布 Thought｜")) {
    const { thoughts, questions } = latestCanvas(input.messages);
    assert.match(last.content, /让热爱指路 → 做很久也还想做 → 固定留一点时间/);
    assert.match(last.content, /把热爱留在日常 → 留在工作之外/);
    assert.deepEqual(thoughts[0].response.paths, [["让热爱指路", "做很久也还想做", "固定留一点时间"], ["把热爱留在日常", "留在工作之外"]]);
    if (last.content.includes(mixedFollowUp)) {
      assert.equal(questions.find(({ question }) => question === timeQuestion).answer, "周六下午");
      assert.match(last.content, /画布问答｜哪段时间是你想留给自己的？\n我的回答：周六下午/);
      assert.match(last.content, /分享实验｜一周还剩多少空档\n我的设置：陪伴：6 小时；往返：本周不往返\n实验结果：已用时间：6 小时；还剩：14 小时/);
      assert.match(last.content, /继续邀请｜要不要看看和亲友一起发展爱好的人？\n接受邀请：找一些和亲友一起发展爱好的人。\n补充：只看周六下午。/);
      assert.match(last.content, /补充消息｜把这些前提合在一起看。/);
    }
    const { id } = thoughts[0];
    tools = [toolCall("thought-read", "read_canvas", { ids: [id] }),
      toolCall("thought-locked", "edit_canvas", { thoughts: [{ id, title: "改一个标题", intro: "改一段引子" }], remove: [id] })];
  } else if (last.tool_call_id === "thought-locked") {
    const read = input.messages.findLast(({ tool_call_id }) => tool_call_id === "thought-read");
    const { thoughts, missing } = JSON.parse(read.content);
    assert.equal(thoughts[0].title, thoughtTitle);
    assert.equal(thoughts[0].branches[0].children[0].children.length, 2);
    assert.deepEqual(missing, []);
    assert.deepEqual(JSON.parse(last.content).changes.map(({ kind, operation, status }) => [kind, operation, status]),
      [["thought", "update", "skipped"], ["thought", "remove", "skipped"]]);
    content = "可以同时留一点空间给工作里的热爱和工作外的喜欢。";
  } else if (last.role === "user" && last.content.startsWith("测试画布实验")) {
    tools = [toolCall("canvas-first", "edit_canvas", { questions: [{ question: "每周必须去另一座城吗？",
      options: ["每周要去", "只在需要时去"] }] })];
  } else if (last.tool_call_id === "canvas-first") {
    assert.ok(JSON.parse(last.content).changes.some(({ kind, status }) => kind === "question" && status === "success"));
    content = "画布上留了一个问题。";
  } else if (last.role === "user" && last.content.startsWith("测试先聊")) {
    const outline = latestCanvas(input.messages);
    assert.equal(outline.questions[0].answer, undefined);
    content = "我们可以先聊别的。";
  } else if (last.role === "user" && last.content.startsWith("画布问答｜每周必须去另一座城吗？")) {
    const outline = latestCanvas(input.messages);
    assert.equal(outline.questions[0].answer, "只在需要时去");
    tools = [toolCall("canvas-materials", "search_zhihu", { query: "卡片样例 异地工作" })];
  } else if (last.tool_call_id === "canvas-materials") {
    const { questions } = latestCanvas(input.messages);
    const { items } = JSON.parse(last.content);
    const paired = card(items[0], 0);
    tools = [toolCall("canvas-experiment", "edit_canvas", {
      groups: [
        { ref: "two_cities", role: "mirror", title: "见面计划常被两地工作打乱", people: [
          { ...paired, title: "车程和加班打乱了每月见面的约定", summary: "接下外地工作后，两人约好每月见面，计划常因临时加班而变。",
            sections: [{ heading: "最初的约定", text: "两人原先约好每个月见面，后来发现车程和加班经常让约定落空。" }] },
          card(items[2], 2),
        ] },
        { ref: "new_routines", role: "solution", title: "重新安排两个人的日程", people: [
          { ...paired, title: "轮流排见面，把行程写进日历", summary: "两人开始轮流安排见面，把每次行程写进日历。",
            sections: [{ heading: "调整后的安排", text: "两人轮流安排行程并写进日历，发文时还在尝试这套安排。" }] },
          card(items[1], 1),
        ] },
      ],
      questions: [{ ref: "free_time", question: timeQuestion, type: "multiple_choice", options: ["周六下午",
        "周六早上，平时工作日收尾太晚，想留一整个上午自然醒，再在家附近走走。",
        "周六晚上，希望和家人慢慢吃一顿饭，饭后也有时间聊聊最近发生的事。",
        "周日早上，想在一周快结束时留点安静的时间，自己看书或者准备下一周。",
        "周日下午，通常会留给和朋友见面，如果要往返两座城，可能得重新安排。",
        "周日晚上，希望不用到很晚才回到住处，想早点把东西放下、好好休息。"] },
        { ref: "priority", question: priorityQuestion, type: "text" },
        { question: "缺少选项的题", type: "single_choice", options: ["一个选项"] }],
      experiments: [{ ...testExperiment, ref: "week" },
        { ...testExperiment, title: "无效配置", outputs: [{ ...testExperiment.outputs[0], values: ["missing"] }] }],
      notes: [weekNote, { title: "临时对照表", content: "等待确认家人的安排。" }],
      layout: { after: `question:${questions[0].id}`,
        place: ["question:free_time", "question:priority", { section: mirrorHeading }, "path:two_cities",
          "path:new_routines", { section: "试排一周的时间" }, "experiment:week", "note:schedule"] },
    })];
  } else if (last.tool_call_id === "canvas-experiment") {
    const result = JSON.parse(last.content);
    assert.match(result.layoutHint, /自动.*分段/);
    assert.equal(result.warnings.length, 2);
    assert.deepEqual(result.changes.filter(({ kind }) => kind === "question" || kind === "experiment" || kind === "layout")
      .map(({ kind, status }) => [kind, status]),
      [["question", "success"], ["question", "success"], ["question", "skipped"], ["experiment", "success"], ["experiment", "skipped"], ["layout", "success"]]);
    content = "可以在画布上试排时间。有想法时，也可以在那里留下回答。";
  } else if (last.role === "user" && last.content.startsWith("画布问答｜")) {
    const outline = latestCanvas(input.messages);
    const question = outline.questions.find((item) => item.question === timeQuestion);
    assert.deepEqual(question.answer, ["周六下午"]);
    assert.equal(outline.questions.find((item) => item.question === priorityQuestion).answer, "每周陪家人吃饭");
    assert.match(last.content, /补充消息｜也看看通勤轻松的做法。/);
    assert.deepEqual(outline.groups.map(({ role }) => role), ["mirror", "solution"]);
    const section = outline.order.find((entry) => entry.section === "试排一周的时间");
    assert.equal(section.section, "试排一周的时间");
    const [note, temporary] = outline.notes;
    assert.deepEqual(note, { id: note.id, version: 1, title: weekNote.title });
    tools = [toolCall("canvas-read-note", "read_canvas", { ids: [note.id] }), toolCall("canvas-update", "edit_canvas", {
      questions: [{ id: question.id, question: "换一个题干", type: "text" }],
      remove: [question.id, section.id, temporary.id], experiments: [{ id: outline.experiments[0].id, title: "给自己留一段时间" }],
      notes: [{ id: note.id, content: revisedWeekNote }],
    })];
  } else if (last.tool_call_id === "canvas-update") {
    const { notes, missing } = JSON.parse(input.messages.findLast(({ tool_call_id }) => tool_call_id === "canvas-read-note").content);
    assert.deepEqual(notes, [{ id: notes[0].id, version: 1, title: weekNote.title, content: weekNote.content }]);
    assert.deepEqual(missing, []);
    assert.deepEqual(JSON.parse(last.content).changes.map(({ kind, status }) => [kind, status]),
      [["question", "skipped"], ["experiment", "success"], ["note", "success"], ["question", "skipped"], ["section", "success"], ["note", "success"]]);
    content = "周六下午的答案已经留在画布上。";
  } else if (last.role === "user" && last.content.startsWith("分享实验｜")) {
    assert.match(last.content, /陪伴：6 小时；往返：本周不往返/);
    assert.match(last.content, /已用时间：6 小时；还剩：14 小时/);
    content = "这组设置给你留出了 14 小时。";
  } else if (input.messages[1]?.content?.startsWith("测试经历轮数")) {
    const step = input.messages.filter(({ role }) => role === "assistant").length + 1;
    assert.equal(input.tool_choice, step < 20 ? "auto" : "none");
    if (step === 1) tools = [toolCall("budget-search", "search_zhihu", { query: "卡片样例 异地工作" })];
    else if (step === 19) {
      const { items } = JSON.parse(input.messages.find((message) => message.tool_call_id === "budget-search").content);
      tools = [toolCall("budget-write", "edit_canvas", { groups: [{ title: "去了外地，轮流见面", people: [card(items[0], 0)] }] })];
    } else if (step === 20) {
      assert.equal(JSON.parse(last.content).groupCount, 1);
      content = "已经整理好一组经历。";
    } else tools = [toolCall("budget-read-" + step, "read_canvas", {})];
  } else if (truncation && last.tool_call_id === "people-first") {
    const incomplete = toolCall("people-truncated", "edit_canvas", {});
    incomplete.function.arguments = '{"groups":[';
    tools = [incomplete];
    content = "第一组已经保存，我正在补第二组。";
    finishReason = "length";
  } else if (last.role === "user") {
    if (last.content.startsWith("测试经历修改")) {
      const index = JSON.stringify(latestCanvas(input.messages));
      assert.match(index, /"nickname":"阿舟"/, "the saved nickname must be in the follow-up context");
      assert.ok(index.includes(`"title":"${renamedExplorationTitle}"`));
      tools = [toolCall("people-read", "read_canvas", {})];
    }
    else tools = [toolCall("people-search", "search_zhihu", { query: last.content.startsWith("测试经历空结果") ? "测试经历空结果" : "卡片样例 异地工作" })];
  } else if (last.tool_call_id === "people-search") {
    const { items } = JSON.parse(last.content);
    if (!items.length) content = "这次还没有找到材料足够的亲历，可以换个具体条件再找找。";
    else {
      content = "我先整理这批值得对照的亲历。";
      tools = [toolCall("people-first", "edit_canvas", { title: explorationTitle, groups: [
        { title: "接了外地工作，两城生活", people: [card(items[0], 0), { ...card(items[0], 0), sourceRef: "unretrieved" }] },
      ] })];
    }
  } else if (last.tool_call_id === "people-first") {
    const { warnings, changes } = JSON.parse(last.content);
    assert.equal(warnings.length, 1);
    const people = changes.filter(({ kind }) => kind === undefined);
    assert.deepEqual(people.map(({ status }) => status), ["success", "skipped"]);
    assert.ok(latestCanvas(input.messages).items.some(({ id }) => id === people[0].id));
    const search = input.messages.findLast((message) => message.tool_call_id === "people-search");
    const { items } = JSON.parse(search.content);
    const group = changes.find(({ kind }) => kind === "group");
    tools = [toolCall("people-rest", "edit_canvas", { groups: [
      { id: group.id, people: [card(items[2], 2)] },
      { title: "留下来，在同城重新找", people: [card(items[1], 1)] },
    ] })];
  } else if (last.tool_call_id === "people-read") {
    const { title, groups, items } = JSON.parse(last.content);
    assert.equal(title, renamedExplorationTitle);
    assert.equal(groups.length, 2);
    assert.ok(items.every(({ groupId }) => groups.some(({ id }) => id === groupId)));
    assert.ok(items.every((item) => !item.sections && !item.source));
    const target = items.find((item) => item.nickname === "阿舟");
    assert.ok(target, "the provider can resolve the user's nickname to its stable ID");
    tools = [toolCall("people-detail", "read_canvas", { ids: [target.id] })];
  } else if (last.tool_call_id === "people-detail") {
    const { items: [item] } = JSON.parse(last.content);
    assert.ok(item.source.excerpt.endsWith("…（来源节选，全文以检索结果为准）"));
    assert.ok(item.source.excerpt.length < 260);
    const outline = JSON.parse(input.messages.findLast((message) => message.tool_call_id === "people-read").content);
    tools = [toolCall("people-change", "edit_canvas", { title: "试图覆盖的标题",
      update: [{ id: item.id, title: "更新后的周末安排", personLabel: "重新安排见面", tags: ["轮流安排见面"] }],
      remove: [outline.items.find((entry) => entry.nickname === "小禾").id] })];
  } else content = "找到了几位处境值得对照的分享者。点开卡片，读读他们真实经历过的选择与转折。";
  const message = { role: "assistant", content, reasoning_content: "核对实际来源，再整理人物经历。", ...(tools.length && { tool_calls: tools }) };
  const draftCheckpoint = tools[0]?.id === "people-first" && input.messages[1]?.content?.startsWith("测试经历卡片：");
  return { draftCheckpoint, holdStream, output: { id: `experience-fixture-${index}`, object: "chat.completion", model: input.model,
    created: usageTime / 1_000, choices: [{ index: 0, finish_reason: finishReason ?? (tools.length ? "tool_calls" : "stop"), message }],
    usage: { prompt_tokens: 180, completion_tokens: 150, total_tokens: 330, prompt_cache_hit_tokens: 100, prompt_cache_miss_tokens: 80 } } };
}

export async function verifyExperiences({ origin, cookie, otherCookie, thoughtCookie, continuationCookie, calls, searches, post, request, readProbeStream, followProbe, multi, streaming, checkTrace, adminCookie, seedLegacyShare, runState, removeSnapshot }) {
  const historyPath = "/api/conversations";
  const history = async (owner = cookie) => (await (await request(origin, historyPath, owner)).json()).conversations;
  const revert = (id, targetTurnIndex, revision, owner = continuationCookie) =>
    post(origin, historyPath, { id, targetTurnIndex, revision }, owner);
  const replayPath = (id) => `/api/conversations?id=${id}&replay=1`;
  const probe = (input, owner = cookie, onEvent) => readProbeStream(origin, owner, input, onEvent);
  async function verifyReplay(owner, streams) {
    const count = calls.length;
    const searchCount = searches.length;
    const response = await request(origin, replayPath(streams[0][0].conversationId), owner);
    assert.equal(response.status, 200, await response.clone().text());
    const { version, runs } = await response.json();
    assert.equal(version, 1);
    const slices = streams.flatMap((stream, turnIndex) => {
      const runs = [];
      for (const event of stream) {
        if (event.type === "run.start") runs.push({ turnIndex, events: [] });
        runs.at(-1).events.push(event);
      }
      return runs;
    });
    assert.equal(runs.length, slices.length);
    runs.forEach(({ frames, runId, turnIndex }, index) => {
      const slice = slices[index];
      assert.equal(turnIndex, slice.turnIndex);
      assert.equal(runId, slice.events[0].runId);
      assert.equal(frames[0].type, "request");
      assert.equal(frames[0].at, 0);
      assert.ok(frames.every(({ at }, i) => i === 0 || at >= frames[i - 1].at));
      assert.deepEqual(frames.filter(({ type }) => type === "event").map(({ event }) => event), slice.events);
    });
    assert.equal(calls.length, count, "loading replay must not call the model");
    assert.equal(searches.length, searchCount, "loading replay must not call Zhihu");
    return streams.map(([start]) => runs.find(({ runId }) => runId === start.runId));
  }
  calls.length = 0;
  const initial = { mode: "experiences", message: "测试经历卡片：外地工作与伴侣留在原城。", streamDetails: true };
  let conversationId, observedWriting = false, observedDraft = false;
  const events = await probe(initial, cookie, async (event) => {
    if (event.type === "run.start") {
      conversationId = event.conversationId;
      assert.deepEqual((await history()).find(({ id }) => id === conversationId)?.atlas,
        { slot: 0, question: initial.message }, "the first message has a map slot when the stream opens");
    }
    const { update } = event;
    if (event.type !== "model.stream" || update.kind !== "card_progress") return;
    if (!observedWriting && update.progress.person === 1 && update.progress.field === "sections") {
      assert.equal(update.paths?.[0].people[0].complete, false);
      observedWriting = true;
    }
    if (update.progress.person !== 2 || observedDraft) return;
    observedDraft = true;
    const { progress } = update;
    assert.deepEqual([progress.group, progress.people, progress.field, progress.section], [1, 1, "sections", 1]);
    try {
      assert.equal(update.paths[0].title, "接了外地工作，两城生活");
      assert.equal(update.paths[0].people[0].nickname, "阿舟");
      assert.equal(update.paths[0].people[0].complete, true);
      assert.equal(update.paths[0].people[1].complete, false);
      assert.ok(update.paths[0].people[0].sourceRef);
      assert.ok(update.paths[0].people.every((person) => !("sections" in person)));
      const { conversation } = await (await request(origin, `/api/conversations?id=${conversationId}`, cookie)).json();
      assert.equal(conversation.title, "新探索");
      assert.equal(conversation.experiences.items.length, 0);
      assert.ok(!conversation.turns[0].events.some(({ type, name }) => type === "tool.start" && name === "edit_canvas"));
    } finally {
      calls.at(-1).releaseDraft();
    }
  });
  assert.equal(observedWriting, streaming);
  assert.equal(observedDraft, streaming);
  const thoughts = events.filter(({ type, update }) => type === "model.stream" && update.kind === "reasoning");
  assert.equal(thoughts.length > 0, streaming);
  if (streaming) {
    const first = thoughts[0];
    assert.ok(events.indexOf(first) < events.findIndex(({ type, id }) => type === "model.finish" && id === first.id));
    assert.equal(thoughts.filter(({ id }) => id === first.id).map(({ update }) => update.text).join(""), "核对实际来源，再整理人物经历。");
    const draftIndex = events.findIndex(({ type, update }) => type === "model.stream" && update.kind === "card_progress");
    const textIndex = events.findIndex(({ type, text }) => type === "assistant.delta" && text.includes("我先整理这批"));
    assert.ok(textIndex >= 0 && textIndex < draftIndex, "Progress must follow an already visible model preamble");
  }
  assert.equal(events.at(-1).type, "run.end");
  checkTrace(events, calls.splice(0));
  const charges = (stream) => stream.filter(({ type }) => type === "model.finish").map(({ cost }) => cost);
  const firstCharges = charges(events);
  assert.ok(firstCharges.length > 1);
  assert.ok(firstCharges.every((cost) => cost?.units === 136_400 && cost.period === "peak" && cost.at === usageTime));
  const dashboard = async () => {
    const response = await request(origin, "/api/admin/usage?range=7d", adminCookie);
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const firstUsage = await dashboard();
  const modelCalls = firstCharges.length;
  assert.deepEqual(firstUsage.totals, {
    activeAccounts: 1, conversations: 1, questions: 1, calls: modelCalls,
    input: 180 * modelCalls, output: 150 * modelCalls, cost: 136_400 * modelCalls, unpriced: 0,
  });
  assert.equal(firstUsage.accounts[0].calls, modelCalls);
  assert.ok(firstUsage.startedAt <= Date.now());
  const updates = events.filter(({ type }) => type === "experiences.update");
  assert.deepEqual(updates.map(({ conversation }) => conversation.title), ["新探索", explorationTitle, explorationTitle]);
  assert.deepEqual(updates.map(({ experiences }) => experiences.items.length), [0, 1, 3]);
  assert.deepEqual(updates.map(({ experiences }) => experiences.groups.length), [0, 1, 2]);
  assert.ok(events.every(({ type }) => ["run.start", "model.start", "model.finish", "assistant.delta", "model.stream",
    "tool.start", "tool.finish", "experiences.update", "run.handoff", "run.end"].includes(type)));
  const collection = updates.at(-1).experiences;
  assert.equal(collection.query, initial.message);
  assert.deepEqual(collection.groups.map(({ id, title }) => [title, collection.items.filter(({ groupId }) => groupId === id).length]),
    [["接了外地工作，两城生活", 2], ["留下来，在同城重新找", 1]]);
  assert.equal(collection.items[0].source.excerpt, experienceSearchItems[0].ContentText);
  assert.equal(collection.items[0].source.author, experienceSearchItems[0].AuthorName);
  assert.ok(collection.items.every((item) => item.sections.length > 0));
  assert.equal(collection.items[0].personLabel, "每月往返两座城");
  assert.deepEqual(collection.items.map(({ nickname, gender }) => [nickname, gender]), [["阿舟", "male"], ["阿岚", "unknown"], ["小禾", "female"]]);
  assert.deepEqual(collection.items[0].tags, ["伴侣留在原城", "计划每月见面"]);
  const changes = events.filter(({ type, output }) => type === "tool.finish" && output?.changes).flatMap(({ output }) => output.changes);
  assert.deepEqual(changes.map(({ kind, operation, status }) => [kind, operation, status]), [
    ["title", "add", "success"], ["group", "add", "success"], [undefined, "add", "success"], [undefined, "add", "skipped"],
    [undefined, "add", "success"], ["group", "add", "success"], [undefined, "add", "success"],
  ]);
  assert.equal(changes[0].label, explorationTitle);
  assert.equal(changes[2].label, collection.items[0].nickname);
  const id = events.find(({ type }) => type === "run.start").conversationId;
  assert.equal((await request(origin, `/api/conversations?id=${id}`, otherCookie)).status, 404);
  assert.equal((await request(origin, replayPath(id), otherCookie)).status, 404);
  assert.equal((await request(origin, replayPath(id))).status, 401);
  let detail = (await (await request(origin, `/api/conversations?id=${id}`, cookie)).json()).conversation;
  assert.equal(detail.title, explorationTitle);
  assert.equal(detail.hasReplay, true);
  assert.deepEqual(detail.experiences, collection);
  const notebookPath = "/api/notebook";
  const notebookList = async (owner) => {
    const response = await request(origin, notebookPath, owner);
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    return response.json();
  };
  const person = collection.items[0];
  const defaultBook = { id: "default", title: "随手记", createdAt: 0 };
  const newBook = { id: randomUUID(), title: "搬家决策", createdAt: Date.now() };
  const newBookPath = "/api/notebook/books";
  const notebookCard = { id: randomUUID(), conversationId: id, exploration: explorationTitle,
    target: `person:${person.id}`, kind: "card", title: person.title, text: person.summary, createdAt: Date.now(),
    face: { paper: 1, portraits: ["/avatars/line-bob.png"], name: "小宁", details: ["曾同城搬家"] },
    placement: { x: 24, y: 24 } };
  const notebookQuote = { ...notebookCard, id: randomUUID(), kind: "quote", text: person.summary.slice(0, 8), face: undefined };
  const namedBookCard = { ...notebookCard, id: randomUUID(), notebookId: newBook.id };
  assert.equal((await request(origin, notebookPath)).status, 401);
  assert.equal((await post(origin, newBookPath, newBook)).status, 401);
  assert.equal((await post(origin, notebookPath, notebookCard, otherCookie)).status, 404);
  assert.equal((await post(origin, notebookPath, namedBookCard, cookie)).status, 404);
  assert.deepEqual((await notebookList(cookie)).books, [defaultBook]);
  assert.equal((await post(origin, newBookPath, newBook, cookie)).status, 200);
  assert.equal((await post(origin, newBookPath, newBook, cookie)).status, 200);
  assert.deepEqual((await notebookList(cookie)).books, [defaultBook, newBook]);
  assert.deepEqual((await notebookList(otherCookie)).books, [defaultBook]);
  const foreignBook = { ...newBook, id: randomUUID() };
  assert.equal((await post(origin, newBookPath, foreignBook, otherCookie)).status, 200);
  const renamedBook = { ...newBook, title: "搬家前要查的事" };
  assert.equal((await request(origin, newBookPath, otherCookie, "PATCH", renamedBook)).status, 404);
  assert.equal((await request(origin, newBookPath, cookie, "PATCH", renamedBook)).status, 200);
  assert.equal((await request(origin, newBookPath, cookie, "PATCH", renamedBook)).status, 200);
  assert.deepEqual((await notebookList(cookie)).books, [defaultBook, renamedBook]);
  assert.equal((await post(origin, notebookPath, { ...namedBookCard, notebookId: foreignBook.id }, cookie)).status, 404);
  const captures = await Promise.all([notebookCard, notebookQuote].map((entry) => post(origin, notebookPath, entry, cookie)));
  for (const response of captures) assert.equal(response.status, 200, await response.clone().text());
  for (const entry of [notebookCard, { ...notebookCard, id: randomUUID() }, { ...namedBookCard, placement: { x: 27, y: 28 } },
    { ...namedBookCard, id: randomUUID() }]) {
    const saved = await post(origin, notebookPath, entry, cookie);
    assert.equal(saved.status, 200, await saved.clone().text());
  }
  const nextQuote = { ...notebookQuote, id: randomUUID(), text: "网格落点测试" };
  assert.equal((await post(origin, notebookPath, nextQuote, cookie)).status, 200);
  const gridLanding = (await notebookList(cookie)).entries.find(({ id }) => id === nextQuote.id).placement;
  assert.ok(gridLanding.y > 24 && (gridLanding.y - 24) % 20 === 0, "a colliding capture lands on the next free grid row");
  assert.equal((await request(origin, notebookPath, cookie, "DELETE", { id: nextQuote.id })).status, 200);
  const initialNotebook = await notebookList(cookie);
  assert.deepEqual(initialNotebook.entries.map(({ id }) => id).sort(), [notebookCard.id, notebookQuote.id, namedBookCard.id].sort());
  assert.deepEqual(initialNotebook.entries.filter(({ notebookId }) => notebookId === defaultBook.id)
    .map(({ placement }) => placement.x).sort((a, b) => a - b), [24, 284], "concurrent captures both find space");
  assert.deepEqual(initialNotebook.entries.find(({ id }) => id === notebookCard.id).face, notebookCard.face);
  assert.deepEqual((await notebookList(otherCookie)).entries, []);
  const placement = { x: -36, y: 78, editedAt: Date.now(), editId: randomUUID() };
  const move = { id: notebookCard.id, notebookId: defaultBook.id, placement };
  assert.equal((await request(origin, notebookPath, otherCookie, "PATCH", move)).status, 404);
  assert.equal((await request(origin, notebookPath, cookie, "PATCH", { ...move, notebookId: newBook.id })).status, 404);
  assert.equal((await request(origin, notebookPath, cookie, "PATCH", { ...move, placement: { ...placement, x: .5 } })).status, 400);
  const quotePlacement = { ...placement, editId: randomUUID() };
  const quoteMove = { ...move, id: notebookQuote.id, placement: quotePlacement };
  const moves = await Promise.all([quoteMove, move].map((change) => request(origin, notebookPath, cookie, "PATCH", change)));
  for (const response of moves) assert.equal(response.status, 200, await response.clone().text());
  const notebookBeforeUndo = await notebookList(cookie);
  const storedCard = { ...notebookCard, notebookId: defaultBook.id, placement };
  assert.deepEqual(notebookBeforeUndo.entries.find(({ id }) => id === notebookCard.id), storedCard);
  assert.deepEqual(notebookBeforeUndo.entries.find(({ id }) => id === notebookQuote.id).placement, quotePlacement);
  assert.equal((await request(origin, notebookPath, cookie, "PATCH", move)).status, 200);
  const older = { ...move, placement: { ...placement, x: 20, editedAt: placement.editedAt - 1, editId: randomUUID() } };
  assert.equal((await request(origin, notebookPath, cookie, "PATCH", older)).status, 200);
  assert.deepEqual(await notebookList(cookie), notebookBeforeUndo, "repeated and stale moves leave the snapshot unchanged");
  assert.equal((await request(origin, notebookPath, otherCookie, "DELETE", { id: notebookCard.id })).status, 200);
  assert.equal((await request(origin, notebookPath, cookie, "DELETE", { id: notebookQuote.id })).status, 200);
  assert.equal((await post(origin, notebookPath, notebookQuote, cookie)).status, 200);
  assert.equal((await request(origin, notebookPath, cookie, "PATCH", quoteMove)).status, 404);
  const notebookAfterUndo = await notebookList(cookie);
  assert.ok(notebookAfterUndo.version > notebookBeforeUndo.version);
  assert.deepEqual(notebookAfterUndo.entries.filter(({ notebookId }) => notebookId === defaultBook.id),
    [storedCard], "a retried capture stays undone");
  assert.deepEqual(notebookAfterUndo.entries.filter(({ notebookId }) => notebookId === newBook.id), [namedBookCard]);
  const previewPath = `/api/conversations?id=${id}&preview=1`;
  assert.equal((await request(origin, previewPath, otherCookie)).status, 404);
  const preview = (await (await request(origin, previewPath, cookie)).json()).conversation;
  assert.deepEqual(preview, { revision: detail.revision, turnCount: detail.turns.length, experiences: collection });
  const sharesPath = "/api/shares";
  const previewSharePath = (conversationId) => sharesPath + "?conversationId=" + conversationId;
  const publicSharePath = ({ token }) => "/api/shared-canvas?token=" + token;
  const getSharePreview = async (conversationId, owner) => {
    const result = await request(origin, previewSharePath(conversationId), owner);
    assert.equal(result.status, 200, await result.clone().text());
    return result.json();
  };
  const publishShare = async (conversationId, revision, owner) => {
    const result = await post(origin, sharesPath, { conversationId, revision }, owner);
    assert.equal(result.status, 200, await result.clone().text());
    return (await result.json()).share;
  };
  const getPublicShare = async (share) => {
    const result = await request(origin, publicSharePath(share));
    assert.equal(result.status, 200, await result.clone().text());
    assert.equal(result.headers.get("cache-control"), "no-store");
    assert.equal(result.headers.get("x-robots-tag"), "noindex, nofollow");
    return result.json();
  };
  assert.equal((await request(origin, sharesPath)).status, 401);
  assert.equal((await request(origin, previewSharePath(id), otherCookie)).status, 404);
  const sharePreview = await getSharePreview(id, cookie);
  const { turns: shareTurns, ...sharedCanvas } = sharePreview.snapshot;
  assert.equal(sharePreview.revision, detail.revision);
  assert.deepEqual(sharedCanvas, { title: explorationTitle, experiences: collection });
  assert.equal(shareTurns.length, 1);
  assert.equal(shareTurns[0].message, initial.message);
  assert.equal(shareTurns[0].status, "done");
  assert.equal(shareTurns[0].entries.at(-1).kind, "assistant");
  const steps = shareTurns[0].entries;
  assert.ok(steps.some((step) => step.kind === "tool" && step.name === "search_zhihu" && step.output.items.length));
  assert.ok(steps.some((step) => step.kind === "tool" && step.name === "edit_canvas" && step.output.changes.length));
  const modelSteps = steps.filter(({ kind }) => kind === "model");
  assert.ok(modelSteps.length);
  if (streaming) assert.ok(modelSteps.some(({ streamedThought }) => streamedThought));
  assert.ok(modelSteps.every((step) => !("input" in step) && !("output" in step) && !("cost" in step) && !("contextBytes" in step)));
  const legacyShare = await seedLegacyShare(id, detail.revision, sharedCanvas);
  assert.deepEqual(await getPublicShare(legacyShare), { snapshot: sharedCanvas, createdAt: legacyShare.createdAt });
  assert.equal((await post(origin, sharesPath, { conversationId: id, revision: sharePreview.revision }, otherCookie)).status, 404);
  const [firstShare, retriedShare] = await Promise.all(Array.from({ length: 2 }, () => publishShare(id, sharePreview.revision, cookie)));
  assert.deepEqual(retriedShare, firstShare);
  assert.notEqual(firstShare.token, id);
  assert.notEqual(firstShare.token, legacyShare.token);
  const originalShare = { snapshot: sharePreview.snapshot, createdAt: firstShare.createdAt };
  assert.deepEqual(await getPublicShare(firstShare), originalShare);
  assert.deepEqual((await (await request(origin, sharesPath, otherCookie)).json()).shares, []);
  assert.equal((await request(origin, sharesPath, otherCookie, "DELETE", { token: firstShare.token })).status, 200);
  assert.deepEqual(await getPublicShare(firstShare), originalShare);
  assert.deepEqual((await (await request(origin, sharesPath, cookie)).json()).shares, [firstShare, legacyShare]);
  assert.equal((await request(origin, sharesPath, cookie, "DELETE", { token: legacyShare.token })).status, 200);
  assert.equal((await request(origin, publicSharePath(legacyShare))).status, 404);
  assert.deepEqual(await getPublicShare(firstShare), originalShare);
  assert.ok(detail.turns[0].events.some(({ type }) => type === "tool.start"));
  assert.ok(!detail.turns[0].events.some(({ type }) => type === "experiences.update" || type === "model.stream"));
  const [firstRecording] = await verifyReplay(cookie, [events]);
  assert.deepEqual(await dashboard(), firstUsage, "replay leaves the usage ledger unchanged");
  assert.equal(firstRecording.frames[0].body.message, initial.message);
  assert.equal(firstRecording.frames[0].body.streamDetails, true);
  detail = (await (await request(origin, `/api/conversations?id=${id}`, cookie)).json()).conversation;
  assert.equal(detail.title, explorationTitle);
  assert.deepEqual(detail.experiences, collection, "cards and long source material survive a worker restart");
  assert.deepEqual(charges(detail.turns[0].events), firstCharges, "model charges survive reopening and restart");
  assert.deepEqual(detail.turns[0].events.filter(({ type, output }) => type === "tool.finish" && output?.changes).flatMap(({ output }) => output.changes), changes,
    "readable receipts survive restart with their original names and outcomes");
  const historyItem = async () => (await history()).find((item) => item.id === id);
  const atlas = { slot: 0, question: initial.message };
  assert.equal((await historyItem()).title, explorationTitle);
  assert.deepEqual((await historyItem()).atlas, atlas);
  assert.ok(!(await history(otherCookie)).some((item) => item.id === id));
  const rename = await request(origin, historyPath, cookie, "PATCH", { id, title: renamedExplorationTitle });
  assert.equal(rename.status, 200, await rename.clone().text());
  assert.equal((await rename.json()).conversation.title, renamedExplorationTitle);
  assert.equal((await historyItem()).title, renamedExplorationTitle);
  assert.deepEqual((await historyItem()).atlas, atlas);
  const changed = await probe({ conversationId: id, streamDetails: true,
    message: "测试经历修改：读一下阿舟的详情，修改他的标签并删除小禾。", ...(multi && { modelId: "backup", reasoningLevel: "low" }) });
  assert.equal(changed.at(-1).type, "run.end");
  await verifyReplay(cookie, [events, changed]);
  if (multi) assert.ok(changed.some(({ type, update }) => type === "model.stream" && update.kind === "reasoning"));
  if (multi) assert.ok(charges(changed).every((cost) => cost === null));
  const changedUsage = (await dashboard()).totals;
  assert.equal(changedUsage.conversations, 1);
  assert.equal(changedUsage.questions, 2);
  assert.equal(changedUsage.calls, modelCalls + charges(changed).length);
  if (multi) assert.equal(changedUsage.unpriced, charges(changed).length);
  console.log("PASS  按账号统计会话、提问、模型调用、Token 与预估费用；回放不重复计费");
  checkTrace(changed, calls.splice(0));
  assert.ok(changed.filter(({ type }) => type === "experiences.update")
    .every(({ conversation }) => conversation.title === renamedExplorationTitle));
  const next = changed.findLast(({ type }) => type === "experiences.update").experiences;
  assert.equal(next.items.length, 2);
  assert.deepEqual(next.groups, [collection.groups[0]]);
  assert.equal(next.items[0].id, collection.items[0].id);
  assert.equal(next.items[0].title, "更新后的周末安排");
  assert.equal(next.items[0].personLabel, "重新安排见面");
  assert.equal(next.items[0].nickname, "阿舟");
  assert.equal(next.items[0].gender, "male");
  assert.deepEqual(next.items[0].tags, ["轮流安排见面"]);
  assert.deepEqual(next.items[0].sections, collection.items[0].sections);
  const changedReceipt = changed.find(({ type, output }) => type === "tool.finish" && output?.changes).output.changes;
  assert.deepEqual(changedReceipt[0], { kind: "title", operation: "add", status: "skipped", label: "试图覆盖的标题",
    message: "探索已有标题，可在探索记录中重命名。" });
  assert.deepEqual(changedReceipt.slice(1).map(({ operation, status, label }) => [operation, status, label]), [
    ["update", "success", "阿舟"], ["remove", "success", "小禾"], ["remove", "success", "留下来，在同城重新找"],
  ]);
  assert.deepEqual(changedReceipt[1].fields, ["title", "personLabel", "tags"]);
  assert.equal((await historyItem()).title, renamedExplorationTitle);
  assert.deepEqual((await historyItem()).atlas, atlas);
  const staleShare = await post(origin, sharesPath, { conversationId: id, revision: sharePreview.revision }, cookie);
  assert.equal(staleShare.status, 409);
  assert.equal((await staleShare.json()).error.code, "canvas_changed");
  assert.deepEqual(await getPublicShare(firstShare), originalShare, "the public snapshot preserves the original title and cards");
  const updatedPreview = await getSharePreview(id, cookie);
  const updatedShare = await publishShare(id, updatedPreview.revision, cookie);
  assert.notEqual(updatedShare.token, firstShare.token);
  assert.equal(updatedPreview.snapshot.turns.length, 2);
  assert.deepEqual(updatedPreview.snapshot.experiences, next);
  assert.deepEqual((await getPublicShare(updatedShare)).snapshot, updatedPreview.snapshot);
  assert.deepEqual((await (await request(origin, sharesPath, cookie)).json()).shares, [updatedShare, firstShare]);
  assert.equal((await request(origin, sharesPath, cookie, "DELETE", { token: updatedShare.token })).status, 200);
  assert.equal((await request(origin, publicSharePath(updatedShare))).status, 404);
  assert.deepEqual((await (await request(origin, sharesPath, cookie)).json()).shares, [firstShare]);
  console.log("PASS  探索快照含对话和可见过程、旧链接兼容、同版本去重、快照不可变及撤销");
  const empty = await probe({ mode: "experiences", message: "测试经历空结果" });
  assert.ok(!empty.some(({ type }) => type === "model.stream"));
  assert.equal(empty.at(-1).type, "run.end");
  assert.equal(empty.findLast(({ type }) => type === "experiences.update").experiences.items.length, 0);
  assert.deepEqual((await history()).find(({ id }) => id === empty[0].conversationId)?.atlas,
    { slot: 1, question: "测试经历空结果" }, "text-only explorations stay on the map");
  checkTrace(empty, calls.splice(0));
  let budgetId;
  let handoffs = 0;
  let elapsedMs = 0;
  const budget = await probe({ mode: "experiences", message: "测试经历轮数" }, cookie, async (event) => {
    if (event.type === "run.start") budgetId ??= event.conversationId;
    if (event.type !== "run.handoff") return;
    assert.ok(event.elapsedMs >= elapsedMs);
    elapsedMs = event.elapsedMs;
    const state = await runState(budgetId);
    assert.deepEqual([state.active_run, state.lease_until], [null, null]);
    assert.equal(state.handoffs, ++handoffs);
    assert.equal(state.submitted, 1);
    if (handoffs === 1) {
      assert.equal(state.toolBatch, null, "checkpoint A must save the completed tool batch");
      const { conversation } = await (await request(origin, `/api/conversations?id=${budgetId}`, cookie)).json();
      assert.equal(conversation.resumableRunId, event.runId);
    }
  });
  assert.equal(budget.at(-1).type, "run.end");
  assert.ok(budget.at(-1).elapsedMs >= elapsedMs);
  assert.ok(handoffs > 6, "one turn can continue beyond the new-turn rate limit");
  assert.equal(budget.filter(({ type, resume }) => type === "run.start" && resume?.handoff).length, handoffs);
  assert.equal((await runState(budgetId)).diagnostics, 0);
  await verifyReplay(cookie, [budget]);
  assert.equal(budget.filter(({ type }) => type === "model.start").length, 20);
  assert.equal(budget.findLast(({ type }) => type === "experiences.update").experiences.groups.length, 1);
  checkTrace(budget, calls.splice(0));
  console.log("PASS  探索标题生成、持久化与重命名、类别分批提交、人物归属与来源、历史恢复、账号隔离及 20 次模型调用");
  const truncated = await probe({ mode: "experiences", message: "测试经历截断", streamDetails: true,
    ...(multi && { modelId: "deepseek", reasoningLevel: "off" }) });
  assert.equal(truncated.at(-1).type, "run.error");
  assert.equal(truncated.at(-1).error.code, "llm_length");
  assert.deepEqual((await history()).find((item) => item.id === truncated[0].conversationId).atlas,
    { slot: 3, question: "测试经历截断" });
  await verifyReplay(cookie, [truncated]);
  assert.equal(truncated.filter(({ type }) => type === "model.start").length, 3, "a length stop must not start another model call");
  assert.equal(truncated.filter(({ type, error }) => type === "model.finish" && error?.code === "llm_length").length, 1);
  assert.deepEqual(truncated.filter(({ type }) => type === "tool.start").map(({ callId }) => callId), ["people-search", "people-first"]);
  const savedAfterTruncation = (await (await request(origin, `/api/conversations?id=${truncated[0].conversationId}`, cookie)).json()).conversation;
  assert.equal(savedAfterTruncation.experiences.items.length, 1);
  assert.ok(savedAfterTruncation.turns[0].events.some(({ type, text }) => type === "assistant.delta" && text.includes("第一组已经保存")));
  checkTrace(truncated, calls.splice(0));
  console.log("PASS  供应商截断时保留已写入画布的卡片与可见正文，不重试且不执行截断的工具调用");

  const canvasStart = await probe({
    mode: "experiences", message: "测试画布实验：试排两座城市之间的一周。", streamDetails: true,
  }, otherCookie);
  const canvasId = canvasStart[0].conversationId;
  const collectionOf = (events) => events.findLast(({ type }) => type === "experiences.update").experiences;
  const starterCanvas = collectionOf(canvasStart);
  const early = starterCanvas.questions[0];
  assert.equal(canvasStart.at(-1).type, "run.end");
  assert.deepEqual(canvasStart.filter(({ type }) => type === "tool.start").map(({ name }) => name), ["edit_canvas"]);
  assert.equal(starterCanvas.questions.length, 1);
  assert.equal(starterCanvas.groups.length, 0);
  assert.equal(starterCanvas.experiments, undefined);
  if (streaming) {
    const questionDraft = canvasStart.findIndex(({ type, update }) => type === "model.stream" && update.kind === "card_progress" &&
      (update.progress.operation === "questions" || update.progress.questions > 0));
    const savedQuestion = canvasStart.findIndex(({ type, name }) => type === "tool.start" && name === "edit_canvas");
    assert.ok(questionDraft >= 0 && questionDraft < savedQuestion);
  }
  assert.equal((await request(origin, `/api/conversations?id=${canvasId}`, cookie)).status, 404);
  const getCanvas = async () => {
    const response = await request(origin, `/api/conversations?id=${canvasId}`, otherCookie);
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).conversation;
  };
  const restored = await getCanvas();
  assert.equal(restored.status, "ready");
  assert.deepEqual(restored.experiences, starterCanvas);
  const sideChat = await probe({ conversationId: canvasId, message: "测试先聊：我想先说说为什么考虑这件事。" }, otherCookie);
  assert.equal(sideChat.at(-1).type, "run.end");
  assert.deepEqual(collectionOf(sideChat), starterCanvas);
  const submit = (canvasAction) => post(origin, "/api/probe", { conversationId: canvasId, canvasAction, streamDetails: true,
    ...(multi && { modelId: "backup" }) }, otherCookie);
  const earlyAction = { type: "answer", id: early.id, version: early.version, answer: "只在需要时去" };
  const readCanvas = (response) => followProbe(origin, otherCookie, response, undefined, true);
  const continued = await readCanvas(await submit(earlyAction));
  assert.equal(continued.at(-1).type, "run.end");
  assert.equal(continued[0].message, "画布问答｜每周必须去另一座城吗？\n我的回答：只在需要时去");
  assert.deepEqual(continued[0].canvasSubmission, {
    type: "question", id: early.id, version: early.version, question: early.question,
    questionType: "single_choice", answer: earlyAction.answer,
  });
  assert.equal((await submit(earlyAction)).status, 409);
  const initialCanvas = collectionOf(continued);
  assert.equal(initialCanvas.questions[0].answer, "只在需要时去");
  const late = initialCanvas.questions[1];
  const priority = initialCanvas.questions[2];
  assert.equal(late.answer, undefined);
  assert.equal(initialCanvas.questions.length, 3);
  assert.equal(initialCanvas.groups.length, 2);
  assert.equal(initialCanvas.experiments.length, 1);
  assert.equal(initialCanvas.experiments[0].inputs[0].step, "any");
  const [mirrorGroup, solutionGroup] = initialCanvas.groups;
  assert.deepEqual([mirrorGroup.role, solutionGroup.role], ["mirror", "solution"]);
  const [mirrorPerson, solutionPerson] = initialCanvas.items.filter(({ nickname }) => nickname === "阿舟");
  assert.equal(mirrorPerson.groupId, mirrorGroup.id);
  assert.equal(solutionPerson.groupId, solutionGroup.id);
  assert.notEqual(mirrorPerson.id, solutionPerson.id);
  assert.notEqual(mirrorPerson.title, solutionPerson.title);
  assert.notEqual(mirrorPerson.sections[0].text, solutionPerson.sections[0].text);
  assert.deepEqual(mirrorPerson.source, solutionPerson.source);
  assert.equal(mirrorPerson.gender, solutionPerson.gender);
  const [note, temporaryNote] = initialCanvas.notes;
  const noteTarget = `note:${note.id}`;
  assert.deepEqual(initialCanvas.order.map((entry) => entry.section ?? entry), [
    `question:${early.id}`, `question:${late.id}`, `question:${priority.id}`, mirrorHeading, `path:${mirrorGroup.id}`,
    fallbackSolutionHeading, `path:${solutionGroup.id}`, "试排一周的时间", `experiment:${initialCanvas.experiments[0].id}`, noteTarget,
    `note:${temporaryNote.id}`,
  ]);
  const finishedWrite = continued.find(({ type, output }) => type === "tool.finish" && output?.order);
  assert.deepEqual(finishedWrite.output.order, initialCanvas.order);
  if (streaming) {
    const experimentDraft = continued.findIndex(({ type, update }) => type === "model.stream" && update.kind === "card_progress" &&
      (update.progress.operation === "experiments" || update.progress.experiments > 0));
    const savedExperiment = continued.findIndex(({ type, name }) => type === "tool.start" && name === "edit_canvas");
    assert.ok(experimentDraft >= 0 && experimentDraft < savedExperiment);
    const noteDraft = continued.findIndex(({ type, update }) => type === "model.stream" && update.kind === "card_progress" &&
      (update.progress.operation === "notes" || update.progress.notes > 0));
    assert.ok(noteDraft >= 0 && noteDraft < savedExperiment);
    const roleDraft = continued.find(({ type, update }) => type === "model.stream" && update.kind === "card_progress" &&
      update.paths?.length === 2 && update.paths.every(({ people }) => people.some(({ sourceRef }) => sourceRef === mirrorPerson.source.ref)));
    assert.deepEqual(roleDraft?.update.paths.map(({ role }) => role), ["mirror", "solution"]);
  }
  const batch = { type: "answer_questions", answers: [
    { id: late.id, version: late.version, answer: ["周六下午"] },
    { id: priority.id, version: priority.version, answer: "每周陪家人吃饭" },
  ], message: "也看看通勤轻松的做法。" };
  const [firstAnswer, secondAnswer] = batch.answers;
  assert.equal((await submit({ ...batch, answers: [firstAnswer, firstAnswer] })).status, 400);
  assert.equal((await submit({ ...batch, answers: [firstAnswer, { ...secondAnswer, version: 0 }] })).status, 409);
  assert.deepEqual((await getCanvas()).experiences, initialCanvas);
  const answered = await readCanvas(await submit(batch));
  assert.equal(answered.at(-1).type, "run.end");
  assert.equal(answered[0].message,
    `画布问答｜${timeQuestion}\n我的回答：周六下午\n\n画布问答｜${priorityQuestion}\n我的回答：每周陪家人吃饭\n\n补充消息｜${batch.message}`);
  assert.deepEqual(answered[0].canvasSubmission, { type: "questions", answers: [
    { ...firstAnswer, type: "question", question: timeQuestion, questionType: "multiple_choice" },
    { ...secondAnswer, type: "question", question: priorityQuestion, questionType: "text" },
  ], message: batch.message });
  const editedCanvas = collectionOf(answered);
  assert.deepEqual(editedCanvas.questions[1].answer, ["周六下午"]);
  assert.equal(editedCanvas.questions[1].question, timeQuestion);
  assert.equal(editedCanvas.questions[2].answer, secondAnswer.answer);
  assert.deepEqual(editedCanvas.order, initialCanvas.order.filter((entry) => entry.section !== "试排一周的时间" && entry !== `note:${temporaryNote.id}`));
  assert.deepEqual(editedCanvas.notes, [{ ...note, version: 2, content: revisedWeekNote }]);
  const capturesFromNote = [
    { kind: "card", text: "周六下午先陪家人吃饭，再决定是否往返。" },
    { kind: "quote", text: "先陪家人吃饭" },
  ].map((entry) => ({ ...entry, id: randomUUID(), target: noteTarget, conversationId: canvasId,
    title: note.title, exploration: "两座城市的一周", createdAt: Date.now() }));
  for (const entry of capturesFromNote) {
    const capture = await post(origin, notebookPath, entry, otherCookie);
    assert.equal(capture.status, 200, await capture.text());
  }
  const noteEntries = (await notebookList(otherCookie)).entries;
  for (const entry of capturesFromNote) {
    const stored = noteEntries.find(({ id }) => id === entry.id);
    assert.deepEqual([stored.kind, stored.target, stored.text], [entry.kind, entry.target, entry.text]);
    assert.equal((await request(origin, notebookPath, otherCookie, "DELETE", { id: entry.id })).status, 200);
  }
  const experiment = editedCanvas.experiments[0];
  assert.equal(experiment.version, 2);
  const share = { type: "share_experiment", id: experiment.id, version: experiment.version, values: { family: 6, travel: 0 } };
  assert.equal((await submit({ ...share, version: 1 })).status, 409);
  assert.equal((await submit({ ...share, values: { family: 13, travel: 0 } })).status, 400);
  const shared = await readCanvas(await submit(share));
  assert.equal(shared.at(-1).type, "run.end");
  assert.match(shared[0].message, /还剩：14 小时/);
  assert.deepEqual(shared[0].canvasSubmission, {
    type: "experiment", id: experiment.id, version: 2, title: "给自己留一段时间",
    settings: [{ id: "family", label: "陪伴", value: "6 小时" }, { id: "travel", label: "往返", value: "本周不往返" }],
    results: [{ id: "used", label: "已用时间", value: 6, unit: "小时", meterMax: 20 },
      { id: "free", label: "还剩", value: 14, unit: "小时", feedback: "还留得出一整天。" }],
  });
  const detailAfterShare = await getCanvas();
  assert.deepEqual(detailAfterShare.experiences, editedCanvas);
  const roleShare = await publishShare(canvasId, detailAfterShare.revision, otherCookie);
  const publicSnapshot = (await getPublicShare(roleShare)).snapshot;
  const publicRoles = publicSnapshot.experiences;
  assert.deepEqual(publicRoles.groups, editedCanvas.groups);
  assert.deepEqual(publicRoles.items, editedCanvas.items);
  assert.deepEqual(publicRoles.notes, editedCanvas.notes);
  const publicTools = publicSnapshot.turns[3].entries.filter(({ kind }) => kind === "tool");
  assert.deepEqual(publicTools.find(({ name }) => name === "read_canvas").output.notes, [{ title: note.title }]);
  assert.deepEqual(publicTools.find(({ name }) => name === "edit_canvas").output.changes
    .filter(({ kind }) => kind === "note").map(({ operation, label, fields }) => ({ operation, label, fields })), [
    { operation: "update", label: note.title, fields: ["content"] },
    { operation: "remove", label: temporaryNote.title, fields: undefined },
  ]);
  assert.equal(detailAfterShare.turns.length, 5);
  assert.deepEqual(detailAfterShare.turns[4].events[0], shared[0]);
  assert.deepEqual(detailAfterShare.turns[3].events[0], answered[0]);
  const canvasRuns = await verifyReplay(otherCookie, [canvasStart, sideChat, continued, answered, shared]);
  assert.deepEqual(canvasRuns[2].frames[0].body.canvasAction, earlyAction);
  assert.deepEqual(canvasRuns[3].frames[0].body.canvasAction, batch);
  assert.equal(canvasRuns[3].frames[0].body.operationId, answered[0].operationId);
  assert.deepEqual(canvasRuns[4].frames[0].body.canvasAction, share);
  console.log("PASS  一次整理写入提问、双层经历、实验和整理卡，验证整理卡更新、手记收录及公开分享");

  let target;
  const stopped = await probe({
    mode: "experiences", message: stopPrompt, streamDetails: true,
  }, cookie, async (event) => {
    if (event.type === "run.start") target = { conversationId: event.conversationId, runId: event.runId };
    if (event.type !== (streaming ? "assistant.delta" : "model.start")) return;
    const { conversation } = await (await request(origin, `/api/conversations?id=${target.conversationId}`, cookie)).json();
    assert.equal(conversation.hasReplay, undefined);
    const rejected = await revert(conversation.id, 0, conversation.revision, cookie);
    assert.equal(rejected.status, 409);
    assert.equal((await rejected.json()).error.code, "conversation_busy");
    assert.equal((await request(origin, "/api/probe", cookie, "DELETE", { ...target, runId: "stale" })).status, 200);
    assert.equal((await request(origin, "/api/probe", cookie, "DELETE", target)).status, 200);
  });
  assert.equal(stopped.at(-1).type, "run.stopped");
  const [{ frames }] = await verifyReplay(cookie, [stopped]);
  assert.deepEqual(frames.filter(({ type }) => type === "stop").map(({ runId }) => runId), [target.runId]);
  const stoppedPreview = await getSharePreview(target.conversationId, cookie);
  const stoppedShare = await publishShare(target.conversationId, stoppedPreview.revision, cookie);
  assert.deepEqual((await getPublicShare(stoppedShare)).snapshot, stoppedPreview.snapshot);
  assert.equal((await request(origin, "/api/conversations", cookie, "DELETE", { id: target.conversationId })).status, 200);
  assert.equal((await request(origin, replayPath(target.conversationId), cookie)).status, 404);
  assert.equal((await request(origin, publicSharePath(stoppedShare))).status, 404);
  console.log("PASS  重放录制与实时流一致，跨进程恢复，按账号隔离，支持提交和主动停止，随探索删除");

  const thoughtStart = await probe({
    mode: "experiences", message: "测试 Thought 开场：人一定要找到自己热爱的事情吗？", streamDetails: true,
  }, thoughtCookie);
  assert.equal(thoughtStart.at(-1).type, "run.end");
  const thoughtConversationId = thoughtStart[0].conversationId;
  const thoughtCanvas = collectionOf(thoughtStart);
  const [thought] = thoughtCanvas.thoughts;
  assert.deepEqual(thoughtCanvas.order, ["thought:" + thought.id]);
  assert.deepEqual(thought.branches, thoughtDraft.branches);
  assert.deepEqual(thoughtStart.filter(({ type }) => type === "experiences.update").map(({ experiences }) => experiences.revision), [0, 1]);
  assert.equal(thoughtStart.findLast(({ type }) => type === "experiences.update").conversation.title, "给热爱留空间");
  if (streaming) assert.ok(thoughtStart.some(({ type, update }) => type === "model.stream" && update.kind === "card_progress" &&
    (update.progress.operation === "thoughts" || update.progress.thoughts > 0)));

  const respond = (canvasAction) => post(origin, "/api/probe", { conversationId: thoughtConversationId, canvasAction,
    ...(multi && { modelId: "backup" }) }, thoughtCookie);
  const response = { type: "respond_thought", id: thought.id, version: thought.version,
    choices: ["passion", "persist", "time", "daily", "outside"], note: "我想让二者并存。" };
  assert.equal((await respond({ ...response, version: 0 })).status, 409);
  assert.equal((await respond({ ...response, choices: ["time"] })).status, 400);
  const thoughtAnswered = await followProbe(origin, thoughtCookie, await respond(response));
  assert.equal(thoughtAnswered.at(-1).type, "run.end");
  assert.match(thoughtAnswered[0].message, /我的想法：我想让二者并存。$/);
  assert.deepEqual(thoughtAnswered[0].canvasSubmission, {
    type: "thought", id: thought.id, version: thought.version, title: thought.title, note: response.note,
    branches: [
      { id: "passion", label: "让热爱指路", children: [
        { id: "persist", label: "做很久也还想做", children: [{ id: "time", label: "固定留一点时间" }] },
      ] },
      { id: "daily", label: "把热爱留在日常", children: [{ id: "outside", label: "留在工作之外" }] },
    ],
  });
  assert.equal((await respond(response)).status, 409);
  const thoughtSaved = collectionOf(thoughtAnswered);
  assert.equal(thoughtSaved.revision, thoughtCanvas.revision + 1);
  assert.deepEqual(thoughtSaved.thoughts[0].response, { choices: response.choices, note: response.note });
  console.log("PASS  Thought 支持叶子追问、试运行和整批写入，提交开启新轮并锁定，可恢复和回放");

  const continuationStart = await probe({
    mode: "experiences", message: continuationOpening, streamDetails: true,
  }, continuationCookie);
  assert.equal(continuationStart.at(-1).type, "run.end");
  const continuationId = continuationStart[0].conversationId;
  const initialContinuationCanvas = collectionOf(continuationStart);
  const [offer] = initialContinuationCanvas.continuations;
  assert.deepEqual(initialContinuationCanvas.order, ["path:" + initialContinuationCanvas.groups[0].id, "continuation:" + offer.id]);
  assert.equal(offer.response, undefined);
  assert.deepEqual(offer.directions, continuationOffer.directions);
  if (streaming) assert.ok(continuationStart.some(({ type, update }) => type === "model.stream" &&
    update.kind === "card_progress" && update.progress.continuations === 1));
  const continuationPreview = await getSharePreview(continuationId, continuationCookie);
  const continuationShare = await publishShare(continuationId, continuationPreview.revision, continuationCookie);
  assert.deepEqual((await getPublicShare(continuationShare)).snapshot.experiences.continuations,
    [{ id: offer.id, version: offer.version, invitation: offer.invitation,
      directions: offer.directions.map(({ request, ...direction }) => direction) }]);
  const proceed = (canvasAction) => post(origin, "/api/probe", { conversationId: continuationId, canvasAction,
    ...(multi && { modelId: "backup" }) }, continuationCookie);
  const actionFor = ({ id, version }) => ({ type: "continue_exploration", id, version });
  const [picked] = offer.directions;
  const accept = { ...actionFor(offer), directionId: picked.id, text: "先看加班时怎么改期。" };
  assert.equal((await proceed({ ...accept, version: 0 })).status, 409);
  assert.equal((await proceed({ ...accept, directionId: "other" })).status, 400);
  assert.equal((await proceed(actionFor(offer))).status, 400);
  const readContinuation = (response) => followProbe(origin, continuationCookie, response);
  const accepted = await readContinuation(await proceed(accept));
  assert.equal(accepted.at(-1).type, "run.end");
  assert.equal(accepted[0].message, picked.request + "\n补充：" + accept.text);
  const selectedResponse = { direction: { id: picked.id, label: picked.label }, text: accept.text };
  assert.deepEqual(accepted[0].canvasSubmission, {
    type: "continuation", id: offer.id, version: offer.version, invitation: offer.invitation,
    response: selectedResponse, accepted: true,
  });
  assert.equal((await proceed(accept)).status, 409);
  const afterAccept = collectionOf(accepted);
  assert.deepEqual(afterAccept.continuations[0].response, selectedResponse);
  const nextContinuation = afterAccept.continuations[1];
  assert.deepEqual(nextContinuation.directions, nextOffer.directions);
  assert.deepEqual(afterAccept.order, [...initialContinuationCanvas.order, `path:${afterAccept.groups[1].id}`, `continuation:${nextContinuation.id}`]);
  assert.deepEqual(accepted.filter(({ type }) => type === "tool.finish").at(-1).output.changes
    .map(({ kind }) => kind), ["group", undefined, "continuation"]);
  const custom = { ...actionFor(nextContinuation), text: " " + customContinuation + " " };
  assert.equal((await proceed({ ...custom, text: " " })).status, 400);
  const customized = await readContinuation(await proceed(custom));
  assert.equal(customized.at(-1).type, "run.end");
  assert.equal(customized[0].message, custom.text.trim());
  assert.deepEqual(customized[0].canvasSubmission, {
    type: "continuation", id: nextContinuation.id, version: nextContinuation.version, invitation: nextContinuation.invitation,
    response: custom.text.trim(), accepted: false,
  });
  const afterCustom = collectionOf(customized);
  const pending = afterCustom.continuations[2];
  const [weekend] = afterCustom.questions;
  assert.equal(weekend.question, weekendQuestion);
  assert.deepEqual(afterCustom.order, [...afterAccept.order, `question:${weekend.id}`, `continuation:${pending.id}`]);
  assert.equal(pending.invitation, weekendOffer.request);
  assert.equal(afterCustom.continuations[1].response, custom.text.trim());
  const movedOn = await probe({
    conversationId: continuationId, message: "这个话题先放一放。",
  }, continuationCookie);
  assert.equal(movedOn.at(-1).type, "run.end");
  assert.equal(movedOn[0].canvasSubmission, undefined);
  const afterMove = collectionOf(movedOn);
  const [newThought] = afterMove.thoughts;
  const newQuestion = afterMove.questions.find(({ question }) => question === timeQuestion);
  const [newExperiment] = afterMove.experiments;
  const newOffer = afterMove.continuations.at(-1);
  assert.deepEqual(afterMove.continuations.slice(0, -1), afterCustom.continuations.slice(0, -1));
  assert.ok(movedOn.some(({ type, output }) => type === "tool.finish" &&
    output?.changes?.some(({ kind, operation, id }) => kind === "continuation" && operation === "remove" && id === pending.id)));
  assert.equal((await proceed(actionFor(pending))).status, 409);
  assert.equal(newOffer.response, undefined);
  assert.deepEqual(afterMove.order, [...afterCustom.order.filter((ref) => ref !== `continuation:${pending.id}`),
    `thought:${newThought.id}`, `question:${newQuestion.id}`,
    `experiment:${newExperiment.id}`, `continuation:${newOffer.id}`]);

  const mixed = { type: "submit_canvas", actions: [
    { ...response, id: newThought.id, version: newThought.version },
    { type: "answer", id: newQuestion.id, version: newQuestion.version, answer: "周六下午" },
    { type: "share_experiment", id: newExperiment.id, version: newExperiment.version, values: { family: 6, travel: 0 } },
    { ...actionFor(newOffer), directionId: "hobby", text: "只看周六下午。" },
  ], message: mixedFollowUp };
  const [thoughtAction, answerAction, experimentAction, acceptAction] = mixed.actions;
  assert.equal((await proceed({ ...mixed, actions: [thoughtAction, answerAction, experimentAction, { ...acceptAction, version: 0 }] })).status, 409);
  assert.equal((await proceed({ ...mixed, actions: [thoughtAction, answerAction, { ...experimentAction, values: {} }] })).status, 400);
  const afterReject = (await (await request(origin, "/api/conversations?id=" + continuationId, continuationCookie)).json()).conversation;
  assert.deepEqual(afterReject.experiences, afterMove);
  const mixedTurn = await readContinuation(await proceed(mixed));
  assert.equal(mixedTurn.at(-1).type, "run.end");
  const mixedSubmission = mixedTurn[0].canvasSubmission;
  assert.equal(mixedSubmission.type, "batch");
  assert.equal(mixedSubmission.message, mixedFollowUp);
  assert.deepEqual(mixedSubmission.items[0], { ...thoughtAnswered[0].canvasSubmission, id: newThought.id, version: newThought.version });
  assert.deepEqual(mixedSubmission.items[1], { type: "question", id: newQuestion.id, version: newQuestion.version,
    question: timeQuestion, questionType: "text", answer: "周六下午" });
  assert.deepEqual(mixedSubmission.items[2], { ...shared[0].canvasSubmission, id: newExperiment.id, version: newExperiment.version,
    title: newExperiment.title });
  const hobbyResponse = { direction: { id: "hobby", label: hobbyOffer.directions[0].label }, text: acceptAction.text };
  assert.deepEqual(mixedSubmission.items[3], { type: "continuation", id: newOffer.id, version: newOffer.version,
    invitation: newOffer.invitation, response: hobbyResponse, accepted: true });
  const afterMixed = collectionOf(mixedTurn);
  assert.equal(afterMixed.revision, afterMove.revision + 1);
  assert.equal(afterMixed.questions.find(({ id }) => id === newQuestion.id).answer, "周六下午");
  assert.deepEqual(afterMixed.thoughts[0].response, { choices: response.choices, note: response.note });
  assert.deepEqual(afterMixed.continuations.at(-1).response, hobbyResponse);
  assert.deepEqual(afterMixed.experiments, afterMove.experiments);
  assert.deepEqual(afterMixed.order, afterMove.order);

  const { snapshot: submittedShare } = await getSharePreview(continuationId, continuationCookie);
  assert.equal(submittedShare.turns[1].message, picked.label + "\n补充：" + accept.text);
  assert.deepEqual(submittedShare.turns[1].canvasSubmission.response, selectedResponse);
  assert.deepEqual(submittedShare.turns[4].canvasSubmission.items[3].response, hobbyResponse);
  for (const { request } of [...continuationOffer.directions, ...nextOffer.directions, ...hobbyOffer.directions]) {
    assert.ok(!JSON.stringify(submittedShare).includes(request));
  }
  const [, acceptedReplay, customReplay, , mixedReplay] = await verifyReplay(continuationCookie,
    [continuationStart, accepted, customized, movedOn, mixedTurn]);
  assert.deepEqual(acceptedReplay.frames[0].body.canvasAction, accept);
  assert.deepEqual(customReplay.frames[0].body.canvasAction, custom);
  assert.deepEqual(mixedReplay.frames[0].body.canvasAction, mixed);
  assert.equal(mixedReplay.frames[0].body.operationId, mixedTurn[0].operationId);
  console.log("PASS  问答、Thought、实验和继续邀请在同一轮发送，失效批次保留原画布，批次可恢复和回放");
  const atlasPath = "/api/atlas";
  const atlasGet = async (owner = cookie) => {
    const res = await request(origin, atlasPath, owner);
    assert.equal(res.status, 200, await res.clone().text());
    return res.json();
  };
  assert.equal((await request(origin, atlasPath)).status, 401);
  assert.deepEqual(await atlasGet(), { version: 0, folders: [], placements: [] });
  const truncatedId = truncated[0].conversationId;
  const folderId = randomUUID();
  const initialPlaceMove = {
    id: randomUUID(), action: "movePlace", conversationId: id, anchorSlot: 0,
    offset: { x: 8.5, y: -16 }, updatedAt: Date.now(),
  };
  assert.equal((await post(origin, atlasPath, initialPlaceMove, otherCookie)).status, 404);
  assert.equal((await post(origin, atlasPath, initialPlaceMove, cookie)).status, 200);
  const createdFolder = {
    id: folderId, title: "新文件夹", anchorSlot: 2,
    offset: { x: -4, y: 12 }, items: [truncatedId, id], updatedAt: Date.now() + 1,
  };
  assert.equal((await post(origin, atlasPath, { id: randomUUID(), action: "createFolder", folder: createdFolder }, cookie)).status, 200);
  assert.equal((await post(origin, atlasPath, { id: randomUUID(), action: "addToFolder", folderId, conversationId: budgetId, updatedAt: Date.now() + 2 }, cookie)).status, 200);
  assert.equal((await post(origin, atlasPath, { id: randomUUID(), action: "renameFolder", folderId, title: "两城探索合集", updatedAt: Date.now() + 3 }, cookie)).status, 200);
  assert.equal((await post(origin, atlasPath, { id: randomUUID(), action: "moveFolder", folderId, anchorSlot: 2, offset: { x: 11, y: 26 }, updatedAt: Date.now() + 4 }, cookie)).status, 200);
  assert.equal((await post(origin, atlasPath, { id: randomUUID(), action: "renameFolder", folderId, title: "越权改名", updatedAt: Date.now() + 5 }, otherCookie)).status, 404);
  assert.equal((await post(origin, atlasPath, {
    id: randomUUID(), action: "removeFromFolder", folderId, conversationId: id,
    placement: { anchorSlot: 0, offset: { x: 15, y: -8 } }, updatedAt: Date.now() + 5,
  }, cookie)).status, 200);
  const atlasBeforeRestart = await atlasGet();
  assert.equal(atlasBeforeRestart.folders.length, 1);
  assert.equal(atlasBeforeRestart.folders[0].title, "两城探索合集");
  assert.deepEqual(atlasBeforeRestart.folders[0].items, [truncatedId, budgetId]);
  assert.deepEqual(atlasBeforeRestart.folders[0].offset, { x: 11, y: 26 });
  assert.deepEqual(atlasBeforeRestart.placements.map(({ conversationId, offset }) => [conversationId, offset]), [[id, { x: 15, y: -8 }]]);
  assert.deepEqual((await atlasGet(otherCookie)).folders, []);

  const usageBeforeRestart = await dashboard();
  // 复用主流程紧接着的后台密钥重启，一次验证所有画布形态的持久化，省去每个形态单独启动。
  // 重启会轮换后台密钥，调用方需要传入新密钥签发的后台 Cookie 来核对用量。
  return async (adminSession) => {
    const usage = await request(origin, "/api/admin/usage?range=7d", adminSession);
    assert.equal(usage.status, 200, await usage.clone().text());
    assert.deepEqual(await usage.json(), usageBeforeRestart, "worker restarts leave the usage ledger unchanged");
    const cards = (await (await request(origin, `/api/conversations?id=${id}`, cookie)).json()).conversation;
    assert.deepEqual(cards.experiences, next, "cards and long source material survive a worker restart");
    assert.deepEqual(await atlasGet(), atlasBeforeRestart, "atlas folders and card positions survive a worker restart");
    assert.equal((await request(origin, "/api/conversations", cookie, "DELETE", { id: truncatedId })).status, 200);
    const atlasAfterDelete = await atlasGet();
    assert.ok(atlasAfterDelete.version > atlasBeforeRestart.version);
    assert.deepEqual(atlasAfterDelete.folders, [], "deleting down to one member dissolves the folder");
    assert.deepEqual(atlasAfterDelete.placements.find(({ conversationId }) => conversationId === budgetId)?.offset,
      { x: 11, y: 26 }, "the surviving member inherits the dissolved folder position");
    console.log("PASS  探索地图文件夹与位置持久化、跨账号隔离及删卡自动拆散");
    assert.deepEqual(await notebookList(cookie), notebookAfterUndo, "the notebook survives a worker restart");
    assert.equal((await request(origin, newBookPath, otherCookie, "DELETE", { id: newBook.id })).status, 200);
    assert.deepEqual(await notebookList(cookie), notebookAfterUndo, "another account's delete cannot touch the book");
    assert.equal((await request(origin, newBookPath, cookie, "DELETE", { id: newBook.id })).status, 200);
    assert.equal((await request(origin, newBookPath, cookie, "DELETE", { id: newBook.id })).status, 200);
    assert.equal((await post(origin, newBookPath, newBook, cookie)).status, 200);
    assert.equal((await request(origin, newBookPath, cookie, "PATCH", renamedBook)).status, 404);
    assert.equal((await post(origin, notebookPath, namedBookCard, cookie)).status, 404);
    assert.equal((await request(origin, notebookPath, cookie, "PATCH", { ...move, id: namedBookCard.id, notebookId: newBook.id })).status, 404);
    const afterBookDeletion = await notebookList(cookie);
    assert.ok(afterBookDeletion.version > notebookAfterUndo.version);
    assert.deepEqual(afterBookDeletion.books, [defaultBook]);
    assert.deepEqual(afterBookDeletion.entries, [storedCard]);
    assert.equal((await request(origin, newBookPath, otherCookie, "PATCH", { id: defaultBook.id, title: "我的笔记" })).status, 200);
    assert.equal((await request(origin, newBookPath, otherCookie, "DELETE", { id: defaultBook.id })).status, 200);
    assert.equal((await request(origin, newBookPath, otherCookie, "DELETE", { id: foreignBook.id })).status, 200);
    const emptyNotebook = await notebookList(otherCookie);
    assert.deepEqual(emptyNotebook.books, []);
    assert.deepEqual(emptyNotebook.entries, []);
    assert.equal((await request(origin, notebookPath, cookie, "DELETE", { id: notebookCard.id })).status, 200);
    console.log("PASS  多本手记、卡面和拼贴位置持久化，并发落点、重试、账号隔离与删除");
    assert.deepEqual(await getPublicShare(firstShare), originalShare, "snapshots survive a worker restart");
    const canvas = (await (await request(origin, "/api/conversations?id=" + canvasId, otherCookie)).json()).conversation;
    assert.deepEqual(canvas.experiences, editedCanvas, "a submitted canvas survives a worker restart");
    assert.equal(canvas.turns.length, 5);
    assert.deepEqual(canvas.turns[2].events[0], continued[0]);
    const thought = (await (await request(origin, "/api/conversations?id=" + thoughtConversationId, thoughtCookie)).json()).conversation;
    assert.deepEqual(thought.experiences, thoughtSaved);
    assert.deepEqual(thought.turns[1].events[0], thoughtAnswered[0]);
    const [, thoughtReplay] = await verifyReplay(thoughtCookie, [thoughtStart, thoughtAnswered]);
    assert.deepEqual(thoughtReplay.frames[0].body.canvasAction, response);
    const reloaded = (await (await request(origin, "/api/conversations?id=" + continuationId, continuationCookie)).json()).conversation;
    assert.deepEqual(reloaded.experiences, afterMixed);
    assert.deepEqual(reloaded.turns.slice(1, 3).map(({ events }) => events[0]), [accepted[0], customized[0]]);
    assert.deepEqual(reloaded.turns[4].events[0], mixedTurn[0]);

    const currentDetail = async () => (await (await request(origin, historyPath + "?id=" + continuationId, continuationCookie)).json()).conversation;
    const currentHistory = async () => (await request(origin, historyPath, continuationCookie)).json();
    assert.deepEqual(reloaded.revertibleTurns, [0, 1, 2, 3, 4]);
    await removeSnapshot(continuationId, 3);
    assert.deepEqual((await currentDetail()).revertibleTurns, [0, 1, 2, 4]);
    const missingSnapshot = await revert(continuationId, 3, reloaded.revision);
    assert.equal(missingSnapshot.status, 409);
    assert.equal((await missingSnapshot.json()).error.code, "snapshot_missing");
    assert.equal((await revert(continuationId, 4, reloaded.revision, otherCookie)).status, 404);
    assert.equal((await currentDetail()).revision, reloaded.revision);
    assert.equal((await request(origin, historyPath, continuationCookie, "PATCH", {
      id: continuationId, title: "撤回前的临时标题",
    })).status, 200);
    const beforeRevert = await currentDetail();
    const priorManifest = await currentHistory();
    const originalSlot = priorManifest.conversations.find(({ id }) => id === continuationId).atlas.slot;
    const beforeShare = await publishShare(continuationId, beforeRevert.revision, continuationCookie);
    const beforePublic = await getPublicShare(beforeShare);
    const beforeQuota = await (await request(origin, "/api/quota", continuationCookie)).json();
    const beforeRun = await runState(continuationId);
    const callsBeforeRevert = calls.length;

    const competing = await Promise.all(Array.from({ length: 2 }, () => revert(continuationId, 4, beforeRevert.revision)));
    assert.deepEqual(competing.map(({ status }) => status).sort(), [200, 409]);
    const { conversation: restored, input } = await competing.find(({ ok }) => ok).json();
    assert.equal((await competing.find(({ ok }) => !ok).json()).error.code, "conversation_changed");
    assert.deepEqual(input, { canvasAction: mixed });
    assert.equal(restored.revision, beforeRevert.revision + 1);
    assert.equal(restored.revertedAtRevision, restored.revision);
    assert.equal(restored.title, afterReject.title);
    assert.deepEqual(restored.experiences, afterMove);
    assert.deepEqual([restored.experiences.questions.find(({ id }) => id === answerAction.id).answer, restored.experiences.thoughts[0].response,
      restored.experiences.continuations.at(-1).response],
      [undefined, undefined, undefined]);
    assert.deepEqual(restored.turns, beforeRevert.turns.slice(0, 4));
    assert.deepEqual(restored.revertibleTurns, [0, 1, 2]);
    assert.equal(restored.hasReplay, true);
    assert.deepEqual(await currentDetail(), restored);
    assert.equal((await currentHistory()).version, priorManifest.version + 1);
    await verifyReplay(continuationCookie, [continuationStart, accepted, customized, movedOn]);
    assert.deepEqual(await runState(continuationId), beforeRun, "revert preserves the submitted-operation ledger");
    assert.deepEqual(await (await request(origin, "/api/quota", continuationCookie)).json(), beforeQuota);
    assert.deepEqual(await (await request(origin, "/api/admin/usage?range=7d", adminSession)).json(), usageBeforeRestart);
    assert.equal(calls.length, callsBeforeRevert);
    assert.deepEqual(await getPublicShare(beforeShare), beforePublic);
    const restoredShare = await publishShare(continuationId, restored.revision, continuationCookie);
    assert.notEqual(restoredShare.token, beforeShare.token);
    assert.equal((await getPublicShare(restoredShare)).snapshot.turns.length, 4);

    const retried = await readContinuation(await proceed(input.canvasAction));
    assert.equal(retried.at(-1).type, "run.end");
    assert.deepEqual(retried.find(({ type }) => type === "model.start").input, mixedTurn.find(({ type }) => type === "model.start").input,
      "the re-sent turn sees exactly the original prefix");
    assert.deepEqual(collectionOf(retried), afterMixed);
    checkTrace(retried, calls.splice(callsBeforeRevert));
    const beforeFirst = await currentDetail();
    assert.ok(beforeFirst.revision > restored.revision);
    assert.deepEqual(beforeFirst.revertibleTurns, [0, 1, 2, 4]);
    await verifyReplay(continuationCookie, [continuationStart, accepted, customized, movedOn, retried]);
    const firstRevert = await revert(continuationId, 0, beforeFirst.revision);
    assert.equal(firstRevert.status, 200, await firstRevert.clone().text());
    const { conversation: empty, input: firstInput } = await firstRevert.json();
    assert.equal(empty.revision, beforeFirst.revision + 1);
    assert.equal(empty.id, continuationId);
    assert.equal(empty.title, "新探索");
    assert.deepEqual(empty.experiences, { query: "", revision: 0, groups: [], items: [], order: [] });
    assert.deepEqual(empty.turns, []);
    assert.deepEqual(empty.revertibleTurns, []);
    assert.equal(empty.hasReplay, undefined);
    assert.deepEqual(await currentDetail(), empty);
    assert.deepEqual((await currentHistory()).conversations.find(({ id }) => id === continuationId)?.atlas,
      { slot: originalSlot, question: "" }, "reverting the first turn retains the place without the withdrawn question");
    assert.deepEqual(await (await request(origin, replayPath(continuationId), continuationCookie)).json(), { version: 1, runs: [] });
    assert.deepEqual(firstInput, { message: continuationOpening });
    const newQuestion = firstInput.message.replace("固定见面", "轮流见面");
    const restarted = await probe({ conversationId: continuationId, message: newQuestion }, continuationCookie);
    assert.equal(restarted.at(-1).type, "run.end");
    assert.equal(restarted[0].conversationId, continuationId);
    checkTrace(restarted, calls.splice(callsBeforeRevert));
    const restartedDetail = await currentDetail();
    assert.ok(restartedDetail.revision > empty.revision);
    assert.equal(restartedDetail.experiences.query, newQuestion);
    assert.deepEqual(restartedDetail.turns.map(({ message }) => message), [newQuestion]);
    assert.deepEqual((await currentHistory()).conversations.find(({ id }) => id === continuationId).atlas,
      { slot: originalSlot, question: newQuestion });
    await verifyReplay(continuationCookie, [restarted]);
    assert.deepEqual(await getPublicShare(beforeShare), beforePublic);
    console.log("PASS  撤回轮前画布、标题和模型上下文，清理录制，恢复批量输入及同一探索的首轮");
  };
}
