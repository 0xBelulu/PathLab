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
        delete(key) { data.delete(JSON.stringify(key)); complete(); },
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
  globalThis.indexedDB = memoryIndexedDB();
  try {
    const conversation = { id: "deleted", title: "测试", updatedAt: 1, revision: 2, status: "running", turns: [] };
    const replay = { version: 1, runs: [{ runId: "recorded" }] };
    await localHistory.saveManifest("account", { version: 1, conversations: [conversation] });
    await localHistory.saveLocalConversation("account", conversation);
    await localHistory.saveLocalReplay("account", conversation.id, conversation.revision, replay);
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
    assert.equal(await localHistory.localConversation("account", conversation.id), undefined);
    assert.equal(await localHistory.localReplay("account", conversation.id), undefined);
    await localHistory.confirmConversationDeletion("account", conversation.id);
    assert.deepEqual((await localHistory.localManifest("account")).pendingDeletes, []);
    await localHistory.saveLocalConversation("different-account", conversation);
    assert.ok(await localHistory.localConversation("different-account", conversation.id));
  } finally { globalThis.indexedDB = previous; }
});