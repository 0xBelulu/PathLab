import type { CSSProperties } from "react";

export type AtlasOffset = { x: number; y: number };
export type AtlasMergeTarget = { kind: "place" | "folder"; id: string };

export type AtlasFolder = {
  id: string;
  title: string;
  anchorSlot: number;
  offset: AtlasOffset;
  items: string[];
  updatedAt: number;
};

export type AtlasPlacement = {
  conversationId: string;
  anchorSlot: number;
  offset: AtlasOffset;
  updatedAt: number;
};

export type AtlasSnapshot = {
  version: number;
  folders: AtlasFolder[];
  placements: AtlasPlacement[];
};

export type AtlasChange =
  | { id: string; action: "movePlace"; conversationId: string; anchorSlot: number; offset: AtlasOffset; updatedAt: number }
  | { id: string; action: "moveFolder"; folderId: string; anchorSlot: number; offset: AtlasOffset; updatedAt: number }
  | { id: string; action: "createFolder"; folder: AtlasFolder }
  | { id: string; action: "renameFolder"; folderId: string; title: string; updatedAt: number }
  | { id: string; action: "addToFolder"; folderId: string; conversationId: string; updatedAt: number }
  | { id: string; action: "removeFromFolder"; folderId: string; conversationId: string; placement: { anchorSlot: number; offset: AtlasOffset }; updatedAt: number }
  | { id: string; action: "dissolveFolder"; folderId: string; placements: Array<{ conversationId: string; anchorSlot: number; offset: AtlasOffset }>; updatedAt: number };

export const defaultAtlasFolderTitle = "新文件夹";
export const atlasFolderTitleLimit = 100;
export const atlasSlotLimit = 1_000_000;
export const atlasOffsetXLimit = 10_000;
export const atlasOffsetYLimit = 1_000_000;
export const atlasUuidPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;

/** 地点在地图上的排布：宽屏用百分比坐标，窄屏改成纵向像素坐标。 */
export const atlasPositions = [
  { x: 38, y: 37, narrowX: 29, narrowY: 76 },
  { x: 85, y: 20, narrowX: 73, narrowY: 148 },
  { x: 14, y: 74, narrowX: 24, narrowY: 220 },
  { x: 63, y: 67, narrowX: 70, narrowY: 292 },
  { x: 14, y: 22, narrowX: 29, narrowY: 364 },
  { x: 63, y: 24, narrowX: 74, narrowY: 436 },
  { x: 38, y: 84, narrowX: 23, narrowY: 508 },
  { x: 85, y: 59, narrowX: 68, narrowY: 580 },
];

export function atlasPlacePosition(slot: number) {
  const { x, y, narrowX, narrowY } = atlasPositions[slot % atlasPositions.length];
  return {
    style: {
      "--atlas-x": `${x}%`, "--atlas-y": `${y}%`,
      "--atlas-narrow-x": narrowX, "--atlas-narrow-y": `${narrowY}px`,
    } as CSSProperties,
    "data-side": x >= 50 ? "left" : "right",
    "data-vertical": y >= 50 ? "above" : "below",
    "data-narrow-vertical": narrowY >= 364 ? "above" : "below",
  };
}

export function fallbackUnpackPlacements(
  folder: Pick<AtlasFolder, "anchorSlot" | "offset" | "items">,
): Array<{ conversationId: string; anchorSlot: number; offset: AtlasOffset }> {
  return folder.items.map((conversationId, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    return {
      conversationId,
      anchorSlot: folder.anchorSlot,
      offset: {
        x: folder.offset.x + (col === 0 ? -5 : 9),
        y: folder.offset.y + row * 72 + (index === 0 ? 0 : 12),
      },
    };
  });
}

