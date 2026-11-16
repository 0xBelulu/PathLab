import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [action, value, ...flags] = process.argv.slice(2);
const remote = flags.includes("--remote");
const preview = flags.includes("--preview");
if (!value || !["create", "rotate", "disable"].includes(action)
  || flags.some((flag) => flag !== "--remote" && flag !== "--preview") || (preview && !remote)
  || (action === "create" ? !value.trim() || value.length > 100 : !/^[a-f0-9-]{36}$/.test(value))) {
  console.error("用法：npm run account -- create <账号名> | rotate <账号 ID> | disable <账号 ID> [--remote] [--preview]");
  process.exit(1);
}

const id = action === "create" ? randomUUID() : value;
const secret = action === "disable" ? "" : randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(secret).digest("hex");
const sqlName = value.trim().replaceAll("'", "''");
const sql = action === "create"
  ? `INSERT INTO accounts (id, name, key_hash) VALUES ('${id}', '${sqlName}', '${hash}')`
  : action === "rotate"
    ? `UPDATE accounts SET key_hash = '${hash}', key_version = key_version + 1 WHERE id = '${id}' AND disabled = 0`
    : `UPDATE accounts SET disabled = 1, key_version = key_version + 1 WHERE id = '${id}'`;
const cli = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const result = spawnSync(process.execPath,
  [cli, "d1", "execute", "DB", remote ? "--remote" : "--local", ...(preview ? ["--env", "preview"] : []),
    "--json", "--command", sql + " RETURNING id"],
  { encoding: "utf8" });
if (result.status !== 0) {
  console.error(result.stderr || "账号操作未完成。");
  process.exit(1);
}
if (!JSON.parse(result.stdout).some((item) => item.success && item.results?.[0]?.id === id)) {
  console.error("账号不存在或已停用。");
  process.exit(1);
}
console.log("账号 ID " + id);
if (secret) console.log("个人登录 key pl_" + id + "." + secret);
