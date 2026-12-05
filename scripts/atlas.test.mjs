import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentTestEnv } from "./helpers/agent-test-env.mjs";

const { require, React, renderToStaticMarkup } = createAgentTestEnv(import.meta.url);
const {
  applyAtlasChange, applyAtlasChanges, defaultAtlasFolderTitle, resolveAtlasLayout,
} = require("../lib/atlas.ts");
const { atlasOverviewView } = require("../lib/client/atlas-overview.ts");
const { flushAtlasPending, reconcileAtlasLayout } = require("../hooks/atlas-layout-sync.ts");
const { ApiRequestError } = require("../lib/client/client-api.ts");
const { AtlasFolderDetail } = require("../components/atlas/atlas-folder-detail.tsx");
const { AtlasInterviewDialog, AtlasInterviewTopics } = require("../components/atlas/atlas-interview.tsx");
const { AtlasTutorialTopics } = require("../components/atlas/atlas-topics.tsx");
const { AtlasPlaceDetail } = require("../components/atlas/atlas-place-detail.tsx");
const { ExplorationAtlas } = require("../components/atlas/exploration-atlas.tsx");

test("the map tutorial highlights the recommendation list once, until a topic is selected", () => {
  const recommendations = [
    { question: "第一题", reason: "推荐理由一" },
    { question: "第二题", reason: "推荐理由二" },
  ];
  const guide = { recommendations, resuming: true };
  const render = (props) => renderToStaticMarkup(React.createElement(AtlasTutorialTopics, {
    revealing: false, interviewGuide: guide, onSelect() {}, ...props,
  }));
  const choosing = render();
  assert.match(choosing, /<ul class="atlas-topic-list" data-tutorial-highlight="group">/);
  assert.equal(choosing.match(/data-tutorial-highlight=/g)?.length, 1);
  assert.doesNotMatch(choosing, /<button[^>]+data-tutorial-highlight=/);
  assert.match(choosing, /第一题.*第二题/);
  assert.doesNotMatch(render({ pendingTopic: "第二题" }), /data-tutorial-highlight=/);
  assert.doesNotMatch(render({ interviewGuide: undefined, onSelect: undefined }), /data-tutorial-highlight=/);
});

const places = [
  { id: "c1", title: "大目标", updatedAt: 100, revision: 1, status: "ready", atlas: { slot: 0, question: "要不要给普通生活找个大目标" } },
  { id: "c2", title: "热爱的事", updatedAt: 200, revision: 1, status: "ready", atlas: { slot: 1, question: "人一定要找到热爱的事吗" } },
  { id: "c3", title: "线性代数", updatedAt: 300, revision: 1, status: "ready", atlas: { slot: 2, question: "线性代数怎么学才不懵" } },
];