function detachMembers(
  folders: AtlasFolder[],
  placements: Map<string, AtlasPlacement>,
  removing: Set<string>,
  updatedAt: number,
  skipFolderId?: string,
): AtlasFolder[] {
  const next: AtlasFolder[] = [];
  for (const folder of folders) {
    if (folder.id === skipFolderId) {
      next.push(folder);
      continue;
    }
    const items = folder.items.filter((id) => !removing.has(id));
    if (items.length >= 2) {
      next.push(items.length === folder.items.length ? folder : { ...folder, items });
    } else if (items.length === 1) {
      const remaining = items[0];
      placements.set(remaining, {
        conversationId: remaining,
        anchorSlot: folder.anchorSlot,
        offset: folder.offset,
        updatedAt,
      });
    }
  }
  return next;
}

/** 将一条离线或乐观地图布局操作应用到当前快照上，保证本地预览与云端语义一致。 */
export function applyAtlasChange(snapshot: AtlasSnapshot, change: AtlasChange): AtlasSnapshot {
  const placements = new Map(snapshot.placements.map((item) => [item.conversationId, item]));
  let folders = snapshot.folders.map((folder) => ({ ...folder, items: [...folder.items] }));

  if (change.action === "movePlace") {
    if (folders.some((folder) => folder.items.includes(change.conversationId))) return snapshot;
    const current = placements.get(change.conversationId);
    if (current && change.updatedAt < current.updatedAt) return snapshot;
    placements.set(change.conversationId, {
      conversationId: change.conversationId,
      anchorSlot: change.anchorSlot,
      offset: { ...change.offset },
      updatedAt: change.updatedAt,
    });
  } else if (change.action === "moveFolder") {
    const target = folders.find(({ id }) => id === change.folderId);
    if (!target || change.updatedAt < target.updatedAt) return snapshot;
    folders = folders.map((folder) => folder.id === change.folderId
      ? { ...folder, anchorSlot: change.anchorSlot, offset: { ...change.offset }, updatedAt: change.updatedAt }
      : folder);
  } else if (change.action === "createFolder") {
    if (folders.some(({ id }) => id === change.folder.id)) return snapshot;
    const uniqueItems = [...new Set(change.folder.items)];
    if (uniqueItems.length < 2) return snapshot;
    const removing = new Set(uniqueItems);
    folders = detachMembers(folders, placements, removing, change.folder.updatedAt);
    for (const id of uniqueItems) placements.delete(id);
    folders.push({
      ...change.folder,
      offset: { ...change.folder.offset },
      items: uniqueItems,
    });
  } else if (change.action === "renameFolder") {
    const target = folders.find(({ id }) => id === change.folderId);
    if (!target || change.updatedAt < target.updatedAt) return snapshot;
    folders = folders.map((folder) => folder.id === change.folderId
      ? { ...folder, title: change.title, updatedAt: change.updatedAt }
      : folder);
  } else if (change.action === "addToFolder") {
    const target = folders.find(({ id }) => id === change.folderId);
    if (!target || target.items.includes(change.conversationId)) return snapshot;
    folders = detachMembers(folders, placements, new Set([change.conversationId]), change.updatedAt, change.folderId);
    placements.delete(change.conversationId);
    folders = folders.map((folder) => folder.id === change.folderId
      ? { ...folder, items: [...folder.items, change.conversationId], updatedAt: Math.max(folder.updatedAt, change.updatedAt) }
      : folder);
  } else if (change.action === "removeFromFolder") {
    const target = folders.find(({ id }) => id === change.folderId);
    if (!target || !target.items.includes(change.conversationId)) return snapshot;
    folders = detachMembers(folders, placements, new Set([change.conversationId]), change.updatedAt);
    placements.set(change.conversationId, {
      conversationId: change.conversationId,
      anchorSlot: change.placement.anchorSlot,
      offset: { ...change.placement.offset },
      updatedAt: change.updatedAt,
    });
  } else if (change.action === "dissolveFolder") {
    const target = folders.find(({ id }) => id === change.folderId);
    if (!target) return snapshot;
    const explicit = new Map(change.placements.map((item) => [item.conversationId, item]));
    const fallbacks = new Map(fallbackUnpackPlacements(target).map((item) => [item.conversationId, item]));
    for (const conversationId of target.items) {
      const point = explicit.get(conversationId) ?? fallbacks.get(conversationId)!;
      placements.set(conversationId, {
        conversationId,
        anchorSlot: point.anchorSlot,
        offset: { ...point.offset },
        updatedAt: change.updatedAt,
      });
    }
    folders = folders.filter(({ id }) => id !== change.folderId);
  }

  return { version: snapshot.version, folders, placements: [...placements.values()] };
}

