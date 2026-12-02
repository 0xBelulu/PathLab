import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentTestEnv } from "./helpers/agent-test-env.mjs";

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

const { canvasScale, canvasToScreen, canvasViewAt, fitCanvas, readCanvasView, zoomCanvas } = require("../lib/client/canvas-viewport.ts");

test("canvas zoom keeps the world point fixed under the cursor or a moving pinch center", () => {
  const view = { x: 48, y: -64, scale: .5 };
  const world = { x: 320, y: 240 };
  const cursor = canvasToScreen(world, view);
  assert.deepEqual(canvasToScreen(world, zoomCanvas(view, cursor, cursor, 1.5)), cursor);
  const midpoint = { x: cursor.x + 72, y: cursor.y + 12 };
  const capped = zoomCanvas(view, cursor, midpoint, 100);
  assert.equal(capped.scale, 2);
  assert.deepEqual(canvasToScreen(world, capped), midpoint);
});

test("zoom easing and retargeting use elapsed time at 60, 120 and 240 Hz", () => {
  const initial = { x: 30, y: -10, scale: 1 };
  const world = { x: 240, y: 110 };
  const anchor = canvasToScreen(world, initial);
  const duration = 145;
  const inputs = [{ time: 0, pixels: -40 }, { time: 37, pixels: -20 }, { time: 83, pixels: -60 }];
  const expected = Math.exp(120 * canvasScale.wheelRate);
  const checkpoints = [50, 100, 150, 250];

  function simulate(hz) {
    let shown = initial;
    let motion;
    let lastInput = 0;
    const frameLength = 1000 / hz;
    let nextFrame = frameLength;
    return checkpoints.map((time) => {
      while (Math.min(nextFrame, inputs[lastInput]?.time ?? Infinity) <= time) {
        if ((inputs[lastInput]?.time ?? Infinity) <= nextFrame) {
          const { time: at, pixels } = inputs[lastInput++];
          const from = motion ? canvasViewAt(motion, at) : shown;
          const to = zoomCanvas(motion?.to ?? shown, anchor, anchor, Math.exp(-pixels * canvasScale.wheelRate));
          motion = { from, to, start: at, duration };
        } else {
          shown = motion ? canvasViewAt(motion, nextFrame) : shown;
          if (shown === motion?.to) motion = undefined;
          nextFrame += frameLength;
        }
      }
      return motion ? canvasViewAt(motion, time) : shown;
    });
  }

  const baseline = simulate(60);
  assert.deepEqual(simulate(120), baseline);
  assert.deepEqual(simulate(240), baseline);
  assert.ok(baseline[1].scale > 1 && baseline[1].scale < expected, "the zoom has intermediate frames");
  assert.ok(Math.abs(baseline.at(-1).scale - expected) < 1e-12, "split wheel input accumulates the full zoom");
  for (const view of baseline) {
    const actual = canvasToScreen(world, view);
    assert.ok(Math.hypot(actual.x - anchor.x, actual.y - anchor.y) < 1e-9);
  }
});

test("saved canvas views below the zoom floor restore around the same center", () => {
  assert.deepEqual(readCanvasView('{"x":96,"y":-48}'), { x: 96, y: -48, scale: 1 });
  assert.deepEqual(readCanvasView('{"x":0,"y":0,"scale":-1}'), { x: 0, y: 0, scale: 1 });
  const oldView = { x: -36, y: 20, scale: .18 };
  const worldCenter = { x: 730, y: 504 };
  const center = canvasToScreen(worldCenter, oldView);
  const view = readCanvasView(JSON.stringify(oldView), center);
  assert.equal(view.scale, .5);
  assert.deepEqual(readCanvasView(JSON.stringify(view)), view);
  const restoredCenter = canvasToScreen(worldCenter, view);
  assert.ok(Math.hypot(restoredCenter.x - center.x, restoredCenter.y - center.y) < 1e-9);
  assert.equal(zoomCanvas(view, center, center, .01), view);
  assert.equal(zoomCanvas(view, center, center, canvasScale.step).scale, .5 * canvasScale.step);
});

