import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fileURLToPath } from "node:url";
import { transpiledRequire } from "./helpers/transpile.mjs";

const { require, restore } = transpiledRequire(import.meta.url);
const { foldCodeGrowthDays, growthBarHeight } = require("../lib/code-growth.ts");
const { GrowthPanel } = require("../components/about/growth-panel.tsx");
const realGrowth = require("../data/code-growth.json");
restore();

function makeDay(date, { commits = 0, added = 0, deleted = 0, lines = 66307, files = 387 } = {}) {
  return { date, commits, files, lines, added, deleted };
}

function addDays(date, offset) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + offset)).toISOString().slice(0, 10);
}

// 固定 21 天高活跃基准样本，避免测试随 data/code-growth.json 每日更新而失真。
const sprintDays = Array.from({ length: 21 }, (_, index) => {
  const date = addDays("2026-11-15", index);
  if (date === "2026-11-18") return makeDay(date, { commits: 1, added: 147, deleted: 46, lines: 12166 });
  if (date === "2026-11-22") return makeDay(date, { commits: 22, added: 3726, deleted: 5351, lines: 17537 });
  if (date === "2026-11-27") return makeDay(date, { commits: 19, added: 12983, deleted: 6205, lines: 37051 });
  return makeDay(date, {
    commits: 15,
    added: 3500,
    deleted: 1200,
    lines: index === 20 ? 66307 : 7055 + index * 2900,
  });
});

const sprintGrowth = {
  firstDate: sprintDays[0].date,
  lastDate: sprintDays[sprintDays.length - 1].date,
  lastCommit: "fixture",
  timeZone: "Asia/Shanghai",
  sourceExtensions: [".ts", ".tsx", ".css", ".mjs", ".sql"],
  days: sprintDays,
  totals: sprintDays.reduce(
    (totals, day) => ({
      commits: totals.commits + day.commits,
      files: day.files,
      lines: day.lines,
      added: totals.added + day.added,
      deleted: totals.deleted + day.deleted,
    }),
    { commits: 0, files: 0, lines: 0, added: 0, deleted: 0 },
  ),
};

test("foldCodeGrowthDays keeps the 21-day sprint intact while preserving isolated minor days", () => {
  const columns = foldCodeGrowthDays(sprintDays);
  assert.equal(columns.length, sprintDays.length);
  assert.ok(columns.every((column) => !column.merged));
  assert.equal(columns[3].lastDate, "2026-11-18");
  assert.equal(columns[3].added, 147);
});

test("foldCodeGrowthDays collapses consecutive quiet/minor days into up to 4-day non-empty buckets", () => {
  const sprint = sprintDays;
  const maintenance = [
    makeDay("2026-12-06", { commits: 0, lines: 66307 }),
    makeDay("2026-12-07", { commits: 1, added: 40, deleted: 12, lines: 66335 }),
    makeDay("2026-12-08", { commits: 0, lines: 66335 }),
    makeDay("2026-12-09", { commits: 2, added: 95, deleted: 20, lines: 66410 }),
    makeDay("2026-12-10", { commits: 0, lines: 66410 }),
    makeDay("2026-12-11", { commits: 0, lines: 66410 }),
    makeDay("2026-12-12", { commits: 1, added: 30, deleted: 10, lines: 66430 }),
    makeDay("2026-12-13", { commits: 0, lines: 66430 }),
    makeDay("2026-12-14", { commits: 0, lines: 66430 }),
    makeDay("2026-12-15", { commits: 1, added: 50, deleted: 15, lines: 66465 }),
    makeDay("2026-12-16", { commits: 0, lines: 66465 }),
    makeDay("2026-12-17", { commits: 0, lines: 66465 }),
    makeDay("2026-12-18", { commits: 0, lines: 66465 }),
    makeDay("2026-12-19", { commits: 1, added: 60, deleted: 25, lines: 66500 }),
  ];

  const columns = foldCodeGrowthDays([...sprint, ...maintenance]);
  assert.ok(columns.length <= 28, `expected <= 28 columns, got ${columns.length}`);
  assert.equal(columns.slice(0, sprint.length).every((col) => !col.merged), true);

  const folded = columns.slice(sprint.length);
  assert.equal(folded.length, 4);
  assert.ok(folded.every((col) => col.merged && col.commits > 0));
  assert.deepEqual(
    folded.map((col) => [col.firstDate, col.lastDate, col.spanDays, col.activeDays, col.commits]),
    [
      ["2026-12-06", "2026-12-09", 4, 2, 3],
      ["2026-12-10", "2026-12-13", 4, 1, 1],
      ["2026-12-14", "2026-12-17", 4, 1, 1],
      ["2026-12-18", "2026-12-19", 2, 1, 1],
    ],
  );
  assert.equal(folded[0].added, 135);
  assert.equal(folded[0].deleted, 32);
  assert.equal(folded[3].lines, 66500);
});

