import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { test } from "node:test";
import { createAgentTestEnv } from "./helpers/agent-test-env.mjs";
import { transpiledRequire } from "./helpers/transpile.mjs";

const {
  TutorialInstruction, TutorialNote, ExperienceGallery,
  arrowDelta, clampAxis, dragMoved, snapAxis,
  React, renderToStaticMarkup, require,
} = createAgentTestEnv(import.meta.url);
const { ComposerSendButton } = require("../components/workbench/composer-panel.tsx");
const { TutorialComposer } = require("../components/workbench/tutorial-composer.tsx");
const { TutorialSplitPane } = require("../components/workbench/tutorial-notes.tsx");
const { CanvasThoughtCard } = require("../components/canvas/canvas-thought.tsx");
const { CanvasContinuationCard, CanvasQuestionCard } = require("../components/canvas/canvas-interactions.tsx");
const { ExperienceDetail } = require("../components/experiences/experience-detail.tsx");
const { ViewedPeoplePanel } = require("../components/favorites/viewed-people-panel.tsx");
const { FavoritesPanel } = require("../components/favorites/favorites-panel.tsx");
const { LettersPanel } = require("../components/favorites/letters-panel.tsx");
const { useConsultations } = require("../hooks/use-consultations.ts");
const { GroupChatPicker, GroupChatRoomView, GroupChatSurface } = require("../components/favorites/group-chat-view.tsx");
const { startPaperReveal } = require("../lib/client/motion.ts");
const { deskDirection, nextDeskMotion } = require("../lib/client/desk-motion.ts");
const { WorkspaceTabs } = require("../components/workbench/workspace-tabs.tsx");
const { ExplorationAtlas } = require("../components/atlas/exploration-atlas.tsx");
const { createExperienceMotion } = require("../lib/client/experience-motion.ts");
const { partitionViewedPeople, revisitPersonTones } = require("../lib/revisit.ts");
const { groupFavoritesByExploration, favoriteNoteFilename, favoriteNoteMarkdown } = require("../lib/favorites.ts");
const { tutorialLessonTargets } = require("../lib/client/tutorial-lesson.ts");
const { tutorialTurnCanvas } = require("../lib/client/tutorial.ts");
const sampled = require("../lib/client/tutorial-scripts/passion.json");
const math = require("../lib/client/tutorial-scripts/math.json");

test("revisit paper tones separate colliding people and survive reading order changes", () => {
  const people = ["aa", "ag", "am", "as", "ay", "a0", "a6"].map((personKey, index) => ({
    visit: { conversationId: "conv", personKey, cardId: "first", viewedAt: index },
  }));
  const four = revisitPersonTones(people.slice(0, 4));
  assert.equal(new Set(four.values()).size, 4);
  const tones = revisitPersonTones(people);
  assert.equal(tones.size, 7);
  assert.equal(new Set(tones.values()).size, 4);
  const reordered = people.toReversed().map(({ visit }) => ({ visit: { ...visit, cardId: "later", viewedAt: 100 } }));
  reordered.push({ visit: { ...people[0].visit, conversationId: "another" } });
  assert.deepEqual(revisitPersonTones(reordered), tones);
});

test("snapAxis flips to the opposite edge within the follow zone", () => {
  assert.deepEqual(snapAxis(40, 100, 600), { anchor: "start", value: 40 });
  assert.deepEqual(snapAxis(480, 100, 600), { anchor: "end", value: 20 });
  // 恰好剩余 160px 时仍视为靠近右侧
  assert.deepEqual(snapAxis(340, 100, 600), { anchor: "end", value: 160 });
  assert.deepEqual(snapAxis(0, 600, 600), { anchor: "end", value: 0 });
});

test("clampAxis keeps a margin and degrades when the container is too small", () => {
  assert.equal(clampAxis(-80, 100, 600), 12);
  assert.equal(clampAxis(999, 100, 600), 488);
  assert.equal(clampAxis(50, 700, 600), 0);
  assert.equal(clampAxis(0, 100, 110), 5);
});

test("arrowDelta keeps 16px defaults and supports larger shift steps", () => {
  assert.deepEqual(arrowDelta("ArrowUp"), { x: 0, y: -16 });
  assert.deepEqual(arrowDelta("ArrowDown"), { x: 0, y: 16 });
  assert.deepEqual(arrowDelta("ArrowLeft"), { x: -16, y: 0 });
  assert.deepEqual(arrowDelta("ArrowRight"), { x: 16, y: 0 });
  assert.deepEqual(arrowDelta("ArrowRight", { step: 12, shiftStep: 36, shiftKey: true }), { x: 36, y: 0 });
  assert.deepEqual(arrowDelta("ArrowRight", { step: 12, shiftStep: 36 }), { x: 12, y: 0 });
  assert.equal(arrowDelta("Enter"), undefined);
});

test("dragMoved starts at the 5px threshold", () => {
  assert.equal(dragMoved({ x: 0, y: 0 }, { x: 3, y: 4 }), true);
  assert.equal(dragMoved({ x: 0, y: 0 }, { x: 2, y: 2 }), false);
  assert.equal(dragMoved({ x: 10, y: 10 }, { x: 10, y: 14 }), false);
  assert.equal(dragMoved({ x: 10, y: 10 }, { x: 13, y: 14 }), true);
});

test("TutorialNote renders a draggable expanded card without an initial offset", () => {
  const note = renderToStaticMarkup(React.createElement(TutorialNote, {
    title: "画布已经铺好了",
  }));
  assert.match(note, /<aside class="tutorial-card"[^>]*aria-label="新手引导，使用方向键移动便签"[^>]*tabindex="0"/);
  assert.ok(!note.includes("data-settled"));
  assert.ok(!note.includes("style="));
  assert.doesNotMatch(note, /tutorial-handle|tutorial-grip/);
  assert.ok(note.includes("画布已经铺好了"));

  const docked = renderToStaticMarkup(React.createElement(TutorialNote, { title: "先挪一张探索便签", docked: true }));
  assert.match(docked, /class="tutorial-card-space"[^>]*aria-hidden="true"/);
  assert.match(docked, /<aside class="tutorial-card"[^>]*data-docked="true"[^>]*aria-label="新手引导，使用方向键移动便签"[^>]*tabindex="0"/);
  assert.doesNotMatch(docked, /data-completed|tutorial-confetti/);

  const completed = renderToStaticMarkup(React.createElement(TutorialNote, {
    title: "已经完成",
    chapter: "第 4 步 · 已完成",
    completed: true,
    actions: React.createElement("button", { type: "button", className: "tutorial-action" }, "完成教程"),
  }));
  assert.match(completed, /data-completed="true"/);
  assert.match(completed, /class="tutorial-confetti"/);
  assert.match(completed, /class="tutorial-badge"><svg[^>]*><path d="m5 12 4\.5 4\.5L19 7"/);
  assert.match(completed, /第 4 步 · 已完成/);
});

function renderGuide(cue, chapter = 2, track) {
  return renderToStaticMarkup(React.createElement(TutorialInstruction, {
    chapter, cue, track, onAcknowledge() {},
  }));
}

test("math and passion guides carry their opening questions through the recorded choices and results", () => {
  const mathGuide = (cue) => renderGuide(cue, 2, math.id);
  assert.match(mathGuide({ kind: "workspace-split" }), /第一天该复习什么/);
  assert.match(mathGuide({ kind: "results-intro" }), /时间不够，只想先过关.*阿米/);
  assert.match(mathGuide({ kind: "checkpoint", checkpoint: "questions" }), /考前清单.*考哪一场、还剩多久、手上有哪些材料/);
  assert.match(mathGuide({ kind: "notes-intro" }), /期末考.*一个月以上.*课本和平时作业题.*四周清单/);

  const passionGuide = (cue) => renderGuide(cue, 2, sampled.id);
  assert.match(passionGuide({ kind: "workspace-split" }), /真做起来还愿意继续吗/);
  assert.match(passionGuide({ kind: "results-intro" }), /想到就想去做的冲动.*大把时间也不后悔.*阿砚/);
  assert.match(passionGuide({ kind: "checkpoint", checkpoint: "context" }), /每周留了五个小时.*陶艺.*写文章.*继续/);
  assert.match(passionGuide({ kind: "notes-intro" }), /先盘点.*做着不烦的.*做完有点小得意.*绝对受不了/);
});

