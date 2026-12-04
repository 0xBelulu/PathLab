import { access, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const { values } = parseArgs({ options: { site: { type: "string" }, port: { type: "string" }, data: { type: "string" } } });
const data = resolve(values.data ?? join(root, ".pathlab-local"));
const port = Number(values.port ?? 8790);
if (!Number.isInteger(port) || port < 1024 || port > 65_535) throw new Error("请提供有效的本机端口。");
const assets = join(root, "out");
await access(join(assets, "app.html")).catch(() => { throw new Error("请先运行 npm run build 生成本机工作台页面。"); });
await mkdir(data, { recursive: true, mode: 0o700 });
const bundle = join(data, "local-server.cjs");
const { outputFiles } = await build({ absWorkingDir: root, entryPoints: ["lib/server/local/server.ts"],
  bundle: true, platform: "node", target: "node22", format: "cjs", write: false });
await writeFile(bundle, outputFiles[0].contents);
const { startLocalServer } = createRequire(import.meta.url)(bundle);
await startLocalServer({ origin: values.site ?? "https://pathlab-9oe.pages.dev", port,
  database: join(data, "workspace.sqlite"), migrations: join(root, "migrations"), assets });
console.log(`本机工作台 http://127.0.0.1:${port}/app`);