test("foldCodeGrowthDays splits minor runs automatically when a big sprint day follows", () => {
  const days = [
    ...sprintDays,
    makeDay("2026-12-06", { commits: 1, added: 80, deleted: 20, lines: 66367 }),
    makeDay("2026-12-07", { commits: 0, lines: 66367 }),
    makeDay("2026-12-08", { commits: 1, added: 60, deleted: 10, lines: 66417 }),
    makeDay("2026-12-09", { commits: 0, lines: 66417 }),
    makeDay("2026-12-10", { commits: 0, lines: 66417 }),
    makeDay("2026-12-11", { commits: 8, added: 2200, deleted: 400, lines: 68217 }),
  ];

  const columns = foldCodeGrowthDays(days);
  const tail = columns.slice(sprintDays.length);
  assert.equal(tail.length, 2);
  assert.equal(tail[0].merged, true);
  assert.equal(tail[0].firstDate, "2026-12-06");
  assert.equal(tail[0].lastDate, "2026-12-10");
  assert.equal(tail[0].commits, 2);
  assert.equal(tail[1].merged, false);
  assert.equal(tail[1].lastDate, "2026-12-11");
  assert.equal(tail[1].added, 2200);
});

test("foldCodeGrowthDays enforces maxColumns across long timelines while preserving peak anchors", () => {
  const longMaintenance = Array.from({ length: 90 }, (_, index) => {
    const date = addDays("2026-12-06", index);
    const active = index % 3 === 0;
    return makeDay(date, {
      commits: active ? 1 : 0,
      added: active ? 70 : 0,
      deleted: active ? 20 : 0,
      lines: 66307 + Math.floor(index / 3) * 50,
    });
  });

  const columns = foldCodeGrowthDays([...sprintDays, ...longMaintenance]);
  assert.ok(columns.length <= 28, `expected <= 28 columns, got ${columns.length}`);
  assert.ok(columns.some((col) => !col.merged && col.lastDate === "2026-11-27"));
  assert.ok(columns.some((col) => !col.merged && col.lastDate === "2026-11-22"));
  assert.equal(columns[columns.length - 1].lastDate, longMaintenance[longMaintenance.length - 1].date);

  const manyBigDays = Array.from({ length: 40 }, (_, index) =>
    makeDay(addDays("2026-11-01", index), {
      commits: 8,
      added: 1200 + (index === 10 ? 9000 : (index % 5) * 300),
      deleted: 300,
      lines: 1000 + index * 900,
    }),
  );
  const capped = foldCodeGrowthDays(manyBigDays);
  assert.ok(capped.length <= 28 && capped.length >= 20, `expected 20..28 columns, got ${capped.length}`);

  const alternatingHuge = Array.from({ length: 34 }, (_, index) =>
    makeDay(addDays("2026-11-01", index), {
      commits: 10,
      added: index === 5 ? 12000 : index % 2 === 0 ? 7000 : 1200,
      deleted: index === 12 ? 6000 : 300,
      lines: 1000 + index * 1000 - (index === 12 ? 8000 : 0),
    }),
  );
  const compacted = foldCodeGrowthDays(alternatingHuge);
  assert.ok(compacted.length <= 28, `expected <= 28 columns, got ${compacted.length}`);
  assert.ok(compacted.some((col) => col.lastDate === "2026-11-06" && !col.merged));
});

test("foldCodeGrowthDays keeps at least two columns for small datasets and growthBarHeight uses sqrt + 3px floor", () => {
  const twoSmallDays = [
    makeDay("2026-12-01", { commits: 1, added: 15, deleted: 5, lines: 10 }),
    makeDay("2026-12-02", { commits: 1, added: 20, deleted: 5, lines: 25 }),
  ];
  assert.equal(foldCodeGrowthDays(twoSmallDays).length, 2);

  assert.equal(growthBarHeight(0, 12983, 84), 0);
  assert.equal(growthBarHeight(12983, 12983, 84), 84);
  assert.equal(growthBarHeight(5, 12983, 84), 3);
  const medium = growthBarHeight(147, 12983, 84);
  assert.ok(medium > 8 && medium < 10, `expected sqrt height around 8.94, got ${medium}`);
});