test("atlas layout merges cards into 新文件夹, tracks moves, and auto-dissolves down to one card", () => {
  const empty = { version: 0, folders: [], placements: [] };
  const folderId = "11111111-1111-4111-8111-111111111111";

  const created = applyAtlasChange(empty, {
    id: "op-1",
    action: "createFolder",
    folder: {
      id: folderId,
      title: defaultAtlasFolderTitle,
      anchorSlot: 1,
      offset: { x: 12, y: -24 },
      items: ["c2", "c1"],
      updatedAt: 10,
    },
  });
  assert.equal(created.folders.length, 1);
  assert.equal(created.folders[0].title, "新文件夹");

  const renamedAndAdded = applyAtlasChanges(created, [
    { id: "op-2", action: "renameFolder", folderId, title: "人生方向", updatedAt: 20 },
    { id: "op-3", action: "addToFolder", folderId, conversationId: "c3", updatedAt: 30 },
    // 过期位移不能覆盖更新的文件夹操作
    { id: "op-stale", action: "moveFolder", folderId, anchorSlot: 0, offset: { x: 99, y: 99 }, updatedAt: 5 },
    { id: "op-move", action: "moveFolder", folderId, anchorSlot: 1, offset: { x: 18, y: 14 }, updatedAt: 40 },
  ]);
  assert.equal(renamedAndAdded.folders[0].title, "人生方向");
  assert.deepEqual(renamedAndAdded.folders[0].items, ["c2", "c1", "c3"]);
  assert.deepEqual(renamedAndAdded.folders[0].offset, { x: 18, y: 14 });

  // 移出一条仍剩两条，文件夹继续保留
  const afterOneOut = applyAtlasChange(renamedAndAdded, {
    id: "op-4",
    action: "removeFromFolder",
    folderId,
    conversationId: "c3",
    placement: { anchorSlot: 1, offset: { x: 35, y: 60 } },
    updatedAt: 50,
  });
  assert.equal(afterOneOut.folders.length, 1);
  assert.deepEqual(afterOneOut.folders[0].items, ["c2", "c1"]);
  assert.deepEqual(afterOneOut.placements.find(({ conversationId }) => conversationId === "c3")?.offset, { x: 35, y: 60 });

  // 移出第二条后只剩最后一张 c2，文件夹自动解散并把 c2 留在文件夹原位
  const afterSecondOut = applyAtlasChange(afterOneOut, {
    id: "op-5",
    action: "removeFromFolder",
    folderId,
    conversationId: "c1",
    placement: { anchorSlot: 1, offset: { x: -12, y: 80 } },
    updatedAt: 60,
  });
  assert.equal(afterSecondOut.folders.length, 0);
  assert.deepEqual(afterSecondOut.placements.find(({ conversationId }) => conversationId === "c2"), {
    conversationId: "c2",
    anchorSlot: 1,
    offset: { x: 18, y: 14 },
    updatedAt: 60,
  });
});

test("resolveAtlasLayout unwraps a folder when a member disappears offline", () => {
  const snapshot = {
    version: 2,
    folders: [{ id: "11111111-1111-4111-8111-111111111111", title: "新文件夹", anchorSlot: 0, offset: { x: 5, y: 10 }, items: ["c1", "c2"], updatedAt: 100 }],
    placements: [],
  };
  const resolved = resolveAtlasLayout(snapshot, [], [places[0], places[2]]);
  assert.equal(resolved.folders.length, 0);
  assert.equal(resolved.standalone.length, 2);
  assert.deepEqual(resolved.standalone[0].offset, { x: 5, y: 10 });
  assert.equal(resolved.standalone[1].anchorSlot, 2);
});

test("new and existing unplaced explorations reuse nearby slots after grouping or deletion", () => {
  const older = { id: "older", atlas: { slot: 7 } };
  const newer = { id: "newer", atlas: { slot: 40 } };
  const moved = { id: "moved", atlas: { slot: 24 } };
  const folder = { id: "folder", title: "文件夹", anchorSlot: 0, offset: { x: 4, y: 10 }, items: ["c1", "c2"], updatedAt: 10 };
  const placement = { conversationId: moved.id, anchorSlot: 1, offset: { x: -5, y: 30 }, updatedAt: 12 };
  const snapshot = { version: 2, folders: [folder], placements: [placement] };
  const before = resolveAtlasLayout(snapshot, [], [places[0], places[1], older, moved]);
  assert.equal(before.previewSlot(newer.atlas.slot), 2);

  const resolved = resolveAtlasLayout(snapshot, [], [places[0], places[1], older, moved, newer]);
  const byId = new Map(resolved.standalone.map((place) => [place.item.id, place]));
  assert.equal(byId.get(older.id).anchorSlot, 7);
  assert.equal(byId.get(newer.id).anchorSlot, 2);
  assert.equal(byId.get(moved.id).anchorSlot, placement.anchorSlot);
  assert.deepEqual(byId.get(moved.id).offset, placement.offset);
  assert.deepEqual(resolved.folders[0].folder.offset, folder.offset);
});

