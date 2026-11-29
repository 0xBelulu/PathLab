import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createAgentTestEnv } from "./helpers/agent-test-env.mjs";

const {
  TutorialInstruction, TutorialNote, ExperienceGallery,
  arrowDelta, clampAxis, dragMoved, snapAxis,
  React, renderToStaticMarkup, require,
} = createAgentTestEnv(import.meta.url);
const { ComposerSendButton } = require("../components/workbench/composer-panel.tsx");
const { TutorialComposer } = require("../components/workbench/tutorial-composer.tsx");
const { TutorialSplitPane } = require("../components/workbench/tutorial-notes.tsx");
const { CanvasThoughtCard } = require("../components/canvas/canvas-thought.tsx");
const { tutorialLessonTargets } = require("../lib/client/tutorial-lesson.ts");
const sampled = require("../lib/client/tutorial-scripts/passion.json");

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
  assert.match(note, /<aside class="tutorial-card"[^>]*aria-description="使用方向键移动便签"[^>]*tabindex="0"/);
  assert.ok(!note.includes("data-settled"));
  assert.ok(!note.includes("style="));
  assert.doesNotMatch(note, /tutorial-handle|tutorial-grip/);
  assert.ok(note.includes("画布已经铺好了"));

  const docked = renderToStaticMarkup(React.createElement(TutorialNote, { title: "先挪一张探索便签", docked: true }));
  assert.match(docked, /class="tutorial-card-space"[^>]*aria-hidden="true"/);
  assert.match(docked, /<aside class="tutorial-card"[^>]*data-docked="true"[^>]*aria-description="使用方向键移动便签"[^>]*tabindex="0"/);
});

function renderGuide(cue, chapter = 2) {
  return renderToStaticMarkup(React.createElement(TutorialInstruction, {
    chapter, cue, onAcknowledge() {},
  }));
}

test("tutorial instructions only provide reading acknowledgements", () => {
  const intro = renderGuide({ kind: "intro" }, 0);
  assert.match(intro, /开场/);
  assert.match(intro, /欢迎来到 PathLab/);
  assert.deepEqual([...intro.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((entry) => entry[1]), ["开始教程"]);
  const entry = renderGuide({ kind: "tutorial-entry" }, 0);
  assert.match(entry, /开场/);
  assert.match(entry, /顶栏的「更多」，再选「新手教程」/);
  assert.deepEqual([...entry.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((match) => match[1]), ["我知道了"]);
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
  assert.deepEqual([...canvasIntro.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((entry) => entry[1]), ["我知道了"]);
  const resultsWithExperiment = renderGuide({ kind: "results-intro", groupCount: 3, itemCount: 6, experimentTitle: "剩下这几天，够练几个题型" });
  assert.match(resultsWithExperiment, /画布上多了本轮的新卡片/);
  assert.match(resultsWithExperiment, /3 张「类别卡」.*6 段真实经历.*小实验/);
  assert.deepEqual([...resultsWithExperiment.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((entry) => entry[1]), ["继续"]);
  const resultsWithoutExperiment = renderGuide({ kind: "results-intro", groupCount: 4, itemCount: 10 });
  assert.doesNotMatch(resultsWithoutExperiment, /小实验/);
  assert.deepEqual([...resultsWithoutExperiment.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((entry) => entry[1]), ["继续"]);
  const choosing = renderGuide({ kind: "branch", branch: { id: "where", label: "热爱该放在哪个位置" } });
  assert.match(choosing, /第二节 · 探索/);
  assert.match(choosing, /点高亮的「热爱该放在哪个位置」/);
  for (const kind of ["examples", "reasoning-slider", "first-send", "watch-first", "watch-second", "stage", "send-second", "return"]) {
    assert.doesNotMatch(renderGuide({ kind }), /<button|data-tutorial-highlight/);
  }
  const handoff = renderGuide({ kind: "summary" });
  assert.match(handoff, /点顶栏高亮的「地图」/);
  assert.doesNotMatch(handoff, /<button/);
  const extract = renderGuide({ kind: "atlas", progress: { kind: "extract", folderId: "folder", title: "我的探索" }, place: "高数" }, 3);
  assert.match(extract, /第三节 · 整理地图/);
  assert.doesNotMatch(extract, /<button/);
  const complete = renderGuide({ kind: "atlas", progress: { kind: "complete" } }, 3);
  assert.match(complete, /三节教程已完成/);
  assert.match(complete, /点击「退出教程」，回到正式工作台的「开始」页/);
  assert.deepEqual([...complete.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((entry) => entry[1]), ["退出教程"]);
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
  assert.match(render("intro"), /先点教程便签上的「开始教程」/);
  const entry = render("tutorial-entry");
  assert.match(entry, /点便签上的「我知道了」后即可选择示例/);
  assert.equal((entry.match(/class="tutorial-track" disabled/g) ?? []).length, 2);
  assert.match(render("examples"), /aria-label="选择演示问题" data-tutorial-highlight="target".*高数到底要怎么学？.*人一定要找到自己热爱的事吗？/);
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
      title: sampled.title, collection: sampled.turn1Experiences, finished: true,
      navigation: { view: step.from, allowed: step.to, highlighted: step.to, onChange() {} },
    }));
    const highlights = gallery.match(/<button[^>]*data-tutorial-highlight="target"[^>]*>.*?<\/button>/g) ?? [];
    assert.equal(highlights.length, 1);
    assert.match(highlights[0], controls[index]);
    assert.doesNotMatch(highlights[0], /disabled=""/);
  }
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
