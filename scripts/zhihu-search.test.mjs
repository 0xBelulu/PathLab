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

test("Zhihu ContentText survives the former 1600 character boundary", async () => {
  const content = "亲历材料".repeat(1800) + "最后的后续也必须保留。";
  await withFetch(async () => Response.json({ Code: 0, Data: { Items: [{
    Title: "长经历", ContentText: content, Url: "https://example.com/long-experience",
  }] } }), async () => {
    const result = await search("zhihu", "test-full-content-preservation", 1);
    assert.equal(result.items[0].summary, content);
  });
});


test("Zhihu spaces upstream search starts while responses overlap", { timeout: 3_000 }, async () => {
  const starts = [];
  const firstStarted = Promise.withResolvers();
  const firstResponse = Promise.withResolvers();
  const canceled = new AbortController();
  await withFetch(async (url) => {
    const query = url.searchParams.get("Query");
    starts.push({ query, at: Date.now() });
    if (query === "stagger-first") {
      firstStarted.resolve();
      return firstResponse.promise;
    }
    return Response.json(searchOutput);
  }, async () => {
    const first = search("zhihu", "stagger-first", 1);
    await firstStarted.promise;
    const withdrawn = search("zhihu", "stagger-canceled", 1, { signal: canceled.signal });
    const second = search("web", "stagger-second", 1);
    const duplicate = search("web", "stagger-second", 1);
    canceled.abort();
    try {
      await assert.rejects(withdrawn, { name: "AbortError" });
      const result = await second;
      assert.equal(await duplicate, result);
      assert.equal(await search("web", "stagger-second", 1), result);
      assert.deepEqual(starts.map(({ query }) => query), ["stagger-first", "stagger-second"]);
      assert.ok(starts[1].at - starts[0].at >= 500);
    } finally {
      firstResponse.resolve(Response.json(searchOutput));
      await Promise.allSettled([first, second, duplicate]);
    }
  });
});


test("Zhihu shares a business-code cooldown across queued searches and retries a coalesced query once", { timeout: 5_000 }, async () => {
  const starts = [];
  const firstStarted = Promise.withResolvers();
  const firstResponse = Promise.withResolvers();
  const canceled = new AbortController();
  await withFetch(async (url) => {
    const query = url.searchParams.get("Query");
    starts.push({ query, at: Date.now() });
    if (starts.length === 1) {
      firstStarted.resolve();
      return firstResponse.promise;
    }
    return Response.json(searchOutput);
  }, async () => {
    const first = search("zhihu", "temporary-rate-limit", 1);
    await firstStarted.promise;
    const duplicate = search("zhihu", "temporary-rate-limit", 1);
    const other = search("web", "queued-during-rate-limit", 1);
    const withdrawn = search("zhihu", "temporary-rate-limit", 1, { signal: canceled.signal });
    const limitedAt = Date.now();
    firstResponse.resolve(Response.json({ Code: 30001 }));
    await new Promise(setImmediate);
    canceled.abort();
    await assert.rejects(withdrawn, { name: "AbortError" });
    const [result, coalesced, queued] = await Promise.all([first, duplicate, other]);
    assert.equal(result.items[0].title, source.title);
    assert.equal(coalesced, result);
    assert.equal(queued.scope, "web");
    assert.equal(await search("zhihu", "temporary-rate-limit", 1), result);
    assert.equal(starts.length, 3);
    assert.equal(starts.filter(({ query }) => query === "temporary-rate-limit").length, 2);
    assert.ok(starts[1].at - limitedAt >= 1_000, "queued and retried searches must respect the cooldown");
    assert.ok(starts[2].at - starts[1].at >= 500, "the retry uses the same send interval");
  });
});


test("Zhihu retries an HTTP 429 at most once and surfaces quota, authentication and other failures directly", async () => {
  const attempts = new Map();
  await withFetch(async (url) => {
    const query = url.searchParams.get("Query");
    attempts.set(query, (attempts.get(query) ?? 0) + 1);
    const headers = { "Retry-After": "0" };
    if (query === "persistent-rate-limit") return new Response("Too Many Requests", { status: 429, headers });
    if (query === "exhausted-quota") return Response.json({ Code: 30002 }, { status: 429, headers });
    if (query === "denied-search") return Response.json({ Code: 20001 });
    return Response.json({ Code: 90001 });
  }, async () => {
    await assert.rejects(search("zhihu", "persistent-rate-limit", 1), {
      status: 429, code: "zhihu_rate_limited", message: "知乎搜索请求过于频繁，请稍后重试。",
    });
    await assert.rejects(search("zhihu", "exhausted-quota", 1), { code: "upstream_quota" });
    await assert.rejects(search("zhihu", "denied-search", 1), { code: "upstream_auth" });
    await assert.rejects(search("zhihu", "unknown-search-error", 1), {
      code: "zhihu_rejected", message: "知乎暂时未能完成搜索，请稍后重试。",
    });
    assert.deepEqual([...attempts.values()], [2, 1, 1, 1]);
  }, { ZHIHU_SEARCH_INTERVAL_MS: "0" });
});


test("Zhihu returns a long Retry-After date without sending another search early", async () => {
  // Load a separate module instance so this long cooldown does not affect other tests.
  const loader = transpiledRequire(import.meta.url);
  const filename = require.resolve("../lib/server/zhihu.ts");
  const original = require.cache[filename];
  delete require.cache[filename];
  let isolatedSearch;
  try {
    ({ search: isolatedSearch } = loader.require(filename));
  } finally {
    require.cache[filename] = original;
    loader.restore();
  }
  let attempts = 0;
  const retryAfter = new Date(Date.now() + 30_000).toUTCString();
  await withFetch(async () => {
    attempts += 1;
    return Response.json({ Code: 30001 }, { headers: { "Retry-After": retryAfter } });
  }, async () => {
    for (const scope of ["zhihu", "web"]) {
      await assert.rejects(isolatedSearch(scope, "extended-cooldown", 1), (error) => {
        assert.equal(error.code, "zhihu_rate_limited");
        assert.ok(error.retryAfter > 3 && error.retryAfter <= 30);
        return true;
      });
    }
    assert.equal(attempts, 1);
  });
});


test("a malformed Zhihu item does not discard valid items later in the list", async () => {
  await withFetch(async () => Response.json({ Code: 0, Data: { Items: [null, {},
    { Title: "一", ContentText: "摘录", Url: source.url }, { Title: "二", ContentText: "摘录", Url: source.url },
  ] } }), async () => {
    const result = await search("zhihu", "mixed-fixture", 2);
    assert.deepEqual(result.items.map(({ title }) => title), ["一", "二"]);
    assert.ok(result.warnings.length);
  });
});