test("atlas overview keeps the origin when it fits, fits a narrow map, and shows the newest card at minimum zoom", () => {
  const first = { left: 20, top: 100, right: 145, bottom: 180 };
  const latest = { left: 155, top: 390, right: 280, bottom: 470 };
  assert.deepEqual(atlasOverviewView([first, latest], { width: 850, height: 570 }, latest), { x: 0, y: 0, scale: 1 });

  const area = { width: 320, height: 320 };
  const contains = (piece, { x, y, scale }) => x + piece.left * scale >= 0 && x + piece.right * scale <= area.width &&
    y + piece.top * scale >= 0 && y + piece.bottom * scale <= area.height;
  const overview = atlasOverviewView([first, latest], area, latest);
  assert.ok(overview.scale < 1 && overview.scale > .5);
  assert.ok(contains(first, overview));
  assert.ok(contains(latest, overview));

  const outlier = { ...first, top: -2000, bottom: -1920 };
  const crowded = atlasOverviewView([outlier, first, latest], area, latest);
  assert.equal(crowded.scale, .5);
  assert.ok(contains(latest, crowded));
});

test("AtlasFolderDetail renders both folder child list and nested exploration detail", () => {
  const folder = { id: "11111111-1111-4111-8111-111111111111", title: "新文件夹", anchorSlot: 0, offset: { x: 0, y: 0 }, items: ["c1", "c2"], updatedAt: 10 };
  const baseProps = {
    panelId: "panel-1",
    folder,
    items: [places[0], places[1]],
    accountId: "acct",
    offline: true,
    opening: false,
    renamingFolder: false,
    renameFolderReady: true,
    renameBusy: false,
    renameReady: true,
    onSelectItem() {},
    onBackToFolder() {},
    onEjectItem() {},
    onStartRenameFolder() {},
    onFinishRenameFolder() {},
    onDissolveFolder() {},
    onLoadDetail: async () => ({ revision: 1, turnCount: 1 }),
    onOpen() {},
    onShare() {},
    onStartRenameChild() {},
    onFinishRenameChild() {},
    onDeleteChild: async () => {},
  };

  const listMarkup = renderToStaticMarkup(React.createElement(AtlasFolderDetail, baseProps));
  assert.ok(listMarkup.includes("文件夹 · 2 条探索"));
  assert.ok(listMarkup.includes("新文件夹"));
  assert.ok(listMarkup.includes("大目标"));
  assert.ok(listMarkup.includes("热爱的事"));
  assert.ok(listMarkup.includes("拆散文件夹"));

  const detailMarkup = renderToStaticMarkup(React.createElement(AtlasFolderDetail, { ...baseProps, activeItemId: "c1" }));
  assert.ok(detailMarkup.includes("返回「新文件夹」"));
  assert.ok(detailMarkup.includes("要不要给普通生活找个大目标"));
  assert.ok(detailMarkup.includes("打开画布"));

  const renameMarkup = renderToStaticMarkup(React.createElement(AtlasFolderDetail, {
    ...baseProps,
    renamingFolder: true,
    folderRename: { draft: "我的探索", error: "", onChange() {}, onCancel() {} },
  }));
  assert.ok(renameMarkup.includes("文件夹名称"));
  assert.ok(renameMarkup.includes('value="我的探索"'));
  assert.ok(!renameMarkup.includes("新文件夹"));
});

