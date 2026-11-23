import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../out/", import.meta.url);
const build = fileURLToPath(new URL("_next/static/", root));
const files = (await readdir(build, { recursive: true, withFileTypes: true }))
  .filter((file) => file.isFile())
  .map((file) => relative(build, join(file.parentPath, file.name)).replaceAll("\\", "/"))
  .sort();
const portraits = (await readdir(new URL("avatars/", root))).filter((file) => /\.(png|svg)$/.test(file)).sort();
const assets = ["/", "/icon.svg", "/kanshan/idle.png", "/kanshan/working.png", "/kanshan/finished.webp", "/kanshan/atlas.webp", "/kanshan/atlas-idle.gif",
  ...files.map((file) => "/_next/static/" + file), ...portraits.map((file) => "/avatars/" + file)];
const html = await readFile(new URL("index.html", root));
const hash = createHash("sha256").update(html).update(JSON.stringify(assets)).digest("hex").slice(0, 16);
await writeFile(new URL("sw.js", root), `
const name = "pathlab-shell-${hash}";
const assets = ${JSON.stringify(assets)};
const cachedAssets = new Set(assets);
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
  if (request.mode === "navigate" && url.pathname === "/") {
    const fallback = () => caches.open(name).then((cache) => cache.match("/"));
    event.respondWith(fetch(request).then((response) => response.ok ? response : fallback(), fallback));
  } else if (cachedAssets.has(url.pathname)) {
    event.respondWith(caches.open(name).then((cache) => cache.match(url.pathname)).then((hit) => hit || fetch(request)));
  }
});
`);