test("tutorial instructions only provide reading acknowledgements", () => {
  const examples = renderGuide({ kind: "examples" }, 1);
  assert.match(examples, /第一节 · 发送.*选一个示例开始/);
  assert.doesNotMatch(examples, /<button/);
  const model = renderGuide({ kind: "model" }, 1);
  assert.match(model, /第一节 · 发送/);
  assert.match(model, /DeepSeek/);
  assert.deepEqual([...model.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((entry) => entry[1]), ["我知道了"]);
  const splitCue = renderGuide({ kind: "workspace-split" }, 2);
  assert.match(splitCue, /第二节 · 探索/);
  assert.match(splitCue, /先看一眼探索页的左右分工/);
  assert.deepEqual([...splitCue.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((entry) => entry[1]), ["开始探索"]);
  const canvasZone = renderToStaticMarkup(React.createElement(TutorialSplitPane, { zone: "canvas" }));
  assert.match(canvasZone, /data-zone="canvas"/);
  assert.match(canvasZone, /探索画布.*画布的职责.*把问题铺成可点选的卡片桌面/);
  assert.doesNotMatch(canvasZone, /<button/);
  const agentZone = renderToStaticMarkup(React.createElement(TutorialSplitPane, { zone: "agent", question: "高数到底要怎么学？" }));
  assert.match(agentZone, /高数到底要怎么学？/);
  assert.match(agentZone, /data-zone="agent"/);
  assert.match(agentZone, /Agent 侧栏.*Agent 的职责.*负责拆题、检索与汇报进度/);
  assert.doesNotMatch(agentZone, /<button|进度暂未确认/);
  const canvasIntro = renderGuide({ kind: "canvas-intro" });
  assert.match(canvasIntro, /第二节 · 探索/);
  assert.match(canvasIntro, /画布上出现卡片了/);
  assert.match(canvasIntro, /Agent.*产出/);
  assert.match(canvasIntro, /点击交互/);
  const sources = renderGuide({ kind: "riemann-sources" });
  assert.match(sources, /情境设定.*2026 年 12 月 1 日.*Active/);
  assert.match(sources, /https:\/\/alpo\.ge\/remark\.pdf.*https:\/\/math\.mit\.edu\/~drew\/grh\/.*https:\/\/www\.claymath\.org\/millennium\/riemann-hypothesis\//);
  assert.deepEqual([...canvasIntro.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((entry) => entry[1]), ["我知道了"]);
  const results = renderGuide({ kind: "results-intro" });
  assert.match(results, /素纸便签.*彩色明信片/);
  assert.deepEqual([...results.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((entry) => entry[1]), ["继续"]);
  const choosing = renderGuide({ kind: "branch", branch: { id: "where", label: "热爱该放在哪个位置" } });
  assert.match(choosing, /第二节 · 探索/);
  assert.match(choosing, /点高亮的「热爱该放在哪个位置」/);
  for (const cue of [
    ...["examples", "reasoning-slider", "first-send", "return"].map((kind) => ({ kind })),
    { kind: "watch", turn: 1 }, { kind: "watch", turn: 3 }, { kind: "stage", card: "thought" },
    { kind: "stage", card: "question" }, { kind: "send", nextTurn: 4 }, { kind: "continuation", label: "继续盘点" },
    { kind: "question-choice", itemId: "exam", option: "期末考", multiple: false },
  ]) {
    assert.doesNotMatch(renderGuide(cue), /<button|data-tutorial-highlight/);
  }
  const notes = renderGuide({ kind: "notes-intro", title: "四周清单" });
  assert.match(notes, /参考文档.*四周清单.*展开全部.*继续探索的邀约/);
  assert.deepEqual([...notes.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((entry) => entry[1]), ["我知道了"]);
  assert.doesNotMatch(notes, /顶栏高亮的「地图」/);
  const handoff = renderGuide({ kind: "map-entry" });
  assert.match(handoff, /点顶栏高亮的「地图」/);
  assert.doesNotMatch(handoff, /<button/);
  const extract = renderGuide({ kind: "atlas", progress: { kind: "extract", folderId: "folder", title: "我的探索" }, place: "高数" }, 3);
  assert.match(extract, /第三节 · 整理地图/);
  assert.doesNotMatch(extract, /<button/);
  const complete = renderGuide({ kind: "atlas", progress: { kind: "complete" } }, 3);
  assert.match(complete, /data-completed="true"/);
  assert.match(complete, /第三节 · 已完成/);
  assert.match(complete, /核心篇已完成/);
  assert.match(complete, /点击「完成教程」，回到正式工作台的「探索」页/);
  assert.deepEqual([...complete.matchAll(/<button[^>]*>(?:<svg[^>]*>.*?<\/svg>)?(.*?)<\/button>/g)].map((entry) => entry[1]), ["完成教程"]);
  const send = renderToStaticMarkup(React.createElement(ComposerSendButton, { disabled: false, highlightSend: true, title: "发送消息" }));
  assert.match(send, /aria-label="发送消息" data-tutorial-highlight="accent"/);
});

test("the home composer has real example and reasoning controls alongside the fixed model", () => {
  const render = (cue, home = {}) => renderToStaticMarkup(React.createElement(TutorialComposer, {
    cue, canSend: false, staged: [], unavailableItems: new Set(), busy: false,
    onSubmit() {}, onRemove() {},
    home: { level: "off", canChoose: cue === "examples", reasoningEnabled: cue.startsWith("reasoning"),
      reasoningOpen: cue === "reasoning-slider", onChoose() {}, onReasoningOpen() {}, onLevel() {}, ...home },
  }));
  const examples = render("examples");
  assert.match(examples, /点下方任一张卡片，自动填入示例/);
  assert.doesNotMatch(examples, /class="tutorial-track" disabled/);
  assert.match(examples, /aria-label="选择教程示例" data-tutorial-highlight="target".*我花了五年去研究黎曼猜想，结果发现被claude证明了.*高数到底要怎么学？.*人一定要找到自己热爱的事吗？/);
  assert.doesNotMatch(examples, /推荐案例/);
  const model = render("model", { id: "tutorial-passion" });
  assert.match(model, /<textarea[^>]*>人一定要找到自己热爱的事吗？<\/textarea>/);
  assert.match(model, /<button type="button" class="tutorial-model" data-tutorial-highlight="target">DeepSeek<\/button>/);
  assert.match(render("reasoning-trigger"), /class="reasoning-trigger"[^>]*data-tutorial-highlight="target"[^>]*><span>思考强度<\/span><strong>无/);
  const slider = render("reasoning-slider");
  assert.match(slider, /role="slider"[^>]*aria-valuetext="无"/);
  assert.doesNotMatch(slider, /role="slider"[^>]*data-tutorial-highlight=/);
  assert.match(slider, /class="reasoning-tick" data-tutorial-highlight="tick"[^>]*><span>高<\/span>/);
  assert.equal((slider.match(/data-tutorial-highlight/g) ?? []).length, 1);
  const pausedInSplit = renderToStaticMarkup(React.createElement(TutorialComposer, {
    inResearch: true, cue: "workspace-split", canSend: false, staged: [], unavailableItems: new Set(), busy: false,
    onSubmit() {}, onRemove() {},
  }));
  assert.match(pausedInSplit, /认清左右分工后，点教程便签上的「开始探索」/);
  assert.match(pausedInSplit, /class="primary send-button"[^>]*disabled=""[^>]*title="点教程便签上的「开始探索」"/);
});

test("the next-action ring attaches to the actual thought branch and stage button", () => {
  const branches = [{ id: "life", label: "没有热爱也能过" }, { id: "where", label: "热爱该放在哪个位置" }];
  const thought = { id: "sample", version: 1, title: "「热爱」和「必须」可以分开算", intro: "", branches };
  const render = (guide) => renderToStaticMarkup(React.createElement(CanvasThoughtCard, {
    thought, guide, disabled: false, submitting: false, error: "",
  }));
  const choosing = render({ choices: [], onChoose() {}, allowBranch: "where", highlightBranch: "where", canStage: false });
  assert.match(choosing, /<button[^>]*data-tutorial-highlight="target"[^>]*><span class="thought-choice-label">热爱该放在哪个位置/);
  assert.match(choosing, /<button[^>]*disabled=""[^>]*><span class="thought-choice-label">没有热爱也能过/);
  assert.equal((choosing.match(/data-tutorial-highlight/g) ?? []).length, 1);

  const staging = render({ choices: ["where"], onChoose() {}, canStage: true, highlightStage: true });
  assert.match(staging, /<button[^>]*aria-pressed="true"[^>]*><span class="thought-choice-label">热爱该放在哪个位置/);
  assert.match(staging, /<button type="submit" data-tutorial-highlight="target">暂存想法/);
  assert.equal((staging.match(/data-tutorial-highlight/g) ?? []).length, 1);
  assert.doesNotMatch(render(), /data-tutorial-highlight/);
});

test("card navigation attaches the green ring to the visible group, person and real back buttons", () => {
  const { cards } = tutorialLessonTargets(sampled);
  const controls = [/group-postcard/, /person-postcard/, /返回人物卡片/, /返回类别卡片/];
  for (const [index, step] of cards.entries()) {
    const gallery = renderToStaticMarkup(React.createElement(ExperienceGallery, {
      title: sampled.title, collection: tutorialTurnCanvas(sampled.turns[1]), finished: true,
      navigation: { view: step.from, allowed: step.to, highlighted: step.to, onChange() {} },
    }));
    const highlights = gallery.match(/<button[^>]*data-tutorial-highlight="target"[^>]*>.*?<\/button>/g) ?? [];
    assert.equal(highlights.length, 1);
    assert.match(highlights[0], controls[index]);
    assert.doesNotMatch(highlights[0], /disabled=""/);
  }
});

test("the green ring stays on the recorded Continuation and Question controls", () => {
  for (const script of [math, sampled]) {
    const continuation = tutorialTurnCanvas(script.turns[1]).continuations[0];
    const { direction } = tutorialLessonTargets(script).submissions[1];
    const html = renderToStaticMarkup(React.createElement(CanvasContinuationCard, {
      continuation, guide: { directionId: direction.id }, disabled: false, submitting: false,
    }));
    const [target, ...otherTargets] = html.match(/<button[^>]*data-tutorial-highlight="target"[^>]*>.*?<\/button>/g);
    assert.equal(otherTargets.length, 0);
    assert.ok(target.includes(direction.label));
    assert.doesNotMatch(target, /disabled/);
    assert.match(html, /<textarea[^>]*disabled=""/);
  }
  const question = tutorialTurnCanvas(math.turns[2]).questions[0];
  const render = (guide, draftFor) => renderToStaticMarkup(React.createElement(CanvasQuestionCard, {
    question, guide, draftFor, onDraftForChange() {}, disabled: false, submitting: false,
  }));
  const first = render({ itemId: "exam", option: "期末考", canStage: false });
  assert.match(first, /<label[^>]*data-tutorial-highlight="target"[^>]*>.*?<span>期末考<\/span>/);
  assert.match(first, /<input type="radio" disabled=""[^>]*\/><span>补考<\/span>/);
  assert.match(first, /aria-label="下一题" disabled=""/);
  const answers = math.turns[2].submission.actions[0].answers;
  const staged = render({ itemId: "stuff", canStage: true },
    (id) => ({ choices: [].concat(answers[id]), custom: "" }));
  assert.match(staged, /<button type="submit" data-tutorial-highlight="target">暂存回答/);
  assert.equal((staged.match(/data-tutorial-highlight/g) ?? []).length, 1);
});

test("tutorial responsive rules live only in tutorial.css", () => {
  const workbench = readFileSync(new URL("../app/styles/workbench.css", import.meta.url), "utf8");
  assert.ok(!workbench.includes(".tutorial-card"));
  assert.ok(!workbench.includes(".tutorial-title"));
  assert.ok(!workbench.includes(".tutorial-body"));
});

test("the global button base no longer injects an active transform", () => {
  const tokens = readFileSync(new URL("../app/styles/tokens.css", import.meta.url), "utf8");
  assert.ok(tokens.includes(":where(button)"));
  assert.ok(!tokens.includes("button:active"));
  assert.ok(tokens.includes(".primary:active"));
});

test("ViewedPeoplePanel split layout integrates the scrollable preview window with a soft author footer", () => {
  const cardA = {
    id: "exp-1",
    groupId: "g-mirror",
    title: "先拆掉「一碰就上瘾」的误区",
    nickname: "阿砚",
    personLabel: "三十多岁在舒适区里找天赋",
    identity: "转型期产品经理",
    summary: "重新用好奇心试错的小总结",
    relevance: "贴合你挑选的标准",
    sections: [{ heading: "卡住的地方", text: "工作变得重复且缺乏反馈。" }],
    source: {
      ref: "src-1",
      title: "三十多岁，工作进入舒适区后开始想找天赋",
      author: "撬动人生下半场",
      url: "https://www.zhihu.com/question/123/answer/456",
      excerpt: "这是来源原文摘录内容。",
    },
  };
  const cardB = {
    ...cardA,
    id: "exp-2",
    groupId: "g-solution",
    title: "每周留五小时做没用但好奇的事",
    source: { ...cardA.source, url: "javascript:alert(1)", author: "" },
  };
  const people = [{
    visit: { conversationId: "conv-1", personKey: "k-1", cardId: "exp-1", viewedAt: 1700000000000 },
    title: "一定要找到热爱的事吗",
    branchId: "original",
    cards: [{ item: cardA, role: "mirror" }, { item: cardB, role: "solution" }],
  }];

  const splitHtml = renderToStaticMarkup(React.createElement(ViewedPeoplePanel, {
    people,
    loading: false,
    error: "",
    layout: "split",
    onLayout() {},
    onRead() {},
    onOpenExploration() {},
    onFavorite() {},
    isSaved: () => true,
  }));
  assert.match(splitHtml, /class="[^"]*\brevisit-preview-window(?:\s|")/);
  assert.match(splitHtml, /class="revisit-preview-head"[\s\S]*?阿砚[\s\S]*?aria-label="当时怎么卡住"[^>]*><span>当时<\/span>[\s\S]*?aria-label="后来怎么走"[^>]*><span>后来<\/span>[\s\S]*?已收藏/);
  assert.doesNotMatch(splitHtml, /阅读昵称|三十多岁在舒适区里找天赋/);
  assert.match(splitHtml, /class="revisit-preview-scroll"[^>]*tabindex="0"/);
  assert.match(splitHtml, /class="revisit-author-foot"[\s\S]*?原文作者[\s\S]*?<a class="revisit-author-name is-link" href="https:\/\/www\.zhihu\.com\/question\/123\/answer\/456"[^>]*><span>撬动人生下半场<\/span>[\s\S]*?回到原探索[\s\S]*?class="revisit-reach-action is-toned"[^>]*>[\s\S]*?查看知乎原文/);
  assert.doesNotMatch(splitHtml, /查看来源摘录|class="letter-source"/);

  const singleActionPerson = [{ ...people[0], cards: [{ item: cardB, role: "solution" }] }];
  const unsafeUrlHtml = renderToStaticMarkup(React.createElement(ViewedPeoplePanel, {
    people: singleActionPerson,
    loading: false,
    error: "",
    layout: "split",
    onLayout() {},
    onRead() {},
    onOpenExploration() {},
    isSaved: () => false,
  }));
  assert.match(unsafeUrlHtml, /<strong class="revisit-author-name">知乎分享者<\/strong>/);
  assert.match(unsafeUrlHtml, /回到原探索/);
  assert.doesNotMatch(unsafeUrlHtml, /查看知乎原文|revisit-author-name is-link/);

  const cardsHtml = renderToStaticMarkup(React.createElement(ViewedPeoplePanel, {
    people,
    loading: false,
    error: "",
    layout: "cards",
    onLayout() {},
    onRead() {},
    onOpenExploration() {},
    isSaved: () => false,
  }));
  assert.match(cardsHtml, /postcard-grid revisit-list/);
  assert.doesNotMatch(cardsHtml, /revisit-preview-window|revisit-author-foot/);

  const consultHtml = renderToStaticMarkup(React.createElement(ViewedPeoplePanel, {
    people,
    loading: false,
    error: "",
    layout: "split",
    onLayout() {},
    onRead() {},
    onOpenExploration() {},
    onConsult() {},
    isSaved: () => true,
  }));
  assert.match(consultHtml, /class="revisit-preview-head"[\s\S]*?revisit-head-consult[\s\S]*?写消息给作者/);
  assert.match(consultHtml, /class="revisit-author-foot"[\s\S]*?paper-action is-primary revisit-consult-action[\s\S]*?写消息给作者/);

  const detailHtml = renderToStaticMarkup(React.createElement(ExperienceDetail, {
    item: cardA,
    onBack() {},
    headingRef: { current: null },
  }));
  assert.match(detailHtml, /<header class="letter-heading">[\s\S]*?<h1[^>]*>先拆掉「一碰就上瘾」的误区<\/h1>[\s\S]*?<p class="letter-intro">/);
  assert.match(detailHtml, /class="letter-source"/);
  assert.doesNotMatch(detailHtml, /letter-consult-action/);

  const detailWithConsultHtml = renderToStaticMarkup(React.createElement(ExperienceDetail, {
    item: cardA,
    onBack() {},
    onConsult() {},
    headingRef: { current: null },
  }));
  assert.match(detailWithConsultHtml, /class="letter-nav"[\s\S]*?letter-consult-action[\s\S]*?写消息给作者/);
  assert.match(detailWithConsultHtml, /class="letter-source"[\s\S]*?letter-consult-action[\s\S]*?写消息给作者/);

  const detailNoAuthorHtml = renderToStaticMarkup(React.createElement(ExperienceDetail, {
    item: cardB,
    onBack() {},
    onConsult() {},
    headingRef: { current: null },
  }));
  assert.doesNotMatch(detailNoAuthorHtml, /letter-consult-action/);

  const richDetailHtml = renderToStaticMarkup(React.createElement(ExperienceDetail, {
    item: {
      ...cardA,
      personLabel: "跨境电商美工，三年没画",
      identity: "跨境电商美工",
      tags: ["九点下班", "三年没画"],
      sections: [{
        heading: "转折点",
        text: "连续**三年没画**后，重新把每周六下午留给自己。\n\n她说：「先让笔重新动起来。」",
      }],
    },
    role: "mirror",
    groupTitle: "先看看处境相似的人",
    onBack() {},
    headingRef: { current: null },
  }));
  assert.match(richDetailHtml, /data-role="mirror"/);
  assert.match(richDetailHtml, /class="letter-role-kicker">相似处境 · 当时的经历/);
  assert.match(richDetailHtml, /class="letter-group-crumb">类别：先看看处境相似的人/);
  assert.match(richDetailHtml, /class="letter-tags"[^>]*><span>九点下班<\/span><span>三年没画<\/span>/);
  assert.equal((richDetailHtml.match(/跨境电商美工/g) ?? []).length, 1);
  assert.match(richDetailHtml, /class="letter-markdown"[\s\S]*?<p>连续<strong>三年没画<\/strong>后，重新把每周六下午留给自己。<\/p>[\s\S]*?<p>她说：「先让笔重新动起来。」<\/p>/);
  assert.match(richDetailHtml, /class="[^"]*\bletter-excerpt-toggle\b[^"]*"[\s\S]*?查看来源摘录/);
});

test("partitionViewedPeople pins saved people, keeps recent stream with grace threshold, and preserves sticky items", () => {
  const makePerson = (index, savedCardId) => ({
    visit: { conversationId: `conv-${Math.floor(index / 4)}`, personKey: `p-${index}`, cardId: `c-${index}`, viewedAt: 1000 - index },
    title: `探索 ${Math.floor(index / 4)}`,
    branchId: "original",
    cards: [{
      role: "general",
      item: {
        id: savedCardId ?? `c-${index}`,
        groupId: "g",
        title: `标题 ${index}`,
        nickname: `人物${index}`,
        summary: "摘要",
        relevance: "关联",
        sections: [],
        source: { ref: `src-${index}`, title: "原文", author: "作者", url: "https://www.zhihu.com/question/1/answer/1", excerpt: "" },
      },
    }],
  });
  const people = Array.from({ length: 20 }, (_, index) => makePerson(index));
  const savedSet = new Set(["c-18", "c-19"]);
  const isPinned = (target) => target.cards.some(({ item }) => savedSet.has(item.id));

  // 18 unpinned people in split mode: 15 + 3 grace -> show all 18 without load-more
  const withinGrace = partitionViewedPeople({
    people,
    isPinned,
    layout: "split",
    recentLimit: 15,
    pinnedExpanded: false,
  });
  assert.deepEqual(withinGrace.pinned.map(({ visit }) => visit.personKey), ["p-18", "p-19"]);
  assert.equal(withinGrace.recent.length, 18);
  assert.equal(withinGrace.hasMoreRecent, false);

  // 19 unpinned people (> 15 + 3 grace) -> cap at 15 and report remaining
  const manyPeople = Array.from({ length: 21 }, (_, index) => makePerson(index));
  const overGrace = partitionViewedPeople({
    people: manyPeople,
    isPinned,
    layout: "split",
    recentLimit: 15,
    pinnedExpanded: false,
  });
  assert.equal(overGrace.pinned.length, 2);
  assert.equal(overGrace.recent.length, 15);
  assert.equal(overGrace.remainingLocalRecentCount, 4);
  assert.equal(overGrace.hasMoreRecent, true);

  // Cards layout caps at 9 when > 12 unpinned items, and caps pinned at 6 when > 8
  const manySaved = Array.from({ length: 24 }, (_, index) => makePerson(index));
  const bigSavedSet = new Set(Array.from({ length: 9 }, (_, index) => `c-${index + 15}`));
  const cardsPartition = partitionViewedPeople({
    people: manySaved,
    isPinned: (target) => target.cards.some(({ item }) => bigSavedSet.has(item.id)),
    layout: "cards",
    recentLimit: 9,
    pinnedExpanded: false,
  });
  assert.equal(cardsPartition.allPinnedCount, 9);
  assert.equal(cardsPartition.pinned.length, 6);
  assert.equal(cardsPartition.hiddenPinnedCount, 3);
  assert.equal(cardsPartition.recent.length, 9);
  assert.equal(cardsPartition.remainingLocalRecentCount, 6);

  // Unfavoriting an older item keeps it visible via stickyKeys without breaking recentLimit
  const sticky = partitionViewedPeople({
    people: manyPeople,
    isPinned: () => false,
    layout: "split",
    recentLimit: 15,
    pinnedExpanded: false,
    stickyKeys: new Set([JSON.stringify(["conv-4", "p-19"])]),
  });
  assert.equal(sticky.recent.length, 16);
  assert.equal(sticky.recent.at(-1).visit.personKey, "p-19");
});

function assertTicketOpenButtons(markup, count) {
  const buttons = [...markup.matchAll(/<button\b[^>]*class="favorite-entry-main"[^>]*>([\s\S]*?)<\/button>/g)];
  assert.equal(buttons.length, count);
  for (const [, content] of buttons) {
    assert.match(content, /<time\b[\s\S]*?favorite-entry-chevron/);
    assert.doesNotMatch(content, /favorite-entry-action/);
  }
}

test("ViewedPeoplePanel renders pinned favorites first and caps initial recent lists in both layouts", () => {
  const makePerson = (index) => ({
    visit: { conversationId: "conv", personKey: `k-${index}`, cardId: `card-${index}`, viewedAt: 2000 - index },
    title: "主题探索",
    branchId: "original",
    cards: [{
      role: "general",
      item: {
        id: `card-${index}`,
        groupId: "g",
        title: `标题 ${index}`,
        nickname: `阿${index}`,
        summary: "摘要",
        relevance: "关联",
        sections: [],
        source: { ref: `s-${index}`, title: "来源", author: "作者", url: "https://www.zhihu.com/question/1/answer/1", excerpt: "" },
      },
    }],
  });
  const people = Array.from({ length: 20 }, (_, index) => makePerson(index));
  const isSaved = (_person, item) => item.id === "card-19";

  const splitHtml = renderToStaticMarkup(React.createElement(ViewedPeoplePanel, {
    people,
    loading: false,
    error: "",
    layout: "split",
    onLayout() {},
    onRead() {},
    onOpenExploration() {},
    isSaved,
    hasMore: true,
    totalCount: 30,
  }));
  assert.match(splitHtml, /30 位人物/);
  assert.match(splitHtml, /aria-label="已收藏的人物"[\s\S]*?阿19[\s\S]*?aria-label="最近看过的人物"/);
  assert.match(splitHtml, /加载更多（还有 14 位）/);
  // Default selected person in split mode should be the pinned item at the top of the rail
  assert.match(splitHtml, /class="revisit-preview-head"[\s\S]*?阿19/);

  const cardsHtml = renderToStaticMarkup(React.createElement(ViewedPeoplePanel, {
    people,
    loading: false,
    error: "",
    layout: "cards",
    onLayout() {},
    onRead() {},
    onOpenExploration() {},
    onConsult() {},
    isSaved,
  }));
  // When < 3 pinned items in cards mode, pinned renders as full-width ticket strip + 9 recent postcards below
  assert.match(cardsHtml, /class="revisit-pinned-tickets"[\s\S]*?阿19[\s\S]*?写信/);
  assertTicketOpenButtons(cardsHtml, 1);
  assert.equal((cardsHtml.match(/class="[^"]*\bperson-postcard(?:\s|")/g) ?? []).length, 9);
  assert.match(cardsHtml, /revisit-postcard-consult[\s\S]*?写信/);
  assert.match(cardsHtml, /加载更多（还有 10 位）/);
});

test("FavoritesPanel exposes the letters tab and LettersPanel renders uniform tickets with copy/source docks", () => {
  function FirstLettersRender() {
    const state = useConsultations("acct", true, true, {});
    return React.createElement(LettersPanel, { ...state, connected: true, onOpen() {} });
  }
  const coldHtml = renderToStaticMarkup(React.createElement(FirstLettersRender));
  assert.match(coldHtml, /正在打开写信记录/);
  assert.doesNotMatch(coldHtml, /写过的信会集中留在这里/);
  const failedHtml = renderToStaticMarkup(React.createElement(LettersPanel, {
    items: [], loading: false, error: "写信记录暂未读取，请稍后重试。", connected: true, onOpen() {}, onSync() {},
  }));
  assert.match(failedHtml, /写信记录暂未读取[\s\S]*?>重试<\/button>/);
  assert.doesNotMatch(failedHtml, /写过的信会集中留在这里/);

  const lettersHtml = renderToStaticMarkup(React.createElement(LettersPanel, {
    items: [{
      target: { conversationId: "c1", branchId: "original", cardId: "p1" },
      exploration: "一定要找到热爱的事吗",
      personName: "阿砚",
      experienceTitle: "先拆掉「一碰就上瘾」的误区",
      author: "撬动人生下半场",
      sourceUrl: "https://www.zhihu.com/question/1/answer/2",
      portrait: "/avatars/line-bob.png",
      turnCount: 2,
      submittedAt: 1700000000000,
      draftPreview: "你好，看到你提到每周五小时试错……",
      latestDraft: "你好，看到你提到每周五小时试错，想进一步请教。",
    }, {
      target: { conversationId: "c2", branchId: "original", cardId: "p2" },
      exploration: "一定要找到热爱的事吗",
      personName: "米春",
      experienceTitle: "白天种地",
      author: "米春",
      sourceUrl: "https://www.zhihu.com/question/3/answer/4",
      portrait: "/avatars/line-waves.png",
      turnCount: 1,
      submittedAt: 1700000000000,
    }],
    loading: false,
    error: "",
    connected: true,
    onOpen() {},
  }));
  assert.doesNotMatch(lettersHtml, /2 位作者/);
  assert.equal((lettersHtml.match(/src="\/pathlab\/group-chat\/avatars\/\w+\.webp"/g) ?? []).length, 2);
  assert.match(lettersHtml, /favorite-ticket paper-tone is-letter[\s\S]*?阿砚[\s\S]*?致 撬动人生下半场[\s\S]*?2 轮 · 你好，看到你提到每周五小时试错[\s\S]*?复制/);
  assert.match(lettersHtml, /米春[\s\S]*?致作者[\s\S]*?暂未生成草稿[\s\S]*?href="https:\/\/www\.zhihu\.com\/question\/3\/answer\/4"[\s\S]*?原文/);
  assertTicketOpenButtons(lettersHtml, 2);

  const panelHtml = renderToStaticMarkup(React.createElement(FavoritesPanel, {
    entries: [],
    accountId: "acct",
    connected: true,
    loading: false,
    error: "",
    onRemove: async () => {},
    onOpenExploration() {},
    headingRef: { current: null },
    section: "letters",
    onSection() {},
    letters: React.createElement(LettersPanel, {
      items: [], loading: false, error: "", connected: true, onOpen() {},
    }),
  }));
  assert.match(panelHtml, /id="studio-page-title"[^>]*>工作室<\/h1>[\s\S]*?把旅途中带回来的收获，留在这张桌上细究/);
  assert.match(panelHtml, /工作室栏目"[\s\S]*?档案[\s\S]*?已收藏[\s\S]*?我看过的人[\s\S]*?我的信稿[\s\S]*?实验[\s\S]*?分身群聊/);
  assert.match(panelHtml, /class="studio-directory-link" aria-current="page">我的信稿/);
  assert.doesNotMatch(panelHtml, /studio-section-kicker/);
  assert.match(panelHtml, /studio-section-header[\s\S]*?<h2 id="favorites-title"[^>]*>我的信稿<\/h2>/);
  assert.doesNotMatch(panelHtml, /paper-switch-indicator/);
  assert.match(panelHtml, /写过的信会集中留在这里/);

  const studioGroupChatHtml = renderToStaticMarkup(React.createElement(FavoritesPanel, {
    entries: [],
    accountId: "acct",
    connected: true,
    loading: false,
    error: "",
    onRemove: async () => {},
    onOpenExploration() {},
    headingRef: { current: null },
    section: "group-chat",
    onSection() {},
    groupChat: React.createElement(GroupChatSurface, {
      showDescription: true,
    }, React.createElement("div", null, "room-body")),
  }));
  assert.match(studioGroupChatHtml, /studio-section-header[\s\S]*?<h2 id="favorites-title"[^>]*>分身群聊<\/h2>/);
  assert.doesNotMatch(studioGroupChatHtml, /class="group-chat-heading"/);

  // Style 3A exploration grouping + Style C right docks
  const groupedEntries = [
    {
      id: "f-exp", kind: "exploration", conversationId: "c1", exploration: "探索一",
      target: "exploration:c1", title: "探索一", text: "问题描述", createdAt: 100,
    },
    {
      id: "f-quote", kind: "quote", conversationId: "c1", exploration: "探索一",
      target: "reply:t1", title: "Agent 回复", text: "一句摘录", createdAt: 200,
    },
    {
      id: "f-person", kind: "person", conversationId: "c1", exploration: "探索一",
      target: "person:p1", title: "经历标题", text: "摘要", body: "正文", attribution: "作者甲 · 原文", createdAt: 300,
    },
    {
      id: "f-note", kind: "note", conversationId: "c1", exploration: "探索一",
      target: "note:n1", title: "三列盘点", text: "摘要", body: "## 清单\n- 条目", createdAt: 400,
    },
    {
      id: "f-unsaved-exp-quote", kind: "quote", conversationId: "c2", exploration: "探索二",
      target: "person:p2", title: "人物二", text: "另一句摘录", createdAt: 500,
    },
  ];
  const groups = groupFavoritesByExploration(groupedEntries);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].conversationId, "c2");
  assert.equal(groups[0].savedExploration, undefined);
  assert.equal(groups[1].conversationId, "c1");
  assert.equal(groups[1].savedExploration?.id, "f-exp");
  assert.deepEqual(groups[1].children.map((item) => item.kind), ["note", "person", "quote"]);
  assert.equal(favoriteNoteMarkdown({ title: "盘点", body: "## 小节\n正文" }), "# 盘点\n\n## 小节\n正文\n");
  assert.equal(favoriteNoteMarkdown({ title: "盘点", body: "# 自带标题\n正文" }), "# 自带标题\n正文\n");
  assert.equal(favoriteNoteFilename("三列/盘点:清单*"), "三列-盘点-清单-.md");

  const groupedHtml = renderToStaticMarkup(React.createElement(FavoritesPanel, {
    entries: groupedEntries,
    accountId: "acct",
    connected: true,
    loading: false,
    error: "",
    onRemove: async () => {},
    onOpenExploration() {},
    onConsultFavorite() {},
    onShareExploration() {},
    headingRef: { current: null },
    section: "favorites",
    onSection() {},
  }));
  // Unsaved exploration shows slim header with 回探索 ↗ and fold toggle, saved exploration shows 分享 dock without redundant pill
  assert.match(groupedHtml, /data-saved="false"[\s\S]*?探索二[\s\S]*?回探索 ↗/);
  assert.match(groupedHtml, /data-saved="true"[\s\S]*?探索一[\s\S]*?分享/);
  assertTicketOpenButtons(groupedHtml, 4);
  // Style C child docks for note, person (author only), and quote
  assert.match(groupedHtml, /整理笔记[\s\S]*?下载/);
  assert.match(groupedHtml, /经历 · 作者甲[\s\S]*?写信/);
  assert.match(groupedHtml, /src="\/pathlab\/group-chat\/avatars\/\w+\.webp"/);
  assert.doesNotMatch(groupedHtml, /经历 · 作者甲 · 原文/);
  assert.match(groupedHtml, /摘录 · Agent 回复[\s\S]*?复制/);
});

test("GroupChatPicker marks stagger indices, seat readiness, and arrow cues for motion", () => {
  const candidates = ["a", "b", "c"].map((id, index) => ({
    id,
    name: `分身${index + 1}`,
    title: `经历 ${index + 1}`,
    avatar: "/pathlab/group-chat/avatars/glasses.webp",
    available: true,
    paper: ["sage", "apricot", "mist"][index],
  }));
  const rooms = [{
    id: "room-1",
    members: candidates.slice(0, 2).map(({ id, name, avatar }) => ({ id, name, avatar })),
    ready: true,
    count: 3,
  }];

  const emptyPickHtml = renderToStaticMarkup(React.createElement(GroupChatSurface, {
    showDescription: true,
  }, React.createElement(GroupChatPicker, {
    rooms,
    candidates,
    selected: [],
    location: "账号内可见",
    confirmButton: { current: null },
    onToggle() {},
    onOpen() {},
    onCreate() {},
    onDelete() {},
  })));
  assert.match(emptyPickHtml, /class="group-chat-heading"[\s\S]*?分身群聊/);
  assert.match(emptyPickHtml, /--group-chat-index:0/);
  assert.match(emptyPickHtml, /--group-chat-index:2/);
  assert.match(emptyPickHtml, /--seat-index:0[\s\S]*?--seat-index:3/);
  assert.match(emptyPickHtml, /--group-chat-room-index:0/);
  assert.match(emptyPickHtml, /class="[^"]*\barrow-nudge\b/);
  assert.match(emptyPickHtml, /class="[^"]*\bgroup-chat-saved-chevron\b/);
  assert.doesNotMatch(emptyPickHtml, /group-chat-selection[^>]*data-ready="true"/);

  const readyPickHtml = renderToStaticMarkup(React.createElement(GroupChatPicker, {
    rooms: [...rooms, { ...rooms[0], id: "room-2" }],
    candidates,
    selected: ["a", "b"],
    openingRoomId: "room-1",
    location: "账号内可见",
    confirmButton: { current: null },
    onToggle() {},
    onOpen() {},
    onCreate() {},
    onDelete() {},
  }));
  assert.match(readyPickHtml, /group-chat-selection paper-card" aria-label="组群进度" data-ready="true"/);
  assert.match(readyPickHtml, /role="status">正在打开「/);
  assert.equal((readyPickHtml.match(/class="group-chat-saved-room" aria-disabled="true"/g) ?? []).length, 1);
  assert.equal((readyPickHtml.match(/class="group-chat-saved-room"(?! aria-disabled| disabled)/g) ?? []).length, 1);
});

test("group chat setup shows the saved identity once and keeps the active draft visible", () => {
  const experience = "他在社区图书馆做了两年志愿者，最初每周末帮忙整理归还的书，后来学着给来借书的孩子推荐读物。遇到图书馆搬迁，他和几位志愿者把借阅需求记下来，分批整理藏书，在临时场地恢复周末开放，并一直做到新馆启用。";
  const voice = "聊起志愿活动时习惯先讲一件亲手做过的小事。";
  const persona = { name: "小林", avatar: "/pathlab/group-chat/avatars/glasses.webp", title: "社区图书馆" };
  const html = renderToStaticMarkup(React.createElement(GroupChatRoomView, {
    room: {
      id: "room-1", started: false, messages: [],
      members: [
        { ...persona, id: "a", identity: `原文经历\n${experience}\n\n原文依据\n旧版保存的长引文。\n\nAI 演绎\n${voice}` },
        { ...persona, id: "b", name: "小方", identity: "" },
      ],
      attempts: [{ id: "attempt-a", stage: "identity", member: "a", outcome: "已写入", model: "", reason: "",
        process: { write: { status: "saved", experience, voice } } }],
    },
    identityWriting: true,
    identityProcess: { write: { status: "draft", experience: "小方正在整理旧手稿。" } },
    onBack() {}, onStart() {}, onSend() {},
  }));
  assert.equal(html.split(experience).length - 1, 1);
  assert.equal(html.split(voice).length - 1, 1);
  assert.ok(html.includes(`原文经历\n${experience}\n\nAI 演绎\n${voice}`));
  assert.doesNotMatch(html, /旧版保存的长引文/);
  assert.match(html, /已保存/);
  assert.match(html, /正在起草[\s\S]*小方正在整理旧手稿/);
});

test("startPaperReveal transitions pending to playing after two frames and respects reduced motion", async () => {
  const previousWindow = globalThis.window;
  let reduced = false;
  const frames = new Map();
  let nextFrameId = 0;
  let resolveAnimation;
  const animationFinished = new Promise((resolve) => { resolveAnimation = resolve; });
  globalThis.window = {
    matchMedia: () => ({ matches: reduced }),
    requestAnimationFrame: (callback) => {
      const id = ++nextFrameId;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id) => { frames.delete(id); },
  };
  try {
    const element = {
      dataset: {},
      getAnimations: () => [{
        effect: { getComputedTiming: () => ({ endTime: 400 }) },
        finished: animationFinished,
      }],
    };
    const cleanup = startPaperReveal(element);
    assert.equal(element.dataset.reveal, "pending");
    assert.equal(frames.size, 1);
    const [outerId, outerCb] = [...frames.entries()][0];
    frames.delete(outerId);
    outerCb(0);
    assert.equal(element.dataset.reveal, "pending");
    assert.equal(frames.size, 1);
    const [innerId, innerCb] = [...frames.entries()][0];
    frames.delete(innerId);
    innerCb(16);
    assert.equal(element.dataset.reveal, "playing");
    resolveAnimation();
    await animationFinished;
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(element.dataset.reveal, undefined);
    cleanup?.();

    reduced = true;
    const reducedElement = { dataset: {}, getAnimations: () => [] };
    assert.equal(startPaperReveal(reducedElement), undefined);
    assert.equal(reducedElement.dataset.reveal, undefined);
  } finally {
    globalThis.window = previousWindow;
  }
});

test("canvas navigation keeps both fold faces on one rigid turn and hands off under an opaque sheet", async () => {
  const bounds = { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 };
  const root = { clientWidth: 800, clientHeight: 600 };
  const preference = Object.assign(new EventTarget(), { matches: false });
  const effects = [];
  const animate = (frames, options) => {
    let finish;
    const finished = new Promise((resolve) => { finish = resolve; });
    effects.push({ frames, options, finish });
    return { cancel: finish, finished };
  };
  const fakeNode = (rect = bounds) => ({
    clientWidth: rect.width, clientHeight: rect.height, animate,
    children: [],
    style: { setProperty() {} }, dataset: {}, classList: { add() {} },
    getBoundingClientRect: () => rect,
    append(...nodes) {
      this.children.push(...nodes);
      for (const node of nodes) node.parentElement = this;
    },
    remove() { this.parentElement.children = this.parentElement.children.filter((node) => node !== this); },
    removeAttribute() {}, querySelector: () => null, querySelectorAll: () => [],
    cloneNode: () => fakeNode(rect),
  });
  const group = { querySelectorAll: () => [{ animate }] };
  const studioBody = { animate, querySelector: () => null };
  const letter = {
    ...fakeNode(bounds),
    querySelectorAll: (selector) => selector.startsWith(".letter-heading") ? [fakeNode()] : [],
  };
  const nodes = {
    ":scope > .group-page": group,
    ":scope > .experience-letter": letter,
    ".experience-letter": letter,
    ".revisit-reader": letter,
    ".revisit-rail": group,
    ".revisit-preview-scroll > .experience-letter": studioBody,
    "#person-one": fakeNode({ x: 50, y: 60, left: 50, top: 60, right: 290, bottom: 340, width: 240, height: 280 }),
  };
  const workspace = {
    ...fakeNode(), parentElement: root, clientLeft: 0, clientTop: 0,
    querySelector: (selector) => nodes[selector] ?? null,
  };
  const style = {
    "--dur-paper-reveal": ".2s",
    "--dur-page": ".3s",
    "--dur-3": ".38s",
    "--dur-paper-fold": ".44s",
    "--ease-paper-fold": "cubic-bezier(.5, .05, .2, 1)",
  };
  const mocks = {
    window: Object.assign(new EventTarget(), { matchMedia: () => preference }),
    document: { documentElement: root, createElement: () => fakeNode() },
    CSS: { escape: (id) => id },
    DOMRect: class {
      constructor(x, y, width, height) {
        Object.assign(this, { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height });
      }
    },
    ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: (node) => ({
      width: `${node.clientWidth}px`, height: `${node.clientHeight}px`,
      getPropertyValue: (name) => style[name] ?? (name.startsWith("--ease-") ? "ease-out" : "0deg"),
    }),
  };
  const previous = Object.fromEntries(Object.keys(mocks).map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, mocks);
  try {
    for (const [turn, deal] of [[".3s", ".38s"], ["300ms", "380ms"]]) {
      Object.assign(style, { "--dur-page": turn, "--dur-3": deal });
      const motion = createExperienceMotion();
      motion.prepare(workspace, "category-one", { kind: "group" });
      const cleanup = motion.play(workspace, workspace, "category-one");
      cleanup?.();
      assert.deepEqual(effects.splice(0).map(({ options }) => [options.duration, options.delay]), [[300, 0], [380, 48]]);
    }
    for (const [kind, destination, startWidth, endWidth, outgoingAngle, incomingAngles] of [
      ["open", "person-one", "240px", "800px", "180deg", ["-180deg", "0deg"]],
      ["close", "category-one", "800px", "240px", "-180deg", ["180deg", "0deg"]],
    ]) {
      const origin = fakeNode();
      const motion = createExperienceMotion();
      motion.prepare(workspace, destination, { kind, cardId: "person-one" });
      const cleanup = motion.play(workspace, origin, destination);
      assert.equal(origin.children.length, 1);
      assert.equal(workspace.dataset.experiencePaperMotion, "true");
      const foldEffects = effects.splice(0);
      assert.equal(foldEffects.length, 8);
      const [size, shadow, outgoing, incoming, outgoingShade, incomingShade, edge, handoff] = foldEffects;
      assert.deepEqual([size, shadow, outgoing, incoming, outgoingShade, incomingShade, edge].map(({ options }) => options.duration),
        [440, 440, 440, 440, 440, 440, 440]);
      // 尺寸与两面共用一条曲线，纸面不会先原地转一截再滑动。
      assert.deepEqual(size.frames.map(({ width }) => width), [startWidth, endWidth]);
      assert.ok(size.frames.every((frame) => frame.offset === undefined && frame.easing === undefined));
      // 两面各只有首尾两帧、始终相差 180°，中途不再淡出或隐藏。
      for (const face of [outgoing, incoming]) {
        assert.equal(face.frames.length, 2);
        assert.equal(face.options.easing, style["--ease-paper-fold"]);
        assert.ok(face.frames.every((frame) => frame.opacity === undefined && frame.visibility === undefined && frame.easing === undefined));
      }
      assert(outgoing.frames[0].transform.endsWith("rotateY(0deg)"));
      assert(outgoing.frames.at(-1).transform.endsWith(`rotateY(${outgoingAngle})`));
      assert.deepEqual(incoming.frames.flatMap(({ transform }) => transform?.match(/rotateY\(([^)]+)\)$/)?.[1] ?? []), incomingAngles);
      // 背光的一侧随转角变暗，影子跟着纸面收窄，侧立时留一条纸边。
      assert.deepEqual(outgoingShade.frames, [{ opacity: 0 }, { opacity: 1 }]);
      assert.deepEqual(incomingShade.frames, [{ opacity: 1 }, { opacity: 0 }]);
      assert.deepEqual(shadow.frames.map(({ transform }) => transform.match(/scaleX\(([^)]+)\)/)[1]), ["1", ".7", ".05", ".7", "1"]);
      assert.deepEqual(edge.frames.map(({ opacity }) => opacity), [0, 1, 1, 0]);
      // 真实内容整段藏在纸面下面，落定后原位换上，不再有淡出又淡入的空档。
      assert.deepEqual(handoff.frames, [{ opacity: 0 }, { opacity: 0 }]);
      assert.equal(handoff.options.duration, 440);
      // 整封信笺都画在纸背上，卡片只多一层明暗。
      const frame = origin.children[0].children[0];
      const [postcardFace, letterFace] = kind === "open" ? [frame.children[1], frame.children[2]] : [frame.children[2], frame.children[1]];
      assert.equal(letterFace.children.length, 2);
      assert.equal(postcardFace.children.length, 1);
      if (kind === "open") {
        cleanup?.();
      } else {
        for (const effect of foldEffects) effect.finish();
        await new Promise(setImmediate);
      }
      assert.equal(origin.children.length, 0);
      assert.equal(workspace.dataset.experiencePaperMotion, undefined);
    }
    // 工作室的阅读页嵌在预览窗里：整张阅读页作为翻页的纸背，返回时落回人物卡片。
    const studioMotion = createExperienceMotion({
      letter: ".revisit-reader", closeSurface: ".revisit-rail", openSurface: ".revisit-reader",
      pairSurface: ".revisit-preview-scroll > .experience-letter",
    });
    studioMotion.prepare(workspace, "person-studio", { kind: "open", cardId: "person-one" });
    const stopOpen = studioMotion.play(workspace, fakeNode(), "person-studio");
    assert.equal(effects.splice(0).length, 8);
    stopOpen?.();
    studioMotion.prepare(workspace, "people", { kind: "close", cardId: "person-one" });
    const stopClose = studioMotion.play(workspace, fakeNode(), "people");
    assert.equal(effects.splice(0).length, 8);
    stopClose?.();
    for (const [direction, translate] of [[1, "11px 0"], [-1, "-11px 0"]]) {
      studioMotion.prepare(workspace, "studio-phase", { kind: "pair", direction });
      const stopPair = studioMotion.play(workspace, fakeNode(), "studio-phase");
      const [slide, ...otherEffects] = effects.splice(0);
      assert.deepEqual(otherEffects, []);
      assert.equal(slide.frames[0].translate, translate);
      assert.equal(slide.options.duration, 300);
      stopPair?.();
    }
    preference.matches = true;
    studioMotion.prepare(workspace, "studio-phase", { kind: "pair", direction: 1 });
    assert.equal(studioMotion.play(workspace, fakeNode(), "studio-phase"), undefined);
    assert.deepEqual(effects, []);
  } finally {
    Object.assign(globalThis, previous);
  }
});

test("PathLabLanding integrates spine overview and reordered chapters across nav, overview, and pinned scroll stage", () => {
  const { require: landingRequire, restore } = transpiledRequire(import.meta.url);
  const previousCss = Module._extensions[".css"];
  Module._extensions[".css"] = (module) => {
    module.exports = new Proxy({}, { get: (_, name) => String(name) });
  };
  try {
    const { default: PathLabLanding } = landingRequire("../components/pathlab-landing/index.tsx");
    const html = renderToStaticMarkup(React.createElement(PathLabLanding, { workspaceHref: "/app" }));
    assert.match(html, /href="#questions"[^>]*>探索<[\s\S]*?href="#letter"[^>]*>写信<[\s\S]*?href="#group-chat"[^>]*>群聊<[\s\S]*?href="#next-stop"[^>]*>下一站</);
    const hero = html.match(/<section[^>]*data-pl-stage="hero"[\s\S]*?<\/section>/)?.[0] ?? "";
    assert.match(hero, /按你的处境对照知乎真实亲历，<br\/>长出一份有出处的画布与计划。/);
    assert.match(hero, /每条经验带知乎出处，不编故事/);
    assert.match(hero, /href="\/app"[^>]*>(?:<span>)?进入 PathLab/);
    assert.match(hero, /想换条路[\s\S]*?喜欢，但不擅长[\s\S]*?没有大目标/);
    assert.doesNotMatch(hero, /先不急着找答案|PathLab 帮你处理的四种处境|每个标记，都是一个问题/);
    assert.match(html, /01<\/span>[\s\S]*?<h3>探索<\/h3>[\s\S]*?获得<\/b>一份有知乎出处的参考文档/);
    assert.match(html, /02<\/span>[\s\S]*?<h3>写信<\/h3>[\s\S]*?带走<\/b>一条贴着原文的请教消息/);
    assert.match(html, /03<\/span>[\s\S]*?<h3>分身群聊<\/h3>[\s\S]*?获得<\/b>一番多处境撞出来的判断/);
    assert.match(html, /04<\/span>[\s\S]*?<h3>下一站<\/h3>[\s\S]*?出发<\/b>两道点一下就能进「探索」的题/);
    assert.match(
      html,
      /<section id="questions"[\s\S]*?<section id="letter"[\s\S]*?<section id="group-chat"[\s\S]*?<section id="next-stop"/,
    );
    assert.match(html, /<section id="group-chat"[\s\S]*?data-pl-stage="group-chat"[^>]*data-pl-pin="true"[^>]*data-pl-dialogue="true"/);
    assert.match(html, /<section id="group-chat"[\s\S]*?data-pl-view="true"/);
    assert.match(html, /不同处境的人，[\s\S]*?同桌撞个明白/);
    assert.match(html, /选人入座[\s\S]*?立好分身[\s\S]*?同桌碰撞/);
    assert.match(html, /data-disabled="true"[\s\S]*?唐禾[\s\S]*?缺少原文材料/);
    assert.match(html, /米春、阿砚、杨毅的群聊[\s\S]*?@米春<\/span>那天要是没拍照片/);
    assert.match(
      html,
      /data-pl-stage="hero"[\s\S]*?<section id="zhihu" data-pl-stage="zhihu"[\s\S]*?<section id="next-stop"[\s\S]*?<section id="live-stats" data-pl-stage="live-stats"[^>]*data-pl-pin="true"[\s\S]*?实时用量[\s\S]*?已经有人带着问题，[\s\S]*?在这里[\s\S]*?用起来了。[\s\S]*?data-state="loading"[\s\S]*?知乎登录用户[\s\S]*?发起提问与互动[\s\S]*?模型检索与推演[\s\S]*?累计处理 Token[\s\S]*?<section[^>]*id="closing"/,
    );
  } finally {
    if (previousCss) Module._extensions[".css"] = previousCss;
    else delete Module._extensions[".css"];
    restore();
  }
});

test("useTutorialHighlight syncs highlight visibility, opacity, and settling state with paper reveal", () => {
  class FakeElement {
    constructor(tag = "div") {
      this.tagName = tag;
      this.dataset = {};
      this.style = {};
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.hidden = false;
      this.className = "";
      this.classList = { contains: () => false };
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    hasAttribute(name) { return this.attributes.has(name); }
    toggleAttribute(name, force) {
      const next = force === undefined ? !this.attributes.has(name) : Boolean(force);
      if (next) this.attributes.set(name, "");
      else this.attributes.delete(name);
      return next;
    }
    append(child) { child.parentElement = this; this.children.push(child); }
    contains(node) { return node === this || this.children.some((child) => child.contains?.(node)); }
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
      this.parentElement = null;
    }
    addEventListener() {}
    removeEventListener() {}
    matches() { return false; }
    getAnimations() { return []; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; }
  }
  class FakeHtmlElement extends FakeElement {}

  const scope = new FakeHtmlElement("div");
  const picker = new FakeHtmlElement("div");
  picker.dataset.reveal = "pending";
  picker.opacity = "0";
  const card = new FakeHtmlElement("button");
  card.opacity = "1";
  card.rect = { left: 40, top: 94, width: 200, height: 100 };
  card.getBoundingClientRect = () => card.rect;
  card.animations = [];
  card.getAnimations = () => card.animations;
  const note = new FakeHtmlElement("aside");

  scope.append(picker);
  picker.append(card);
  scope.append(note);
  note.closest = (selector) => (selector === "[data-tutorial-scope]" ? scope : null);
  card.closest = (selector) => (selector === "[data-tutorial-scope]" ? scope : null);
  scope.querySelectorAll = () => [card];

  let onIntersect;
  let frameId = 0;
  const frames = new Map();
  let cleanup;
  const globals = {
    Element: FakeElement,
    HTMLElement: FakeHtmlElement,
    document: { createElement: (tag) => new FakeHtmlElement(tag) },
    window: { addEventListener() {}, removeEventListener() {} },
    performance: { now: () => 0 },
    requestAnimationFrame: (cb) => { const id = ++frameId; frames.set(id, cb); return id; },
    cancelAnimationFrame: (id) => { frames.delete(id); },
    getComputedStyle: (el) => ({ opacity: el.opacity ?? "1", outlineStyle: "none", borderRadius: "4px" }),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    IntersectionObserver: class {
      constructor(cb) { onIntersect = cb; }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    MutationObserver: class { observe() {} disconnect() {} },
  };
  const previous = new Map();
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  const flushFrames = (time) => {
    const batch = [...frames.entries()];
    frames.clear();
    for (const [, cb] of batch) cb(time);
  };
  const { require: hookRequire, restore } = transpiledRequire(import.meta.url);
  try {
    const load = Module._load;
    let hookModule;
    try {
      Module._load = function (id, parent, ...args) {
        if (id === "react") {
          return {
            useLayoutEffect: (effect) => { cleanup = effect(); },
          };
        }
        return load.call(this, id, parent, ...args);
      };
      const resolved = hookRequire.resolve("../hooks/use-tutorial-highlight.ts");
      delete hookRequire.cache[resolved];
      hookModule = hookRequire("../hooks/use-tutorial-highlight.ts");
    } finally {
      Module._load = load;
    }

    hookModule.useTutorialHighlight({ current: note });
    const layer = scope.children.find((child) => child.className === "tutorial-highlight-layer");
    const ring = layer.children[0];
    onIntersect([{ target: card, isIntersecting: true, intersectionRatio: 1 }]);

    // While container has data-reveal="pending" (opacity: 0), ring stays hidden and keeps polling.
    flushFrames(16);
    assert.equal(ring.hidden, true);
    assert.equal(frames.size, 1);

    // Mid-reveal: card opacity and animated rect are mirrored on the ring with data-settling.
    picker.dataset.reveal = "playing";
    picker.opacity = "1";
    card.opacity = "0.5";
    card.rect = { left: 40, top: 84, width: 200, height: 100 };
    card.animations = [{ playState: "running", effect: { getComputedTiming: () => ({ endTime: 700 }) } }];
    flushFrames(500);
    assert.equal(ring.hidden, false);
    assert.equal(ring.style.opacity, "0.500");
    assert.equal(ring.hasAttribute("data-settling"), true);
    assert.equal(ring.style.top, `${84 / 600 * 100}%`);
    assert.equal(frames.size, 1);

    // Settled: data-reveal cleared and animations finished -> full opacity, pulse enabled, RAF stops.
    delete picker.dataset.reveal;
    card.opacity = "1";
    card.rect = { left: 40, top: 80, width: 200, height: 100 };
    card.animations = [];
    flushFrames(800);
    assert.equal(ring.hidden, false);
    assert.equal(ring.style.opacity, "");
    assert.equal(ring.hasAttribute("data-settling"), false);
    assert.equal(ring.style.top, `${80 / 600 * 100}%`);
    assert.equal(frames.size, 0);

    cleanup?.();
  } finally {
    restore();
    for (const [key, desc] of previous) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  }
});

test("workspace tabs, narrative copy, and deskDirection express the unified flow", () => {
  assert.equal(deskDirection(undefined, "start"), undefined);
  assert.equal(deskDirection("start", "start"), undefined);
  assert.equal(deskDirection("start", "map"), "forward");
  assert.equal(deskDirection("map", "studio"), "forward");
  assert.equal(deskDirection("studio", "about"), "forward");
  assert.equal(deskDirection("studio", "start"), "back");
  assert.equal(deskDirection("about", "map"), "back");
  const initialDesk = { section: "start", fromAbout: false, seq: 0 };
  const toMap = nextDeskMotion(initialDesk, "map");
  assert.deepEqual(toMap, { section: "map", motion: "forward", fromAbout: false, seq: 1 });
  assert.equal(nextDeskMotion(toMap, "map"), toMap);
  const toAbout = nextDeskMotion(toMap, "about");
  assert.deepEqual(toAbout, { section: "about", motion: "forward", fromAbout: false, seq: 2 });
  assert.deepEqual(nextDeskMotion(toAbout, "studio"), { section: "studio", motion: "back", fromAbout: true, seq: 3 });

  const tabsHtml = renderToStaticMarkup(React.createElement(WorkspaceTabs, {
    active: "start",
    startRef: () => {},
    favoritesRef: () => {},
    mapBadge: true,
    studioBadge: true,
    onFavorites() {},
    onSelect() {},
    onAbout() {},
  }));
  assert.doesNotMatch(tabsHtml, /workspace-tab-step/);
  assert.match(tabsHtml, /aria-label="地图，有新探索"/);
  assert.match(tabsHtml, /aria-label="工作室，有新内容"/);
  assert.match(tabsHtml, />探索<[\s\S]*?>地图[\s\S]*?workspace-tab-dot" data-active="true"[\s\S]*?>工作室[\s\S]*?workspace-tab-dot" data-active="true"[\s\S]*?workspace-tabs-divider[\s\S]*?>关于</);

  const atlasHtml = renderToStaticMarkup(React.createElement(ExplorationAtlas, {
    items: [],
    accountId: "acc-1",
    headingRef: { current: null },
    managing: false,
    loading: false,
    loaded: true,
    opening: false,
    error: "",
    offline: false,
    onLoadDetail: async () => ({ id: "p", title: "p", messages: [] }),
    onOpen() {},
    onRename: async () => {},
    onDelete: async () => {},
  }));
  assert.doesNotMatch(atlasHtml, /atlas-heading-kicker/);
  assert.match(atlasHtml, /<h1 id="atlas-title"[^>]*>我的探索地图<\/h1>[\s\S]*?走过的地方，都会落在这里/);
  assert.match(atlasHtml, /class="atlas-viewport"[\s\S]*?id="atlas-canvas-help"/);

  const studioHtml = renderToStaticMarkup(React.createElement(FavoritesPanel, {
    entries: [],
    accountId: "acc-1",
    connected: true,
    loading: false,
    error: "",
    onRemove: async () => {},
    onOpenExploration() {},
    headingRef: { current: null },
    section: "favorites",
    onSection() {},
  }));
  assert.doesNotMatch(studioHtml, /studio-directory-kicker|studio-section-kicker/);
  assert.match(studioHtml, /<h1 id="studio-page-title"[^>]*>工作室<\/h1>[\s\S]*?把旅途中带回来的收获，留在这张桌上细究[\s\S]*?<h2 id="favorites-title"[^>]*>已收藏<\/h2>/);
});