test("AtlasPlaceDetail shows the exploration name and edits it in place", () => {
  const item = places[0];
  const baseProps = {
    panelId: "place-panel",
    item,
    question: item.atlas.question,
    accountId: "acct",
    offline: true,
    opening: false,
    renaming: false,
    renameBusy: false,
    renameReady: true,
    onLoad: async () => ({ revision: 1, turnCount: 1 }),
    onOpen() {},
    onStartRename() {},
    onFinishRename() {},
  };

  const named = renderToStaticMarkup(React.createElement(AtlasPlaceDetail, baseProps));
  assert.match(named, /探索名称/);
  assert.match(named, /<h2 id="place-panel-title">大目标<\/h2>/);
  assert.match(named, /原始问题/);
  assert.match(named, /要不要给普通生活找个大目标/);

  const reverted = renderToStaticMarkup(React.createElement(AtlasPlaceDetail, {
    ...baseProps, item: { ...item, title: "新探索" }, question: "",
  }));
  assert.match(reverted, /<h2 id="place-panel-title">新探索<\/h2>/);
  assert.doesNotMatch(reverted, /原始问题/);

  const renaming = renderToStaticMarkup(React.createElement(AtlasPlaceDetail, {
    ...baseProps,
    renaming: true,
    inlineRename: { draft: "新目标", error: "", onChange() {}, onCancel() {} },
  }));
  assert.match(renaming, /探索名称/);
  assert.match(renaming, /value="新目标"/);
  assert.doesNotMatch(renaming, /<h2/);
});

const atlasProps = {
  items: places,
  accountId: "acct",
  headingRef: { current: null },
  manageRef: { current: null },
  managing: false,
  loading: false,
  loaded: true,
  opening: false,
  error: "",
  offline: true,
  onManage() {},
  onLoadDetail: async () => ({ revision: 1, turnCount: 1 }),
  onOpen() {},
  onShare() {},
  onRename: async () => {},
  onDelete: async () => {},
};

test("the atlas reads an empty map silently and keeps the confirmed empty state during refresh", () => {
  const render = (state) => renderToStaticMarkup(React.createElement(ExplorationAtlas, { ...atlasProps, items: [], ...state }));
  const initial = render({ loading: true, loaded: false });
  const settled = render({ loading: false, loaded: true });
  const refreshing = render({ loading: true, loaded: true });

  assert.match(initial, /aria-busy="true"/);
  assert.match(initial, /class="atlas-compass"/);
  assert.doesNotMatch(initial, /atlas-survey|正在读取探索地图|class="atlas-empty"/);
  assert.match(settled, /class="atlas-empty">选一个问题，留下你的第一个地点。/);
  assert.equal(refreshing, settled);
});

test("the atlas renders one overview control, read-only tutorial recommendations, and sparse slots", () => {
  const readOnly = renderToStaticMarkup(React.createElement(ExplorationAtlas, atlasProps));
  const interactive = renderToStaticMarkup(React.createElement(ExplorationAtlas, { ...atlasProps, onTopic() {} }));
  const topicPanel = (markup) => markup.match(/<section class="atlas-topics[^"]*"[^>]*>.*?<\/section>/s)?.[0] ?? "";

  assert.match(readOnly, /我的探索地图/);
  assert.match(readOnly, /atlas-drag-ghost/);
  assert.equal([...interactive.matchAll(/回到起点/g)].length, 1);
  assert.doesNotMatch(interactive, /放全/);
  assert.match(topicPanel(readOnly), /data-read-only="true".*下一站.*继续和小山聊.*教程示例/s);
  assert.equal([...topicPanel(readOnly).matchAll(/<small>[^<]+<\/small>/g)].length, 2);
  assert.equal([...topicPanel(readOnly).matchAll(/<button[^>]*disabled=""/g)].length, 3);
  assert.doesNotMatch(topicPanel(readOnly), /换一换/);
  assert.match(topicPanel(interactive), /换一换/);
  assert.doesNotMatch(topicPanel(interactive), /data-read-only|disabled=""/);

  const sparse = renderToStaticMarkup(React.createElement(ExplorationAtlas, {
    ...atlasProps, items: [...places, { ...places[0], id: "remote", atlas: { slot: 999_999, question: "新的探索" } }],
  }));
  assert.equal([...sparse.matchAll(/class="atlas-region"/g)].length, 1);
  assert.match(sparse, /data-canvas-item="place:remote"/);

  const cached = renderToStaticMarkup(React.createElement(ExplorationAtlas, {
    ...atlasProps, items: [{ ...places[0], id: "cached", title: "新探索", atlas: undefined }, ...places],
  }));
  assert.match(cached, /data-canvas-item="place:cached".*?class="atlas-place-text">新探索<\/span>/s);
});

