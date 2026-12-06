// 按天统计源码体量：只取已经结束的北京时间日期，并停在最后一次有提交的完整日。
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const TIME_ZONE = "Asia/Shanghai";
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".css", ".mjs", ".sql"]);
const EXCLUDED_PREFIXES = ["public/", "out/", ".next/", ".wrangler/", "node_modules/"];
const OUTPUT = path.resolve("data/code-growth.json");

function git(args, options = {}) {
  return execFileSync("git", args, {
    maxBuffer: 256 * 1024 * 1024,
    ...options,
  });
}

function gitText(args) {
  return git(args, { encoding: "utf8" });
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function beijingDate(value = new Date()) {
  const parts = dateFormat.formatToParts(value);
  const pick = (type) => parts.find((part) => part.type === type)?.value;
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

function shiftDate(date, days) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function enumerateDates(first, last) {
  const dates = [];
  for (let date = first; date <= last; date = shiftDate(date, 1)) dates.push(date);
  return dates;
}

function normalizeNumstatPath(file) {
  const braced = file.replace(/\{([^{}]*) => ([^{}]*)\}/g, "$2");
  if (braced !== file) return braced;
  const arrow = file.lastIndexOf("=>");
  return arrow === -1 ? file : file.slice(arrow + 2).trim();
}

function isSourceFile(file) {
  return SOURCE_EXTENSIONS.has(path.posix.extname(file))
    && !EXCLUDED_PREFIXES.some((prefix) => file.startsWith(prefix));
}

function countLines(buffer) {
  let lines = 0;
  for (const byte of buffer) if (byte === 0x0a) lines += 1;
  if (buffer.length > 0 && buffer[buffer.length - 1] !== 0x0a) lines += 1;
  return lines;
}

function isShallowRepository() {
  try {
    return gitText(["rev-parse", "--is-shallow-repository"]).trim() === "true";
  } catch {
    return false;
  }
}

function readCommittedData() {
  if (!existsSync(OUTPUT)) return undefined;
  try {
    return JSON.parse(readFileSync(OUTPUT, "utf8"));
  } catch {
    return undefined;
  }
}

const shallow = isShallowRepository();
if (shallow) {
  if (existsSync(OUTPUT)) {
    console.warn("code-growth: shallow clone, keeping committed data/code-growth.json");
    process.exit(0);
  }
  throw new Error("code-growth: shallow clone without data/code-growth.json; fetch full history first");
}

const today = beijingDate();
const lastCompleteDate = shiftDate(today, -1);
const log = gitText(["log", "--no-merges", "--format=%H%x09%aI", "HEAD"]).trim();

const commits = log
  ? log.split("\n").map((line) => {
      const [hash, iso] = line.split("\t");
      return { hash, date: beijingDate(new Date(iso)) };
    })
  : [];

const complete = commits.filter((commit) => commit.date <= lastCompleteDate);
if (complete.length === 0) {
  const previous = readCommittedData();
  if (previous) {
    console.warn(`code-growth: no complete day yet (${today}), keeping committed data/code-growth.json`);
    process.exit(0);
  }
  throw new Error(`code-growth: no complete day yet (${today})`);
}

const byDate = new Map();
for (const commit of complete) {
  const entry = byDate.get(commit.date);
  if (entry) {
    entry.commits += 1;
  } else {
    // git log 从新到旧，第一次遇到某天时就是当天的最后一个提交。
    byDate.set(commit.date, { commits: 1, lastCommit: commit.hash, added: 0, deleted: 0 });
  }
}

const dateByHash = new Map(complete.map((commit) => [commit.hash, commit.date]));
const numstat = gitText(["log", "--no-merges", "--numstat", "-M", "--format=%H", "HEAD"]);
let currentDate;
for (const line of numstat.split("\n")) {
  if (!line) continue;
  if (!line.includes("\t")) {
    currentDate = dateByHash.get(line.trim());
    continue;
  }
  if (!currentDate) continue;
  const [addedText, deletedText, ...pathParts] = line.split("\t");
  if (addedText === "-" || deletedText === "-") continue;
  const added = Number(addedText);
  const deleted = Number(deletedText);
  if (!Number.isFinite(added) || !Number.isFinite(deleted)) continue;
  if (!isSourceFile(normalizeNumstatPath(pathParts.join("\t")))) continue;
  const entry = byDate.get(currentDate);
  if (!entry) continue;
  entry.added += added;
  entry.deleted += deleted;
}

const dates = [...byDate.keys()].sort();
const firstDate = dates[0];
const lastActiveDate = dates[dates.length - 1];
const snapshotCache = new Map();

function snapshotFor(commit) {
  const cached = snapshotCache.get(commit);
  if (cached) return cached;

  const records = git(["ls-tree", "-r", "-z", commit]).toString("utf8").split("\0");
  const blobs = [];
  for (const record of records) {
    if (!record) continue;
    const tab = record.indexOf("\t");
    if (tab === -1) continue;
    const [, type, hash] = record.slice(0, tab).split(" ");
    const file = record.slice(tab + 1);
    if (type !== "blob") continue;
    if (!isSourceFile(file)) continue;
    blobs.push(hash);
  }

  if (blobs.length === 0) {
    const empty = { files: 0, lines: 0 };
    snapshotCache.set(commit, empty);
    return empty;
  }

  const output = git(["cat-file", "--batch"], {
    input: `${blobs.join("\n")}\n`,
  });
  let offset = 0;
  let lines = 0;
  for (let index = 0; index < blobs.length; index += 1) {
    const headerEnd = output.indexOf(0x0a, offset);
    if (headerEnd === -1) throw new Error(`code-growth: invalid cat-file output at ${index}`);
    const [, type, sizeText] = output.subarray(offset, headerEnd).toString("utf8").split(" ");
    const size = Number(sizeText);
    if (type !== "blob" || !Number.isFinite(size)) {
      throw new Error(`code-growth: unexpected cat-file header for ${blobs[index]}`);
    }
    const start = headerEnd + 1;
    lines += countLines(output.subarray(start, start + size));
    offset = start + size + 1;
  }

  const snapshot = { files: blobs.length, lines };
  snapshotCache.set(commit, snapshot);
  return snapshot;
}

const days = [];
let lastKnownCommit;
for (const date of enumerateDates(firstDate, lastActiveDate)) {
  const entry = byDate.get(date);
  if (entry) lastKnownCommit = entry.lastCommit;
  const snapshot = snapshotFor(lastKnownCommit);
  days.push({
    date,
    commits: entry?.commits ?? 0,
    files: snapshot.files,
    lines: snapshot.lines,
    added: entry?.added ?? 0,
    deleted: entry?.deleted ?? 0,
  });
}

const lastDay = days[days.length - 1];
const data = {
  firstDate,
  lastDate: lastDay.date,
  lastCommit: lastKnownCommit,
  timeZone: TIME_ZONE,
  sourceExtensions: [...SOURCE_EXTENSIONS],
  days,
  totals: {
    commits: days.reduce((total, day) => total + day.commits, 0),
    files: lastDay.files,
    lines: lastDay.lines,
    added: days.reduce((total, day) => total + day.added, 0),
    deleted: days.reduce((total, day) => total + day.deleted, 0),
  },
};

mkdirSync(path.dirname(OUTPUT), { recursive: true });
const next = `${JSON.stringify(data, null, 2)}\n`;
const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, "utf8") : "";
if (next !== current) writeFileSync(OUTPUT, next, "utf8");

const format = new Intl.NumberFormat("zh-CN");
console.log(
  `code-growth: ${data.firstDate}–${data.lastDate} · ${days.length} 天 · ` +
    `${data.totals.commits} 次提交 · ${format.format(days[0].lines)} → ${format.format(data.totals.lines)} 行`,
);
