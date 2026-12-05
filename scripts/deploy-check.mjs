// 部署前自检：校验 wrangler.toml 的 D1 配置与必填环境变量清单。
// 用法：npm run deploy:check
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const problems = [];

function isPlaceholder(id) {
  const digits = id.replaceAll("-", "");
  return digits.length >= 16 && new Set(digits).size === 1;
}

function parseD1Ids(toml) {
  // 只取每个 d1_databases 段的 binding/database_id，按出现顺序配对。
  const ids = [];
  let inSection = false;
  for (const line of toml.split(/\r?\n/)) {
    const section = line.match(/^\[\[env\.preview\.d1_databases\]\]|^\[\[d1_databases\]\]/);
    if (section) {
      inSection = true;
      ids.push({ env: section[0].includes("env.preview") ? "preview" : "production", binding: undefined, databaseId: undefined });
      continue;
    }
    if (inSection && /^\[/.test(line)) inSection = false;
    if (!inSection) continue;
    const current = ids.at(-1);
    const binding = line.match(/^\s*binding\s*=\s*"([^"]+)"/);
    if (binding) current.binding = binding[1];
    const id = line.match(/^\s*database_id\s*=\s*"([^"]+)"/);
    if (id) current.databaseId = id[1];
  }
  return ids;
}

let toml;
try {
  toml = await readFile(new URL("wrangler.toml", root), "utf8");
} catch {
  console.error("找不到 wrangler.toml。");
  process.exit(1);
}

const databases = parseD1Ids(toml);
for (const env of ["production", "preview"]) {
  const entry = databases.find((item) => item.env === env);
  if (!entry || entry.binding !== "DB" || !entry.databaseId) {
    problems.push(`wrangler.toml 缺少 ${env === "preview" ? "[[env.preview.d1_databases]]" : "[[d1_databases]]"}（binding = "DB"）段。`);
    continue;
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(entry.databaseId)) {
    problems.push(`${env} database_id "${entry.databaseId}" 不是合法 UUID。`);
  } else if (isPlaceholder(entry.databaseId)) {
    problems.push(`${env} database_id 仍是占位符。先运行 \`wrangler d1 create ${env === "preview" ? "pathlab-preview" : "pathlab"}\`，把返回的 ID 填入 wrangler.toml。`);
  }
}

const migrations = await readdir(new URL("migrations", root));
if (!migrations.some((file) => file.endsWith(".sql"))) {
  problems.push("migrations/ 下没有 .sql 迁移文件。");
}

// 本地 .dev.vars 只影响本地预览；线上变量需在 Pages 控制台为生产和预览分别配置。
let devVars;
try {
  devVars = await readFile(new URL(".dev.vars", root), "utf8");
} catch {
  devVars = null;
}
const required = ["SESSION_SECRET", "ADMIN_ACCESS_KEY", "LLM_MODELS", "LLM_DEFAULT_MODEL", "ZHIHU_ACCESS_SECRET"];
// 模型别名配置在 Pages 变量里（不在 wrangler.toml），从 .dev.vars 或 .env.example 读取。
const devSource = devVars ?? (await readFile(new URL(".env.example", root), "utf8").catch(() => ""));
const modelAliases = (devSource.match(/^LLM_MODELS\s*=\s*(.*)$/m)?.[1] ?? "")
  .split(",").map((alias) => alias.trim()).filter(Boolean);
for (const alias of modelAliases) required.push(`LLM_${alias.toUpperCase()}_API_KEY`, `LLM_${alias.toUpperCase()}_MODEL`);
const optional = [
  ...modelAliases.flatMap((alias) => [`LLM_${alias.toUpperCase()}_NAME`, `LLM_${alias.toUpperCase()}_PROFILE`,
    `LLM_${alias.toUpperCase()}_BASE_URL`, `LLM_${alias.toUpperCase()}_TOKEN_LIMIT_FIELD`, `LLM_${alias.toUpperCase()}_REASONING_LEVELS`]),
  "DAILY_MODEL_BUDGET_CNY", "PUBLIC_DAILY_MODEL_BUDGET_CNY", "PUBLIC_DAILY_ZHIHU_SEARCH_LIMIT",
  "ZHIHU_BASE_URL", "ZHIHU_OAUTH_APP_ID", "ZHIHU_OAUTH_APP_KEY",
];

const localValues = new Map(devVars?.split(/\r?\n/)
  .map((line) => line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/)?.slice(1))
  .filter(Boolean).map(([key, value]) => [key, value.trim()]) ?? []);
const missingLocal = required.filter((key) => !localValues.get(key));

console.log("必填（生产与预览分别配置 SESSION_SECRET 和 ADMIN_ACCESS_KEY，后者由 npm run admin:key 生成）：");
for (const key of required) console.log("  " + key + (devVars && !localValues.get(key) ? "  ← .dev.vars 缺失" : ""));
console.log("可选：");
for (const key of optional) console.log("  " + key);

if (problems.length) {
  console.error("\n部署自检未通过：");
  for (const problem of problems) console.error("  - " + problem);
  process.exit(1);
}
console.log("\nwrangler.toml 与 migrations 检查通过。线上 secrets 请在 Cloudflare Pages 控制台核对。" +
  (missingLocal.length ? ` 本地 .dev.vars 缺少：${missingLocal.join("、")}。` : ""));
