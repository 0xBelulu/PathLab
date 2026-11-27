import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "../../lib/server/passwords.cjs";
import { once } from "node:events";
import { copyFile, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

/** 临时 Wrangler / 本地 D1 环境：迁移缓存、启动探针、测试绑定与账号夹具。 */
export function createSmokeEnvironment({ project, host, testModel, multi, deepseek }) {
  const wrangler = join(project, "node_modules", "wrangler", "bin", "wrangler.js");
  const wranglerEnv = {
    ...process.env, WRANGLER_WRITE_LOGS: "false", WRANGLER_SEND_METRICS: "false",
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false", CLOUDFLARE_INCLUDE_PROCESS_ENV: "false",
  };

  async function cli(dir, args) {
    const started = performance.now();
    const child = spawn(process.execPath, [wrangler, ...args], { cwd: dir, env: wranglerEnv, stdio: ["ignore", "inherit", "inherit"] });
    const [status] = await once(child, "exit");
    if (process.env.SMOKE_TIMING) console.log(`[timing] cli ${args.slice(0, 3).join(" ")} ${(performance.now() - started).toFixed(0)}ms`);
    assert.equal(status, 0, "Wrangler failed: " + args.slice(0, 3).join(" "));
  }

  // Wrangler 每条 d1 命令都要拉一次 workerd（数秒）。直接打开临时 D1 的 SQLite
  // 文件执行固定 SQL，可把逐条更新降到毫秒级；Node 不带 node:sqlite 时仍回退到 CLI。
  let databasePath;
  async function findDatabase(state) {
    let entries;
    try {
      entries = await readdir(state, { recursive: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.endsWith(".sqlite") || entry.endsWith("metadata.sqlite")) continue;
      const file = join(state, entry);
      try {
        const { DatabaseSync } = await import("node:sqlite");
        const db = new DatabaseSync(file, { readOnly: true });
        try {
          if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'accounts'").get()) return file;
        } finally {
          db.close();
        }
      } catch {
        // Unrelated sqlite file, or a Node version without node:sqlite.
      }
    }
  }

  async function localDatabase(state) {
    return databasePath ??= await findDatabase(state);
  }

  async function d1(dir, state, command) {
    const file = await localDatabase(state);
    if (!file) {
      await cli(dir, ["d1", "execute", "pathlab", "--local", "--persist-to", state, "--command", command]);
      return;
    }
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(file);
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      db.exec(command);
    } finally {
      db.close();
    }
  }

  async function d1First(state, sql) {
    const file = await localDatabase(state);
    if (!file) return;
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      return db.prepare(sql).get();
    } finally {
      db.close();
    }
  }

  // 迁移结果与账号无关，可按迁移文件和 Wrangler 版本缓存，重复运行时省去一次
  // 数秒的 CLI 启动。缓存只保存空库，账号和会话仍由每次运行写入临时目录。
  const migrationCacheRoot = join(project, "node_modules", ".cache", "pathlab-smoke-d1");

  async function migrationKey() {
    const hash = createHash("sha256");
    for (const entry of (await readdir(join(project, "migrations"))).filter((name) => name.endsWith(".sql")).sort()) {
      hash.update(entry);
      hash.update(await readFile(join(project, "migrations", entry)));
    }
    for (const file of ["wrangler.toml", "node_modules/wrangler/package.json", "node_modules/miniflare/package.json"]) {
      try {
        hash.update(await readFile(join(project, file)));
      } catch {
        // 可选文件缺失时只是少一段缓存键。
      }
    }
    return hash.digest("hex").slice(0, 20);
  }

  async function restoreDatabase(cacheDir, state) {
    const file = await findDatabase(cacheDir);
    if (!file) return false;
    const target = join(state, relative(cacheDir, file));
    await mkdir(dirname(target), { recursive: true });
    await copyFile(file, target);
    return true;
  }

  async function cacheDatabase(state, cacheDir) {
    const file = await findDatabase(state);
    if (!file) return;
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(file);
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    } finally {
      db.close();
    }
    const target = join(cacheDir, relative(state, file));
    await rm(cacheDir, { recursive: true, force: true });
    await mkdir(dirname(target), { recursive: true });
    await copyFile(file, target);
    // 检查点没写回完整 schema 时不留下不可用的缓存。
    if (!await findDatabase(cacheDir)) await rm(cacheDir, { recursive: true, force: true });
  }

  async function startApp(dir, state, bindings, port) {
    const started = performance.now();
    const app = spawn(process.execPath, [wrangler, "pages", "dev", "out", "--ip", host, "--port", String(port),
      "--persist-to", state, "--show-interactive-dev-session=false",
      ...Object.entries(bindings).flatMap(([key, value]) => ["--binding", `${key}=${value}`])],
    { cwd: dir, env: wranglerEnv, stdio: "inherit" });
    try {
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        if (app.exitCode !== null) throw new Error("Pages runtime exited before startup");
        const ready = await fetch(`http://${host}:${port}/api/session`, { signal: AbortSignal.timeout(800) })
          .then((response) => response.status === 401, () => false);
        if (ready) {
          if (process.env.SMOKE_TIMING) console.log(`[timing] startApp ${(performance.now() - started).toFixed(0)}ms`);
          return app;
        }
        await delay(50);
      }
      throw new Error("Pages runtime startup timed out");
    } catch (error) {
      await stopApp(app);
      throw error;
    }
  }

  async function stopApp(app) {
    if (!app?.pid || app.exitCode !== null || app.signalCode !== null) return;
    const started = performance.now();
    const exited = once(app, "exit");
    if (process.platform === "win32") {
      const cleanup = spawn("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" });
      await once(cleanup, "exit");
    } else app.kill();
    await exited;
    if (process.env.SMOKE_TIMING) console.log(`[timing] stopApp ${(performance.now() - started).toFixed(0)}ms`);
  }

  function mockBindings(modelPort) {
    return {
      SESSION_SECRET: randomBytes(32).toString("hex"),
      ADMIN_ACCESS_KEY: randomBytes(32).toString("base64url"),
      LLM_API_KEY: "pathlab-test-llm",
      LLM_BASE_URL: `http://${host}:${modelPort}/v1`,
      LLM_MODEL: testModel,
      LLM_PROFILE: deepseek ? "deepseek" : "generic",
      LLM_MODELS: multi ? "backup,generic,broken,deepseek,broken,," : "",
      LLM_BROKEN_MODEL: "missing-key", LLM_BROKEN_API_KEY: "",
      LLM_DEFAULT_MODEL: multi ? "deepseek" : "",
      LLM_DEEPSEEK_NAME: "DeepSeek 测试模型",
      LLM_DEEPSEEK_PROFILE: "deepseek",
      LLM_DEEPSEEK_API_KEY: "pathlab-test-llm",
      LLM_DEEPSEEK_BASE_URL: `http://${host}:${modelPort}/v1`,
      LLM_DEEPSEEK_MODEL: testModel,
      LLM_BACKUP_NAME: "备用深度模型",
      LLM_BACKUP_PROFILE: "deepseek",
      LLM_BACKUP_API_KEY: "pathlab-test-backup",
      LLM_BACKUP_BASE_URL: `http://${host}:${modelPort}/v2/chat/completions`,
      LLM_BACKUP_MODEL: "deepseek-alt",
      LLM_GENERIC_NAME: "通用兼容模型",
      LLM_GENERIC_PROFILE: "generic",
      LLM_GENERIC_API_KEY: "pathlab-test-backup",
      LLM_GENERIC_BASE_URL: `http://${host}:${modelPort}/v2/chat/completions`,
      LLM_GENERIC_MODEL: "generic-chat",
      DAILY_MODEL_BUDGET_CNY: "100",
      ZHIHU_ACCESS_SECRET: "pathlab-test-zhihu",
      ZHIHU_BASE_URL: `http://${host}:${modelPort}/zhihu/`,
      ZHIHU_SEARCH_INTERVAL_MS: "0",
      ZHIHU_TIMEOUT_MS: "300",
    };
  }

  async function accountFixture() {
    const id = randomUUID();
    const username = "fixture-" + id.slice(0, 8);
    const password = randomBytes(24).toString("base64url");
    return { id, username, password, hash: await hashPassword(password) };
  }
  return { cli, d1, d1First, migrationKey, migrationCacheRoot, restoreDatabase, cacheDatabase,
    startApp, stopApp, mockBindings, accountFixture };
}