test("fit all crops at the zoom floor and reveals a card if the center is empty", () => {
  const first = { left: 24, top: 70, right: 244, bottom: 180 };
  const nearby = { left: 340, top: 120, right: 550, bottom: 400 };
  const distant = { left: 12000, top: 420, right: 12200, bottom: 610 };
  const area = { width: 500, height: 400 };
  const fit = fitCanvas([first, nearby], area, 40);
  assert.ok(fit.scale > .5 && fit.scale <= 1);
  const topLeft = canvasToScreen({ x: first.left, y: first.top }, fit);
  const bottomRight = canvasToScreen({ x: nearby.right, y: nearby.bottom }, fit);
  assert.ok(topLeft.x >= 17 && topLeft.y >= 17 && bottomRight.x <= 483 && bottomRight.y <= 343);
  const overview = fitCanvas([first, nearby, distant], area, 40);
  assert.equal(overview.scale, .5);
  assert.deepEqual(canvasToScreen({ x: 445, y: 260 }, overview), { x: 250, y: 180 });
});

test("the notebook view's baseline applies to defaults, bounds and fit without rescaling saved cameras", () => {
  const center = { x: 350, y: 250 };
  const baseScale = 1.45;
  const initial = readCanvasView(null, center, baseScale);
  assert.deepEqual(initial, { x: 0, y: 0, scale: baseScale });
  const saved = { x: 42, y: -14, scale: 1.47 };
  assert.deepEqual(readCanvasView(JSON.stringify(saved), center, baseScale), saved);
  const largest = zoomCanvas(initial, center, center, 10, baseScale);
  assert.equal(largest.scale, 2 * baseScale);
  assert.deepEqual(readCanvasView(JSON.stringify(largest), center, baseScale), largest);
  assert.equal(zoomCanvas(initial, center, center, .01, baseScale).scale, .5 * baseScale);
  const card = { left: 24, top: 24, right: 254, bottom: 160 };
  const area = { width: 700, height: 480 };
  assert.equal(fitCanvas([card], area, 40, baseScale).scale, baseScale);
  assert.equal(fitCanvas([card], area, 40).scale, 1);
});

test("offline questions do not say submitting, and busy or offline chats remain deletable", () => {
  const form = renderToStaticMarkup(React.createElement(QuestionsForm, { pending: { id: "q", questions: [
    { id: "one", type: "text", question: "已知条件" },
  ] }, submitting: false, disabled: true, onAnswer() {} }));
  assert.ok(!form.includes("正在提交"));
  assert.ok(form.includes("<fieldset disabled="));
  const history = renderToStaticMarkup(React.createElement(HistoryPanel, {
    items: [{ id: "busy", title: "运行中的对话", updatedAt: 1, revision: 1, status: "running" }],
    loading: false, error: "", disabled: true, readOnly: true, notice: "", onClose() {}, onOpen() {}, onRename() {}, onDelete() {},
  }));
  const button = history.match(/<button\b[^>]*aria-label="删除[^"]*"[^>]*>/u)?.[0];
  assert.ok(button);
  assert.ok(!button.includes("disabled"));
});


test("a disabled composer explains connection failures and exposes reconnect or sign-in", () => {
  const props = { modelCatalog: { models: [{ id: "deepseek", name: "DeepSeek", reasoningLevels: [] }] },
    zhihuReady: true, accountId: "account", accountName: "测试成员", connected: false, checkingConnection: false, connectionError: "",
    sessionExpired: false, cacheError: "", onReconnect() {}, onLogout() {},
  };
  const disconnected = renderToStaticMarkup(React.createElement(Workbench, props));
  assert.ok(disconnected.includes("连接尚未确认，请重新连接后发送。"));
  assert.ok(disconnected.includes("重新连接</button>"));
  assert.ok(disconnected.includes('aria-describedby="message-send-status"'));
  assert.ok(disconnected.includes("测试成员"));
  assert.ok(disconnected.includes("退出登录"));
  assert.ok(!disconnected.includes("run-indicator"));
  assert.ok(!disconnected.includes("agent-status-toggle"));
  assert.ok(!disconnected.includes("new-chat"));
  assert.ok(!disconnected.includes("sign-out-button"));
  const expired = renderToStaticMarkup(React.createElement(Workbench, { ...props,
    sessionExpired: true, connectionError: "登录已失效，请重新登录后发送。",
  }));
  assert.ok(expired.includes("登录已失效，请重新登录后发送。"));
  assert.ok(expired.includes("重新登录</button>"));
  assert.ok(!expired.includes("重新连接</button>"));
  const quotaView = renderToStaticMarkup(React.createElement(QuotaIndicator, {
    connected: true, accountName: "测试成员",
    quota: { status: "ok", remainingPercent: 79, resetAt: Date.now() + 60_000 },
    onOpen() {}, onLogout() {},
  }));
  assert.ok(quotaView.includes('aria-label="账号与今日额度，剩余 79%"'));
  assert.ok(quotaView.includes("79%"));
  assert.ok(quotaView.includes("测试成员"));
  assert.ok(quotaView.includes("退出登录"));
});

