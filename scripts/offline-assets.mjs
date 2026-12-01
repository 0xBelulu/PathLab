import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../out/", import.meta.url);
async function assetPaths(directory) {
  const base = fileURLToPath(new URL(directory + "/", root));
  return (await readdir(base, { recursive: true, withFileTypes: true }))
    .filter((file) => file.isFile())
    .map((file) => "/" + directory + "/" + relative(base, join(file.parentPath, file.name)).replaceAll("\\", "/"))
    .sort();
}

const pages = { "/": "index.html", "/app": "app.html", "/research-plan": "research-plan.html" };
const [buildAssets, landingAssets] = await Promise.all([assetPaths("_next/static"), assetPaths("pathlab")]);
const portraits = (await readdir(new URL("avatars/", root))).filter((file) => /\.(png|svg)$/.test(file)).sort();
const publicAssets = ["/kanshan/idle.png", "/kanshan/working.png", "/kanshan/finished.webp", "/kanshan/atlas.webp",
  "/kanshan/idle.webp", "/kanshan/atlas-idle.webp",
  "/textures/paper-fiber.png", ...landingAssets, ...portraits.map((file) => "/avatars/" + file)];
const assets = [...Object.keys(pages), "/icon.svg", ...buildAssets, ...publicAssets];
const revision = createHash("sha256").update(JSON.stringify(assets));
const contents = await Promise.all([
  ...Object.values(pages), ...publicAssets.map((path) => path.slice(1)),
].map((file) => readFile(new URL(file, root))));
for (const content of contents) revision.update(content);
const hash = revision.digest("hex").slice(0, 16);
await writeFile(new URL("sw.js", root), `
const name = "pathlab-shell-${hash}";
const assets = ${JSON.stringify(assets)};
const cachedAssets = new Set(assets);
const pages = new Set(${JSON.stringify(Object.keys(pages))});
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(name).then((cache) => cache.addAll(assets)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith("pathlab-shell-") && key !== name)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") || request.method !== "GET") return;
  const page = url.pathname.endsWith("/") ? url.pathname.slice(0, -1) || "/" : url.pathname;
  if (request.mode === "navigate" && pages.has(page)) {
    const fallback = () => caches.open(name).then((cache) => cache.match(page));
    event.respondWith(fetch(request).then((response) => response.ok ? response : fallback(), fallback));
  } else if (cachedAssets.has(url.pathname)) {
    event.respondWith(caches.open(name).then((cache) => cache.match(url.pathname)).then((hit) => hit || fetch(request)));
  }
});
`);