test("GrowthPanel renders merged maintenance bars with square-root heights and updated tooltip/labels", () => {
  const extendedDays = [
    ...sprintDays,
    makeDay("2026-12-06", { commits: 1, added: 50, deleted: 10, lines: 66347 }),
    makeDay("2026-12-07", { commits: 0, lines: 66347 }),
    makeDay("2026-12-08", { commits: 1, added: 70, deleted: 20, lines: 66397 }),
  ];
  const extended = {
    ...sprintGrowth,
    lastDate: "2026-12-08",
    days: extendedDays,
    totals: {
      ...sprintGrowth.totals,
      commits: sprintGrowth.totals.commits + 2,
      lines: 66397,
      added: sprintGrowth.totals.added + 120,
      deleted: sprintGrowth.totals.deleted + 30,
    },
  };

  const numberFormat = new Intl.NumberFormat("zh-CN");
  const markup = renderToStaticMarkup(createElement(GrowthPanel, { growth: extended }));
  assert.match(markup, /GROWTH · 11\/15–12\/08/);
  assert.match(markup, new RegExp(`${extendedDays.length} 天 · ${numberFormat.format(extended.totals.commits)} 次提交`));
  assert.match(markup, /about-growth-add is-merged/);
  assert.match(markup, /about-growth-del is-merged/);
  assert.match(markup, /每日或合并区间写入与删除/);
  assert.equal((markup.match(/class="about-growth-add/g) ?? []).length, foldCodeGrowthDays(extendedDays).length);

  // 真实 data/code-growth.json 只需能正常渲染且总数与文件一致，不写死日期或提交数。
  const realMarkup = renderToStaticMarkup(createElement(GrowthPanel, { growth: realGrowth }));
  assert.match(
    realMarkup,
    new RegExp(`${realGrowth.days.length} 天 · ${numberFormat.format(realGrowth.totals.commits)} 次提交`),
  );
});

test("scripts/code-growth.mjs stops at the last active completed day instead of trailing empty days", () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "pathlab-growth-"));
  const scriptPath = fileURLToPath(new URL("./code-growth.mjs", import.meta.url));
  const runGit = (args, env) =>
    execFileSync("git", args, {
      cwd: tmpDir,
      env: { ...process.env, ...env },
      encoding: "utf8",
    });

  try {
    runGit(["init", "-b", "main"]);
    runGit(["config", "core.autocrlf", "false"]);
    runGit(["config", "user.name", "Test"]);
    runGit(["config", "user.email", "test@example.com"]);

    mkdirSync(path.join(tmpDir, "app"), { recursive: true });
    writeFileSync(path.join(tmpDir, "app/index.ts"), "export const a = 1;\nexport const b = 2;\n", "utf8");
    runGit(["add", "app/index.ts"]);
    runGit(["commit", "-m", "day 1"], {
      GIT_AUTHOR_DATE: "2026-11-15T12:00:00+08:00",
      GIT_COMMITTER_DATE: "2026-11-15T12:00:00+08:00",
    });

    writeFileSync(
      path.join(tmpDir, "app/index.ts"),
      "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n",
      "utf8",
    );
    runGit(["add", "app/index.ts"]);
    runGit(["commit", "-m", "day 3"], {
      GIT_AUTHOR_DATE: "2026-11-17T12:00:00+08:00",
      GIT_COMMITTER_DATE: "2026-11-17T12:00:00+08:00",
    });

    execFileSync(process.execPath, [scriptPath], { cwd: tmpDir, encoding: "utf8" });
    const output = JSON.parse(readFileSync(path.join(tmpDir, "data/code-growth.json"), "utf8"));
    assert.equal(output.firstDate, "2026-11-15");
    assert.equal(output.lastDate, "2026-11-17");
    assert.deepEqual(
      output.days.map((day) => [day.date, day.commits, day.lines]),
      [
        ["2026-11-15", 1, 2],
        ["2026-11-16", 0, 2],
        ["2026-11-17", 1, 3],
      ],
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