function memoryIndexedDB() {
  const stores = new Map(["accounts", "history", "details"].map((name) => [name, new Map()]));
  const db = { close() {}, transaction() {
    let timer;
    const transaction = { abort() { clearTimeout(timer); transaction.onabort?.(); }, objectStore(name) {
      const data = stores.get(name);
      const complete = () => { clearTimeout(timer); timer = setTimeout(() => transaction.oncomplete?.(), 0); };
      return {
        get(key) {
          const request = {};
          queueMicrotask(() => { request.result = structuredClone(data.get(JSON.stringify(key))); request.onsuccess?.(); complete(); });
          return request;
        },
        put(value, key) { data.set(JSON.stringify(key), structuredClone(value)); complete(); },
        delete(key) {
          if (key?.lower) {
            for (const saved of data.keys()) {
              const actual = JSON.parse(saved);
              if (Array.isArray(actual) && key.lower.every((part, index) => actual[index] === part)) data.delete(saved);
            }
          } else data.delete(JSON.stringify(key));
          complete();
        },
      };
    } };
    return transaction;
  } };
  return { open() {
    const request = {};
    queueMicrotask(() => { request.result = db; request.onsuccess?.(); });
    return request;
  } };
}

test("offline deletion survives stale history, late details and confirmation", async () => {
  const previous = globalThis.indexedDB;
  const previousRange = globalThis.IDBKeyRange;
  globalThis.indexedDB = memoryIndexedDB();
  globalThis.IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };
  try {
    const conversation = { id: "deleted", title: "测试", updatedAt: 1, revision: 2, status: "running", turns: [] };
    const replay = { version: 1, runs: [{ runId: "recorded" }] };
    const target = { conversationId: conversation.id, branchId: "original", cardId: "card" };
    const consultation = { branchId: "original", archives: [], turns: [], lastTurnId: 0,
      drafts: { versions: ["写给作者的草稿"], current: 0 }, chat: "未发送的追问" };
    await localHistory.saveManifest("account", { version: 1, conversations: [conversation] });
    await localHistory.saveLocalConversation("account", conversation);
    await localHistory.saveLocalReplay("account", conversation.id, conversation.revision, replay);
    await localHistory.saveLocalConsultation("account", target, consultation);
    assert.deepEqual(await localHistory.localConsultation("account", target), consultation);
    assert.equal(await localHistory.localConsultation("account", { ...target, branchId: "fork" }), undefined);
    assert.equal(await localHistory.localConsultation("different-account", target), undefined);
    await localHistory.saveLocalConsultation("different-account", target, consultation);
    assert.deepEqual(await localHistory.localReplay("account", conversation.id), replay);
    assert.equal(await localHistory.localReplay("different-account", conversation.id), undefined);
    await localHistory.deleteLocalConversation("account", conversation.id);
    const deleted = await localHistory.localManifest("account");
    assert.deepEqual(deleted.conversations, []);
    assert.deepEqual(deleted.pendingDeletes, [conversation.id]);
    assert.equal(await localHistory.localConversation("account", conversation.id), undefined);
    const stale = await localHistory.saveManifest("account", { version: 2, conversations: [conversation] });
    assert.deepEqual(stale.conversations, []);
    await localHistory.saveLocalConversation("account", { ...conversation, revision: 3 });
    await localHistory.saveLocalReplay("account", conversation.id, 3, replay);
    await localHistory.saveLocalConsultation("account", target, consultation);
    assert.equal(await localHistory.localConsultation("account", target), undefined);
    assert.deepEqual(await localHistory.localConsultation("different-account", target), consultation);
    assert.equal(await localHistory.localConversation("account", conversation.id), undefined);
    assert.equal(await localHistory.localReplay("account", conversation.id), undefined);
    await localHistory.confirmConversationDeletion("account", conversation.id);
    assert.deepEqual((await localHistory.localManifest("account")).pendingDeletes, []);
    await localHistory.saveLocalConversation("different-account", conversation);
    assert.ok(await localHistory.localConversation("different-account", conversation.id));
  } finally { globalThis.indexedDB = previous; globalThis.IDBKeyRange = previousRange; }
});