export function applyAtlasChanges(snapshot: AtlasSnapshot, pending: readonly AtlasChange[]) {
  return pending.reduce(applyAtlasChange, snapshot);
}

export type ResolvedAtlasFolder<T> = { folder: AtlasFolder; items: T[] };
export type ResolvedAtlasPlace<T> = { item: T; anchorSlot: number; offset: AtlasOffset };

function atlasSlotCapacity(count: number) {
  return Math.ceil(count / atlasPositions.length) * atlasPositions.length;
}

/** 结合已加载的探索记录整理出地图上最终可见的文件夹与独立便签。 */
export function resolveAtlasLayout<T extends { id: string; atlas: { slot: number } }>(
  snapshot: AtlasSnapshot,
  pending: readonly AtlasChange[],
  places: readonly T[],
) {
  const effective = applyAtlasChanges(snapshot, pending);
  const byId = new Map(places.map((place) => [place.id, place]));
  const placements = new Map(effective.placements.map((item) => [item.conversationId, item]));
  const folders: ResolvedAtlasFolder<T>[] = [];
  const inFolder = new Map<string, AtlasFolder>();

  for (const folder of effective.folders) {
    const items = folder.items.map((id) => byId.get(id)).filter((item): item is T => item !== undefined);
    if (items.length >= 2) {
      const normalized: AtlasFolder = { ...folder, items: items.map(({ id }) => id) };
      folders.push({ folder: normalized, items });
      for (const item of items) inFolder.set(item.id, normalized);
    } else if (items.length === 1) {
      // 如果同行成员刚被离线删除，仅剩的这张卡原位退回成独立便签。
      const [only] = items;
      if (!placements.has(only.id)) {
        placements.set(only.id, {
          conversationId: only.id,
          anchorSlot: folder.anchorSlot,
          offset: folder.offset,
          updatedAt: folder.updatedAt,
        });
      }
    }
  }

  const visible = places.filter(({ id }) => !inFolder.has(id));
  const count = visible.length + folders.length;
  const occupied = new Set(folders.map(({ folder }) => folder.anchorSlot));
  const anchors = new Map<string, number>();
  for (const { id } of visible) {
    const saved = placements.get(id);
    if (!saved) continue;
    anchors.set(id, saved.anchorSlot);
    occupied.add(saved.anchorSlot);
  }
  // 优先保留前几段地图内的原始位置，再用空位收纳因编号断档而落得太远的便签。
  const capacity = atlasSlotCapacity(count);
  for (const { id, atlas: { slot } } of visible) {
    if (anchors.has(id) || slot >= capacity || occupied.has(slot)) continue;
    anchors.set(id, slot);
    occupied.add(slot);
  }
  let firstFree = 0;
  function freeSlot() {
    while (occupied.has(firstFree)) firstFree++;
    return firstFree;
  }
  const standalone: ResolvedAtlasPlace<T>[] = visible.map((item) => {
    const anchorSlot = anchors.get(item.id) ?? freeSlot();
    occupied.add(anchorSlot);
    return { item, anchorSlot, offset: placements.get(item.id)?.offset ?? { x: 0, y: 0 } };
  });

  return {
    folders, standalone, inFolder, placements,
    previewSlot(preferred: number) {
      return preferred < atlasSlotCapacity(count + 1) && !occupied.has(preferred) ? preferred : freeSlot();
    },
  };
}
