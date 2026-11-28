import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createAgentTestEnv } from "./helpers/agent-test-env.mjs";

const {
  CanvasTutorialNote, StartTutorialNote, TutorialNote,
  arrowDelta, clampAxis, dragMoved, snapAxis,
  React, renderToStaticMarkup,
} = createAgentTestEnv(import.meta.url);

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
    placement: "canvas", title: "画布已经铺好了",
  }));
  assert.ok(note.includes('class="tutorial-card"'));
  assert.ok(note.includes('data-placement="canvas"'));
  assert.ok(!note.includes("data-settled"));
  assert.ok(!note.includes("style="));
  assert.ok(note.includes('aria-label="移动新手引导卡片"'));
  assert.ok(note.includes("画布已经铺好了"));
});

test("TutorialNote hides collapse and renders done badge and pager dots", () => {
  const note = renderToStaticMarkup(React.createElement(TutorialNote, {
    placement: "start", title: "发出第一个问题", collapsible: false, tone: "done",
    page: { current: 2, total: 2 },
  }));
  assert.ok(!note.includes("收起新手引导"));
  assert.ok(note.includes("已完成"));
  assert.ok(note.includes("第 2 页，共 2 页"));
  assert.equal((note.match(/tutorial-pager-dot/g) ?? []).length, 2);
});

test("StartTutorialNote covers the invite and first-step states", () => {
  const invite = renderToStaticMarkup(React.createElement(StartTutorialNote, {
    invite: true, opening: false, draft: "", onBegin() {}, onDismiss() {}, onClose() {},
  }));
  assert.ok(invite.includes("花 1 分钟，带你走一遍？"));
  assert.ok(invite.includes("带我走一遍"));
  assert.ok(invite.includes("不用了"));

  const send = renderToStaticMarkup(React.createElement(StartTutorialNote, {
    invite: false, tutorialSend: { step: "send" }, opening: false, draft: "  ",
    onBegin() {}, onDismiss() {}, onClose() {},
  }));
  assert.ok(send.includes("发出第一个问题"));
  assert.ok(send.includes("在信纸上写下你想弄明白的事"));
});

test("CanvasTutorialNote covers waiting, failure and map page states", () => {
  const base = {
    pending: true, hasCards: false, activity: "正在搜索相似经历", failed: false,
    page: "read", canvasView: "overview", hasGroups: false,
    onClose() {}, onBegin() {}, onShowMap() {}, onPage() {},
  };
  const pending = renderToStaticMarkup(React.createElement(CanvasTutorialNote, {
    tutorial: { step: "canvas" }, ...base,
  }));
  assert.ok(pending.includes("正在搜索相似经历"));

  const failed = renderToStaticMarkup(React.createElement(CanvasTutorialNote, {
    tutorial: { step: "canvas" }, ...base, pending: false, failed: true,
  }));
  assert.ok(failed.includes("这次没能顺利铺开结果"));
  assert.ok(failed.includes("回到开始再试"));

  const map = renderToStaticMarkup(React.createElement(CanvasTutorialNote, {
    tutorial: { step: "canvas", page: "map" }, ...base, pending: false, page: "map",
  }));
  assert.ok(map.includes("接下来，去地图看看"));
  assert.ok(map.includes("去地图看看"));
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