test("a reverted detail replaces the canvas and invalidates earlier replay writes", async () => {
  const previous = globalThis.indexedDB;
  globalThis.indexedDB = memoryIndexedDB();
  try {
    const conversation = { id: "reverted", title: "曾用标题", updatedAt: 1, revision: 8, status: "ready",
      experiences: { query: "起点", revision: 4, groups: [], items: [], order: [] },
      turns: ["起点", "撤回的追问"].map((message) => ({ message, events: [{ type: "run.end" }] })),
      hasReplay: true, revertibleTurns: [0, 1] };
    const oldReplay = { version: 1, runs: [{ runId: "retained" }, { runId: "removed" }] };
    await localHistory.saveLocalConversation("account", conversation);
    await localHistory.saveLocalReplay("account", conversation.id, 8, oldReplay);
    const detail = { ...conversation, revision: 9, revertedAtRevision: 9, title: "轮前标题",
      experiences: { ...conversation.experiences, revision: 2 }, turns: conversation.turns.slice(0, 1), revertibleTurns: [0] };
    let chat = reduceChat({ turns: [] }, { type: "restore", detail: conversation });
    chat = reduceChat(chat, { type: "restore", detail });
    assert.equal(chat.titleInfo.title, detail.title);
    assert.equal(chat.experiences, detail.experiences);
    assert.deepEqual(chat.turns.map(({ message, revertible }) => [message, revertible]), [["起点", true]]);
    assert.equal(reduceChat(chat, { type: "restore", detail: conversation }), chat);

    await localHistory.saveLocalConversation("account", detail);
    await localHistory.saveLocalConversation("account", conversation);
    await localHistory.saveLocalReplay("account", conversation.id, 8, oldReplay);
    assert.equal(await localHistory.localReplay("account", conversation.id), undefined);
    assert.deepEqual(await localHistory.localConversation("account", conversation.id), detail);
    const currentReplay = { ...oldReplay, runs: oldReplay.runs.slice(0, 1) };
    await localHistory.saveLocalReplay("account", conversation.id, 9, currentReplay);
    await localHistory.saveLocalConversation("account", { ...detail, revision: 10 });
    assert.deepEqual(await localHistory.localReplay("account", conversation.id), currentReplay);

    const branch = { ...conversation, branchId: "fork", revision: 11,
      experiences: { ...conversation.experiences, revision: 1 }, turns: [{ message: "另一种问法", events: [] }],
      turnVersions: { 0: { index: 1, ids: ["original", "fork"] } } };
    const switched = reduceChat(chat, { type: "restore", detail: branch });
    assert.equal(switched.experiences, branch.experiences);
    assert.deepEqual(switched.turns[0].versions, branch.turnVersions[0]);
    await localHistory.saveLocalConversation("account", branch);
    assert.equal(await localHistory.localReplay("account", conversation.id, undefined, "fork"), undefined);
    await localHistory.saveLocalReplay("account", conversation.id, 11, oldReplay, "fork");
    await localHistory.saveLocalReplay("account", conversation.id, 12, currentReplay, "original");
    assert.deepEqual(await localHistory.localReplay("account", conversation.id, undefined, "fork"), oldReplay);
  } finally { globalThis.indexedDB = previous; }
});

test("message actions use named icons, respect available versions, and are hidden in replay", () => {
  const { ConversationTurns } = require("../components/workbench/conversation-turns.tsx");
  const turns = [
    { id: 1, message: "旧消息", status: "done", entries: [], revertible: false,
      versions: { index: 0, ids: ["original", "fork"] } },
    { id: 2, message: "画布提交", status: "done", entries: [], revertible: true,
      canvasSubmission: { type: "question", id: "question", version: 1, question: "去哪？", questionType: "text", answer: "回家" } },
  ];
  const render = (options = {}) => renderToStaticMarkup(React.createElement(ConversationTurns,
    { turns, connected: true, canRevert: true, onEdit() {}, onSwitchBranch() {}, ...options }));
  const markup = render();
  assert.match(markup, /aria-label="上一个版本" aria-disabled="true"[^>]*><svg/);
  assert.match(markup, /aria-label="下一个版本" aria-disabled="false"[^>]*><svg/);
  assert.match(markup, /aria-label="编辑消息"[^>]*aria-disabled="true"[^>]*><svg/);
  assert.match(markup, /class="turn-revert"[^>]*aria-disabled="true"[^>]*title="该轮次缺少画布快照，暂不支持撤回"><svg/);
  assert.match(markup, /class="canvas-submission"[\s\S]*?<button[^>]*aria-disabled="false"[^>]*title="撤回至此"><svg/);
  assert.doesNotMatch(markup, />该轮次缺少画布快照，暂不支持撤回</);
  assert.doesNotMatch(render({ canRevert: false }), /aria-disabled="false"/);
  assert.doesNotMatch(render({ playbackView: true }), /class="turn-actions"/);
});

