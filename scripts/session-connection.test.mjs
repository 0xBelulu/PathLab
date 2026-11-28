import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { dirname } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const page = fileURLToPath(new URL("../app/app/page.tsx", import.meta.url));
const source = ts.transpileModule(readFileSync(page, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const session = { account: { id: "account", name: "测试" }, modelCatalog: { models: [] }, zhihuReady: true };
class ApiRequestError extends Error {
  constructor(status) { super("测试请求失败"); this.status = status; }
}

// Run the workbench page's actual effect and event handlers without rendering its children.
function homeHarness(request) {
  const hooks = [];
  const effects = [];
  const listeners = new Map();
  const timers = new Map();
  let cursor = 0;
  let timerId = 0;
  const originals = new Map(["window", "navigator", "setTimeout", "clearTimeout"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const browser = { onLine: true };
  const overrides = {
    window: { addEventListener(name, handler) { listeners.set(name, handler); }, removeEventListener(name) { listeners.delete(name); } },
    navigator: browser,
    setTimeout(callback, wait) { const id = ++timerId; timers.set(id, { callback, wait }); return id; },
    clearTimeout(id) { timers.delete(id); },
  };
  for (const [key, value] of Object.entries(overrides)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  const Workbench = () => null;
  const dependencies = {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in hooks)) hooks[index] = typeof initial === "function" ? initial() : initial;
        return [hooks[index], (value) => { hooks[index] = typeof value === "function" ? value(hooks[index]) : value; }];
      },
      useRef(initial) { const index = cursor++; return hooks[index] ??= { current: initial }; },
      useCallback(callback) { const index = cursor++; return hooks[index] ??= callback; },
      useEffect(effect) { const index = cursor++; if (!(index in hooks)) { hooks[index] = true; effects.push(effect); } },
    },
    "@/components/auth/auth": { AccessForm: () => null },
    "@/lib/client/client-api": { api: request, ApiRequestError },
    "@/lib/client/local-history": { activeAccountKey: "account", readSession: async () => session, rememberSession: async () => {}, signedOut: () => false },
    "@/components/workbench/workbench": { Workbench },
  };
  const originalLoad = Module._load;
  let WorkbenchPage;
  try {
    Module._load = function (id, parent, ...args) {
      if (parent?.filename === page) {
        // 页面按路由引入的全局样式在 node 测试里没有意义，直接跳过。
        if (id.endsWith(".css")) return {};
        if (Object.hasOwn(dependencies, id)) return dependencies[id];
      }
      return originalLoad.call(this, id, parent, ...args);
    };
    const loaded = new Module(page);
    loaded.filename = page;
    loaded.paths = Module._nodeModulePaths(dirname(page));
    loaded._compile(source, page);
    WorkbenchPage = loaded.exports.default;
  } finally { Module._load = originalLoad; }
  const render = () => { cursor = 0; return WorkbenchPage(); };
  render();
  const cleanups = effects.map((effect) => effect());
  return {
    browser, timers,
    view() { const view = render(); assert.equal(view.type, Workbench); return view; },
    fire(name) { listeners.get(name)?.(); },
    retry() { const [id, timer] = timers.entries().next().value; timers.delete(id); timer.callback(); },
    close() {
      cleanups.forEach((cleanup) => cleanup?.());
      for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else delete globalThis[key];
      }
    },
  };
}

async function flush() { for (let index = 0; index < 12; index++) await Promise.resolve(); }

test("cached sessions stop retrying after three failures and reconnect without remounting the workbench", async () => {
  let calls = 0;
  let available = false;
  const home = homeHarness(async () => { calls++; if (!available) throw new Error("network unavailable"); return session; });
  try {
    await flush();
    const cached = home.view();
    assert.equal(cached.props.accountName, session.account.name);
    assert.equal(cached.props.connected, false);
    assert.equal(cached.props.checkingConnection, false);
    assert.match(cached.props.connectionError, /重新连接/);
    home.retry();
    await flush();
    home.retry();
    await flush();
    assert.equal(calls, 3);
    assert.equal(home.timers.size, 0);
    assert.equal(home.view().props.checkingConnection, false);
    available = true;
    home.view().props.onReconnect();
    await flush();
    const recovered = home.view();
    assert.equal(recovered.props.connected, true);
    assert.equal(recovered.props.connectionError, "");
    assert.equal(recovered.key, cached.key, "Reconnecting must preserve the existing workbench and its draft");
    assert.equal(recovered.type, cached.type);
  } finally { home.close(); }
});

test("a temporary background verification failure keeps sending available but an expired session does not", async () => {
  let failure;
  const home = homeHarness(async () => { if (failure) throw failure; return session; });
  try {
    await flush();
    assert.equal(home.view().props.connected, true);
    failure = new Error("temporary outage");
    home.fire("focus");
    await flush();
    assert.equal(home.view().props.connected, true);
    assert.equal(home.view().props.sessionExpired, false);
    assert.ok(home.view().props.connectionError);
    failure = new ApiRequestError(401);
    home.fire("focus");
    await flush();
    assert.equal(home.view().props.connected, false);
    assert.equal(home.view().props.sessionExpired, true);
    assert.match(home.view().props.connectionError, /重新登录/);
    assert.equal(home.timers.size, 0);
  } finally { home.close(); }
});

test("going offline disables online operations and reconnecting restores the same workbench", async () => {
  const home = homeHarness(async () => session);
  try {
    await flush();
    const original = home.view();
    home.browser.onLine = false;
    home.fire("offline");
    assert.equal(home.view().props.connected, false);
    assert.match(home.view().props.connectionError, /当前离线/);
    home.browser.onLine = true;
    home.fire("online");
    await flush();
    assert.equal(home.view().props.connected, true);
    assert.equal(home.view().key, original.key);
  } finally { home.close(); }
});

test("background session verification waits until the tutorial closes", async () => {
  let calls = 0;
  const home = homeHarness(async () => { calls++; return session; });
  try {
    await flush();
    assert.equal(calls, 1);
    home.view().props.onTutorialChange(true);
    home.fire("focus");
    home.fire("online");
    await flush();
    assert.equal(calls, 1);
    home.view().props.onTutorialChange(false);
    home.fire("focus");
    await flush();
    assert.equal(calls, 2);
  } finally { home.close(); }
});
