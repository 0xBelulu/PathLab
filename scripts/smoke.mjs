import nextEnv from "@next/env";

const checks = [
  { name: "LLM", path: "/api/llm", body: { prompt: "只回复 OK。" } },
  { name: "知乎站内搜索", path: "/api/search", body: { scope: "zhihu", query: "人工智能", count: 1 } },
  { name: "全网搜索", path: "/api/search", body: { scope: "web", query: "人工智能", count: 1 } },
];

function targetOrigin(input) {
  try {
    const url = new URL(input);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    const allowed = url.protocol === "https:" || (loopback && url.protocol === "http:");
    if (allowed && url.pathname === "/" && !url.username && !url.password && !url.search && !url.hash) {
      return url.origin;
    }
  } catch {}
  throw new Error("请填写应用的 HTTPS 根地址，或本机的 HTTP 地址。");
}

async function post(origin, path, body, cookie) {
  let response;
  try {
    response = await fetch(new URL(path, origin), {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cache-Control": "no-cache", ...(cookie && { Cookie: cookie }) },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(40_000),
    });
  } catch (error) {
    const message = error.name === "TimeoutError"
      ? "等待应用响应超时。"
      : "无法连接应用，请检查服务是否启动、地址和端口是否正确。";
    throw new Error(message);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const code = data?.error?.code;
    const detail = typeof code === "string" && /^[a-z_]{1,40}$/.test(code) ? `，${code}` : "";
    throw new Error(`HTTP ${response.status}${detail}`);
  }
  if (!data || typeof data !== "object") throw new Error("应用没有返回有效的 JSON。");
  return { response, data };
}

function summarize(check, data) {
  if (check.path === "/api/llm" && typeof data.text === "string" && data.text.trim()) {
    return "已收到模型回复";
  }
  if (data.scope === check.body.scope && check.body.scope && Array.isArray(data.items)) {
    return `已收到搜索响应，${data.items.length} 条结果`;
  }
  throw new Error("响应结构与应用 API 约定不符。");
}

async function main() {
  const origin = targetOrigin(process.argv[2] ?? "http://127.0.0.1:8788");
  nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", {
    info() {},
    error() {},
  });
  const username = process.env.PATHLAB_USERNAME;
  const password = process.env.PATHLAB_PASSWORD;
  if (!username || !password) throw new Error("请先在 .env.local 或进程环境中设置 PATHLAB_USERNAME 和 PATHLAB_PASSWORD。");

  const { response, data } = await post(origin, "/api/session", { username, password });
  const session = response.headers.getSetCookie().find((line) => line.startsWith("pathlab_session="));
  if (typeof data.account?.id !== "string" || !session) throw new Error("登录响应缺少账号或会话 Cookie。");
  const cookie = session.split(";", 1)[0];
  console.log("PASS  用户名和密码登录");

  const results = await Promise.allSettled(checks.map(async (check) => {
    const { data } = await post(origin, check.path, check.body, cookie);
    return summarize(check, data);
  }));
  for (const [index, result] of results.entries()) {
    const name = checks[index].name;
    if (result.status === "fulfilled") {
      console.log(`PASS  ${name} · ${result.value}`);
    } else {
      console.error(`FAIL  ${name} · ${result.reason.message}`);
      process.exitCode = 1;
    }
  }
}

main().catch((error) => {
  console.error(`FAIL  冒烟测试 · ${error.message}`);
  process.exitCode = 1;
});
