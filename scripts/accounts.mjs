import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { hashPassword, normalizeUsername } from "../lib/server/passwords.cjs";

const [action, ...args] = process.argv.slice(2);
const positional = args.filter((arg) => !arg.startsWith("--"));
const flags = args.filter((arg) => arg.startsWith("--"));
const [input, displayName] = positional;
const username = normalizeUsername(input);
const name = (displayName ?? username ?? "").trim();
const remote = flags.includes("--remote");
const preview = flags.includes("--preview");

if (!username || !["create", "reset", "disable"].includes(action)
  || (action === "create" ? positional.length > 2 || !name || name.length > 40 : positional.length !== 1)
  || flags.some((flag) => !["--remote", "--preview"].includes(flag)) || (preview && !remote)) {
  console.error("用法：npm run account -- create <用户名> [显示名称] [--remote] [--preview]");
  console.error("      npm run account -- reset|disable <用户名> [--remote] [--preview]");
  process.exit(1);
}

const password = action === "disable" ? undefined : randomBytes(24).toString("base64url");
const hash = password ? await hashPassword(password) : undefined;
const now = Date.now();
const sql = action === "create"
  ? `INSERT INTO accounts (id, username, name, password_hash, status, created_at)
     VALUES ('${randomUUID()}', '${username}', '${name.replaceAll("'", "''")}', '${hash}', 'active', ${now})
     ON CONFLICT(username) DO NOTHING`
  : action === "reset"
    ? `UPDATE accounts SET password_hash = '${hash}', session_version = session_version + 1
       WHERE username = '${username}' AND status = 'active'`
    : `UPDATE accounts SET status = 'disabled', status_changed_at = ${now}, status_changed_by_label = '命令行',
       session_version = session_version + 1 WHERE username = '${username}' AND status = 'active'`;
const cli = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const result = spawnSync(process.execPath, [
  cli, "d1", "execute", "DB", remote ? "--remote" : "--local", ...(preview ? ["--env", "preview"] : []),
  "--json", "--command", sql + " RETURNING username",
], { encoding: "utf8" });
if (result.status !== 0) {
  console.error(result.stderr || result.error?.message || "账号操作未完成。");
  process.exit(1);
}
if (!JSON.parse(result.stdout).some((item) => item.success && item.results?.[0]?.username === username)) {
  console.error(action === "create" ? "该用户名已存在。" : "没有可执行该操作的账号。");
  process.exit(1);
}
console.log("用户名 " + username);
if (password) console.log("密码 " + password);