test("the atlas keeps folder DOM order when a move reorders the synced snapshot", () => {
  const items = [...places, { ...places[0], id: "c4", atlas: { slot: 3, question: "新的探索" } }];
  const life = { id: "life", title: "生活", anchorSlot: 0, offset: { x: 0, y: 0 }, items: ["c1", "c2"], updatedAt: 10 };
  const work = { id: "work", title: "工作", anchorSlot: 0, offset: { x: 30, y: 60 }, items: ["c3", "c4"], updatedAt: 20 };
  const movedLife = { ...life, offset: { x: 10, y: 20 }, updatedAt: 30 };

  function folderOrder(folders) {
    const markup = renderToStaticMarkup(React.createElement(ExplorationAtlas, {
      ...atlasProps, items, memoryLayout: { current: { version: 1, folders, placements: [], pending: [] } },
    }));
    return Array.from(markup.matchAll(/data-canvas-item="folder:([^"]+)"/g), ([, id]) => id);
  }

  assert.deepEqual(folderOrder([life, work]), ["life", "work"]);
  assert.deepEqual(folderOrder([work, movedLife]), ["life", "work"]);
});

test("server-rejected atlas moves settle without discarding newer queued moves", async () => {
  const confirmed = { version: 1, folders: [], placements: [] };
  const rejected = { id: "rejected", action: "movePlace", conversationId: "c1", anchorSlot: 0, offset: { x: 21, y: 10 }, updatedAt: 10 };
  const accepted = { id: "accepted", action: "movePlace", conversationId: "c2", anchorSlot: 1, offset: { x: 8, y: 9 }, updatedAt: 20 };
  const queued = { id: "queued", action: "movePlace", conversationId: "c3", anchorSlot: 2, offset: { x: -3, y: 12 }, updatedAt: 30 };
  const cached = { ...confirmed, pending: [rejected, accepted, queued] };
  const before = resolveAtlasLayout(cached, cached.pending, places);
  assert.deepEqual(before.standalone.find(({ item }) => item.id === "c1").offset, rejected.offset);

  const receipt = await flushAtlasPending([rejected, accepted], async (change) => {
    if (change === rejected) throw new ApiRequestError(404, "atlas_source_missing", "Fixture: missing source");
  }, () => false);
  const snapshot = { ...applyAtlasChange(confirmed, accepted), version: 2 };
  const layout = reconcileAtlasLayout(cached, snapshot, receipt);
  const after = resolveAtlasLayout(layout, layout.pending, places);
  const offset = (id) => after.standalone.find(({ item }) => item.id === id).offset;
  assert.deepEqual(offset("c1"), { x: 0, y: 0 });
  assert.deepEqual(offset("c2"), accepted.offset);
  assert.deepEqual(offset("c3"), queued.offset);
  assert.deepEqual(layout.pending, [queued]);
  const replacement = { ...rejected, id: "replacement", offset: { x: 31, y: 40 }, updatedAt: 30 };
  const superseded = reconcileAtlasLayout({ ...cached, pending: [replacement] }, snapshot, receipt);
  assert.deepEqual(superseded.pending, [replacement]);
});

test("transient atlas errors leave edits queued", async () => {
  const moved = { id: "retry", action: "movePlace", conversationId: "c1", anchorSlot: 0, offset: { x: 1, y: 2 }, updatedAt: 10 };
  await assert.rejects(flushAtlasPending([moved], async () => {
    throw new ApiRequestError(503, "offline", "Fixture: temporary failure");
  }, () => false), { status: 503 });
});