test("the empty exploration canvas gives a next step without an empty original question", () => {
  const canvas = renderToStaticMarkup(React.createElement(ExperienceGallery, {
    title: "新探索", collection: { query: "", revision: 0, groups: [], items: [], order: [] },
    finished: false, failed: false, submitting: false, interactionError: "",
  }));
  assert.match(canvas, /aria-label="探索画布"/);
  assert.match(canvas, /画布暂时为空/);
  assert.match(canvas, /在「探索对话」中发送消息，开始探索。/);
  assert.doesNotMatch(canvas, /class="canvas-query-toggle"/);
});

test("revert restores staged canvas actions and editable question drafts", () => {
  const { restoreTurnInput } = require("../lib/client/canvas-submissions.ts");
  const questions = [
    { id: "choice", version: 1, type: "single_choice", question: "去哪？", options: ["留在家", "出门"] },
    { id: "mix", version: 2, type: "multiple_choice", question: "做什么？", options: ["读书", "散步"] },
    { id: "text", version: 1, type: "text", question: "为什么？" },
  ];
  const collection = { questions,
    thoughts: [{ id: "thought", version: 1, title: "想法", branches: [{ id: "branch", label: "选择" }] }],
    continuations: [{ id: "continue", version: 1, invitation: "继续吗？", request: "找一些经历" }],
    experiments: [{ id: "experiment", version: 1, title: "实验", inputs: [{ id: "time", kind: "range", label: "时间" }], outputs: [] }],
  };
  const actions = [
    { type: "answer", id: "choice", version: 1, answer: "留在家" },
    { type: "answer", id: "mix", version: 2, answer: { choices: ["散步"], custom: "写字" } },
    { type: "answer", id: "text", version: 1, answer: "我的理由" },
    { type: "respond_thought", id: "thought", version: 1, choices: ["branch"], note: "保留草稿" },
    { type: "continue_exploration", id: "continue", version: 1, text: "换个方向" },
    { type: "share_experiment", id: "experiment", version: 1, values: { time: 6 } },
  ];
  const restored = restoreTurnInput(collection, { canvasAction: { type: "submit_canvas", actions, message: "  补充消息  " } });
  assert.deepEqual(restored.items.map(({ action }) => action), actions);
  assert.equal(restored.message, "  补充消息  ");
  assert.deepEqual(restored.questionDrafts, {
    "choice@1": { choices: ["留在家"], custom: "" },
    "mix@2": { choices: ["散步"], custom: "写字" },
    "text@1": { choices: [], custom: "我的理由" },
  });
  assert.equal(restoreTurnInput(collection, { message: " 原始文字 " }).message, " 原始文字 ");
  const [{ type, ...legacyAnswer }] = actions;
  const legacy = restoreTurnInput(collection, { canvasAction: { type: "answer_questions", answers: [legacyAnswer] } });
  assert.deepEqual(legacy.items[0].action, actions[0]);
  assert.deepEqual(legacy.questionDrafts["choice@1"], restored.questionDrafts["choice@1"]);

  const groupedCollection = {
    questions: [{
      id: "align", version: 2, title: "范围与节奏",
      items: [
        { id: "scope", type: "single_choice", question: "先排哪部分？", options: ["上册", "下册"] },
        { id: "days", type: "text", question: "还剩几天？" },
        { id: "focus", type: "multiple_choice", question: "优先练什么？", options: ["概念", "真题"] },
      ],
    }],
  };
  const groupAction = { type: "answer", id: "align", version: 2, answers: { scope: "上册", focus: ["真题"] } };
  const restoredGroup = restoreTurnInput(groupedCollection, { canvasAction: { type: "submit_canvas", actions: [groupAction] } });
  assert.deepEqual(restoredGroup.questionDrafts, {
    "align@2:scope": { choices: ["上册"], custom: "" },
    "align@2:focus": { choices: ["真题"], custom: "" },
  });
  const { ComposerStaging } = require("../components/workbench/composer-panel.tsx");
  const stagingMarkup = renderToStaticMarkup(React.createElement(ComposerStaging, {
    items: restoredGroup.items, unavailableItems: new Set(), busy: false, onRemove() {},
  }));
  assert.equal((stagingMarkup.match(/class="composer-staged-row"/g) ?? []).length, 1);
  assert.match(stagingMarkup, /问答 · 已答 2\/3 题/);
  assert.match(stagingMarkup, /class="submitted-question-group"/);
  assert.doesNotMatch(stagingMarkup, /还剩几天？/);
});
