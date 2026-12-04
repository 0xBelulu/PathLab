import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { hashPassword } from "../lib/server/passwords.cjs";
import { toolCall } from "./helpers/fixture-llm.mjs";

async function serve(handler) {
  const server = createServer(async (incoming, outgoing) => {
    try {
      const body = ["GET", "HEAD"].includes(incoming.method) ? undefined : Readable.toWeb(incoming);
      const request = new Request(`http://127.0.0.1:${server.address().port}${incoming.url}`, {
        method: incoming.method, headers: incoming.headers, body, duplex: "half",
      });
      const response = await handler(request);
      if (!response) return outgoing.destroy();
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) for await (const chunk of response.body) outgoing.write(chunk);
      outgoing.end();
    } catch (error) { outgoing.writeHead(500).end(String(error)); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, url: origin(server) };
}

const origin = (server) => `http://127.0.0.1:${server.address().port}`;
const close = (server) => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
const source = {
  ContentID: "source-1", Title: "把每月见面写进日历", AuthorName: "周末往返的人",
  ContentText: "我去了外地工作。起初车程经常打乱计划，后来我们轮流安排，并约定遇到加班就改期。",
  Url: "https://www.zhihu.com/question/10000001/answer/10000002",
};

function modelMessage(messages) {
  const prompt = messages[0].content;
  const toolResult = messages.findLast(({ role }) => role === "tool");
  if (prompt.startsWith("你是 PathLab 的探索搭档")) {
    if (!toolResult) return { content: null, tool_calls: [toolCall("search-local", "search_zhihu", { query: "异地工作轮流见面" })] };
    if (toolResult.tool_call_id === "search-local") {
      const { items } = JSON.parse(toolResult.content);
      return { content: null, tool_calls: [toolCall("write-local", "edit_canvas", {
        title: "异地如何轮流见面",
        groups: [{ title: "往返两座城的人", people: [{ sourceRef: items[0].ref, title: "把每月见面写进日历",
          identity: "去外地工作的人", summary: "出发以后，轮流安排见面。", relevance: "也需要约定改期。",
          sections: [{ heading: "当时", text: "起初车程经常打乱计划。" }, { heading: "后来", text: "后来轮流安排。" }],
        }] }],
      })] };
    }
    return { content: "已经把经历留在你的画布。" };
  }
  if (prompt.startsWith("你是 PathLab 地图上的小山")) return { content: "你想先了解安排时间，还是怎样商量改期？" };
  if (prompt.startsWith("你是 PathLab 的请教助手")) {
    return { content: null, tool_calls: [toolCall("local-letter", "write_draft", { body: "你好，想请教你们第一次改期前是怎样商量的？" })] };
  }
  throw Error("Unexpected prompt");
}

test("three agents use local SQLite, one shared paid gateway, and recoverable cloud backups", { timeout: 35_000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "pathlab-local-test-"));
  const servers = [];
  const databases = [];
  try {
    const { outputFiles } = await build({ stdin: { resolveDir: resolve("."), contents: `
      export { startLocalServer } from './lib/server/local/server';
      export { openLocalDatabase } from './lib/server/local/sqlite';
      export { onRequest } from './functions/api/[[path]]';
      export { environment } from './lib/server/environment';
      export { runProviderJob } from './lib/server/provider-jobs';` }, bundle: true, platform: "node", format: "cjs", write: false });
    const entry = join(directory, "entry.cjs");
    await writeFile(entry, outputFiles[0].contents);
    const { startLocalServer, openLocalDatabase, environment, onRequest, runProviderJob } = createRequire(import.meta.url)(entry);
    const migrations = resolve("migrations");
    const cloud = openLocalDatabase(join(directory, "cloud.sqlite"), migrations);
    databases.push(() => cloud.sql.close());
    const owner = randomUUID();
    cloud.sql.prepare("INSERT INTO accounts(id, username, name, status, password_hash) VALUES (?, 'fixture', '测试用户', 'active', ?)")
      .run(owner, await hashPassword("test-password"));
    const paidCalls = [];
    const mock = await serve(async (request) => {
      const path = new URL(request.url).pathname;
      if (path === "/zhihu_search") {
        assert.equal(request.headers.get("Authorization"), "Bearer fixture-zhihu-key");
        return Response.json({ Code: 0, Data: { Items: [source] } });
      }
      assert.equal(request.headers.get("Authorization"), "Bearer fixture-model-key");
      const input = await request.json();
      paidCalls.push(input);
      const message = modelMessage(input.messages);
      return Response.json({ model: input.model, created: Math.floor(Date.now() / 1000),
        choices: [{ message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }],
        usage: { prompt_tokens: 100, completion_tokens: 25, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 100 } });
    });
    servers.push(mock.server);
    const env = { DB: cloud.db, SESSION_SECRET: "fixture-secret-".repeat(3),
      LLM_MODELS: "deepseek", LLM_DEEPSEEK_MODEL: "deepseek-flash", LLM_DEEPSEEK_PROFILE: "deepseek",
      LLM_DEEPSEEK_API_KEY: "fixture-model-key", LLM_DEEPSEEK_BASE_URL: mock.url,
      ZHIHU_ACCESS_SECRET: "fixture-zhihu-key", ZHIHU_BASE_URL: mock.url, ZHIHU_SEARCH_INTERVAL_MS: "0",
      PROVIDER_JOBS: { async send(job) { void delay(25).then(() => environment.run(env, () => runProviderJob(job))); } },
    };
    let backupsOnline = false;
    let dropped = false;
    const site = await serve(async (request) => {
      const url = new URL(request.url);
      if (url.pathname === "/api/workspace-backup" && !backupsOnline) return Response.json({}, { status: 503 });
      if (url.pathname === "/api/local-provider" && url.searchParams.has("id") && !dropped) { dropped = true; return; }
      return onRequest({ request, env, waitUntil() {} });
    });
    servers.push(site.server);
    async function local(name) {
      const value = await startLocalServer({ origin: site.url, port: 0, database: join(directory, name + ".sqlite"), migrations, assets: directory });
      servers.push(value.server);
      databases.push(value.closeDatabase);
      const url = origin(value.server);
      const login = await fetch(`${url}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "fixture", password: "test-password" }) });
      const session = await login.json();
      assert.equal(login.status, 200, JSON.stringify(session));
      assert.equal(session.localWorkspace, true);
      assert.doesNotMatch(JSON.stringify(session), /fixture-model-key|fixture-zhihu-key/);
      const cookie = login.headers.get("Set-Cookie").split(";")[0];
      const fetchLocal = async (path, body) => fetch(url + path, { headers: {
        Cookie: cookie, "X-PathLab-Account": owner, ...(body && { "Content-Type": "application/json" }),
      }, ...(body && { method: "POST", body: JSON.stringify(body) }) });
      return { ...value, request: fetchLocal };
    }
    const device = await local("first");
    const events = async (response) => {
      const text = await response.text();
      assert.equal(response.status, 200, text);
      return text.trim().split("\n").filter(Boolean).map(JSON.parse);
    };
    // 用户关页后同一次本机运行仍然写完，断过一次的供应商请求继续读取原 job。
    const interrupted = await device.request("/api/probe", { message: "异地工作怎么安排见面？" });
    const reader = interrupted.body.getReader();
    const first = await reader.read();
    const start = JSON.parse(new TextDecoder().decode(first.value).split("\n")[0]);
    await reader.cancel();
    assert.equal(start.type, "run.start");
    const path = `/api/conversations?id=${start.conversationId}`;
    let detail;
    for (let i = 0; i < 75; i++) {
      detail = (await (await device.request(path)).json()).conversation;
      if (detail?.status === "ready") break;
      await delay(100);
    }
    assert.equal(detail.turns[0].events.at(-1).type, "run.end", JSON.stringify(detail.turns[0].events.at(-1)));
    const [{ id: cardId }] = detail.experiences.items;
    assert.ok(cardId);
    assert.ok(dropped);
    const interview = await events(await device.request("/api/atlas/interview", {
      action: "answer", revision: 0, operationId: randomUUID(), text: "想找一种合适的见面安排。", stream: true,
    }));
    assert.equal(interview.at(-1).type, "interview.end", JSON.stringify(interview.at(-1)));
    const target = { conversationId: start.conversationId, branchId: "original", cardId };
    const consultation = await events(await device.request("/api/consultation", { ...target, action: "chat",
      message: "请起草给原作者的信。", operationId: randomUUID(), history: [], draft: "" }));
    assert.equal(consultation.at(-1).type, "run.end", JSON.stringify(consultation.at(-1)));
    assert.ok(consultation.some(({ type }) => type === "consultation.draft"));
    await delay(50);
    await device.sync();
    assert.equal((await (await device.request("/api/local-workspace")).json()).pending, true);
    assert.equal(cloud.sql.prepare("SELECT COUNT(*) AS n FROM conversations").get().n, 0);
    assert.equal(paidCalls.length, 5);
    assert.equal(cloud.sql.prepare("SELECT COUNT(*) AS n FROM model_usage_calls").get().n, 5);
    backupsOnline = true;
    await device.sync();
    assert.equal((await (await device.request("/api/local-workspace")).json()).pending, false);
    const second = await local("second");
    const { backups } = await (await second.request("/api/local-workspace?list=1")).json();
    assert.equal(backups.length, 1);
    const restored = await second.request("/api/local-workspace", { id: backups[0].id });
    assert.equal(restored.status, 200, await restored.text());
    assert.equal((await (await second.request(path)).json()).conversation.experiences.items[0].id, cardId);
    assert.equal((await (await second.request("/api/atlas/interview")).json()).turns.length, 1);
    const archived = await second.request("/api/consultation?" + new URLSearchParams(target));
    assert.equal(archived.status, 200);
    assert.match(await archived.text(), /第一次改期/);
    assert.equal((await second.request("/api/local-workspace", { id: backups[0].id })).status, 409);
  } finally {
    await Promise.all(servers.reverse().map(close));
    for (const stop of databases.reverse()) stop();
    await rm(directory, { recursive: true, force: true });
  }
});