test("tutorial atlas does not expose real map-sync feedback", () => {
  const layout = { version: 1, folders: [], placements: [], pending: [] };
  const markup = renderToStaticMarkup(React.createElement(ExplorationAtlas, {
    ...atlasProps, memoryLayout: { current: layout },
  }));
  assert.doesNotMatch(markup, /sync-notice/);
});

test("The next-station illustration is decorative and separate from the live recommendation region", () => {
  const render = (props) => renderToStaticMarkup(React.createElement(AtlasInterviewDialog, {
    conversation: "对话", destinations: React.createElement("button", null, "开始探索"),
    onClose() {}, ...props,
  }));
  assert.match(render({ showDestinationArt: true }), /data-destination-art="true".*aria-live="polite"><button>开始探索<\/button><\/div><\/div><div class="atlas-interview-destination-art" aria-hidden="true">.*<img src="\/pathlab\/next-station.webp" alt=""/s);
  assert.doesNotMatch(render({}), /next-station\.webp/);
  assert.match(render({ tutorial: true, guideToDestinations: true, showDestinationArt: true }), /data-tutorial-note="next-stops".*next-station\.webp/s);
});

test("AtlasInterviewTopics shows the chalkboard callout and hides the empty note only while the launch guide is active and enabled", () => {
  const baseInterviewProps = {
    accountId: "acct",
    connected: true,
    modelCatalog: { models: [] },
    interview: { loadError: "" },
    exploredQuestions: new Set(),
    opening: false,
    triggerRef: { current: null },
    revealing: false,
    onSelect() {},
  };

  const guided = renderToStaticMarkup(React.createElement(AtlasInterviewTopics, {
    ...baseInterviewProps, launchFlash: true,
  }));
  assert.match(guided, /class="paper-action atlas-interview-launch"[^>]*data-spotlight=""/);
  assert.match(guided, /class="atlas-launch-callout"[^>]*>.*点这儿，先和小山聊聊/s);
  assert.match(guided, /class="atlas-topics-empty-note"[^>]*data-callout-hidden="true"/);

  const settled = renderToStaticMarkup(React.createElement(AtlasInterviewTopics, {
    ...baseInterviewProps, launchFlash: false,
  }));
  assert.doesNotMatch(settled, /data-spotlight|atlas-launch-callout|data-callout-hidden/);

  const offlineEmpty = renderToStaticMarkup(React.createElement(AtlasInterviewTopics, {
    ...baseInterviewProps, connected: false, launchFlash: true,
  }));
  assert.doesNotMatch(offlineEmpty, /data-spotlight|atlas-launch-callout|data-callout-hidden/);
  assert.match(offlineEmpty, /联网后可查看小山的推荐/);
});

test("AtlasInterviewTopics keeps the last cards and launch label when refresh is pending, fails, or goes offline", () => {
  const topics = {
    started: true,
    recommendations: [{ question: "第一次去兴趣活动怎么开口搭话？", reason: "看看别人的第一次。" }],
  };
  const render = (connected, loadError, exploredQuestions = new Set()) => renderToStaticMarkup(React.createElement(AtlasInterviewTopics, {
    accountId: "acct", connected, modelCatalog: { models: [] }, interview: { topics, loadError },
    exploredQuestions, opening: false, triggerRef: { current: null }, revealing: false, onSelect() {},
  }));

  for (const markup of [render(true, ""), render(true, "读取超时"), render(false, "")]) {
    assert.match(markup, /继续和小山聊/);
    assert.match(markup, /第一次去兴趣活动怎么开口搭话/);
    assert.match(markup, /看看别人的第一次/);
    assert.doesNotMatch(markup, /正在读取下一站|暂时读不到推荐|联网后可查看小山的推荐/);
  }
  const explored = render(true, "读取超时", new Set([topics.recommendations[0].question]));
  assert.match(explored, /这组题目已探索过/);
  assert.doesNotMatch(explored, /第一次去兴趣活动怎么开口搭话/);
});
