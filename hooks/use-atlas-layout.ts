"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  applyAtlasChange, applyAtlasChanges, atlasFolderTitleLimit, defaultAtlasFolderTitle, fallbackUnpackPlacements,
  resolveAtlasLayout, type AtlasChange, type AtlasFolder, type AtlasMergeTarget, type AtlasOffset, type AtlasSnapshot,
} from "@/lib/atlas";
import { api } from "@/lib/client/client-api";
import { changeLocalAtlasLayout, emptyAtlasLayout, type LocalAtlasLayout } from "@/lib/client/local-history";
import { flushAtlasPending, reconcileAtlasLayout } from "./atlas-layout-sync";
import { useDelayedSyncFailure } from "./use-delayed-sync-failure";

type AtlasPlaceSeed = { id: string; atlas: { slot: number }; temporaryAtlasSlot?: true };

function atlasId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // 普通 HTTP 页面仍可用 getRandomValues 生成符合地图接口格式的 UUID。
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function readLegacyOffsets(storageKey: string): Map<string, AtlasOffset> {
  try {
    const saved: Record<string, AtlasOffset | undefined> = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    return new Map(Object.entries(saved).filter((entry): entry is [string, AtlasOffset] =>
      entry[0].startsWith("place:") && Number.isFinite(entry[1]?.x) && Number.isFinite(entry[1]?.y)));
  } catch {
    return new Map();
  }
}

function isLegacyMigrated(key: string) {
  try { return localStorage.getItem(key) === "1"; } catch { return false; }
}

function markLegacyMigrated(key: string) {
  try { localStorage.setItem(key, "1"); } catch { /* 忽略浏览器存储禁用。 */ }
}

function legacyPlacementChanges(offsets: ReadonlyMap<string, AtlasOffset>, places: readonly AtlasPlaceSeed[], updatedAt: number) {
  const confirmed = new Map(places.filter(({ temporaryAtlasSlot }) => !temporaryAtlasSlot).map(({ id, atlas }) => [id, atlas.slot]));
  const changes: AtlasChange[] = [];
  for (const [key, offset] of offsets) {
    const conversationId = key.slice(6);
    const anchorSlot = confirmed.get(conversationId);
    if (anchorSlot !== undefined) changes.push({ id: atlasId(), action: "movePlace", conversationId, anchorSlot, offset, updatedAt });
  }
  return changes;
}

function compactPending(pending: readonly AtlasChange[], next: AtlasChange): AtlasChange[] {
  if (next.action === "movePlace") {
    return [...pending.filter((item) => !(item.action === "movePlace" && item.conversationId === next.conversationId)), next];
  }
  if (next.action === "moveFolder") {
    return [...pending.filter((item) => !(item.action === "moveFolder" && item.folderId === next.folderId)), next];
  }
  if (next.action === "renameFolder") {
    return [...pending.filter((item) => !(item.action === "renameFolder" && item.folderId === next.folderId)), next];
  }
  return [...pending, next];
}

function latestTimestamp(layout: LocalAtlasLayout) {
  let max = 0;
  for (const folder of layout.folders) if (folder.updatedAt > max) max = folder.updatedAt;
  for (const placement of layout.placements) if (placement.updatedAt > max) max = placement.updatedAt;
  for (const change of layout.pending) {
    const at = change.action === "createFolder" ? change.folder.updatedAt : change.updatedAt;
    if (at > max) max = at;
  }
  return Math.max(Date.now(), max + 1);
}

function queueChange(layout: LocalAtlasLayout, change: AtlasChange): LocalAtlasLayout {
  const updatedAt = latestTimestamp(layout);
  const timed = change.action === "createFolder"
    ? { ...change, folder: { ...change.folder, updatedAt } }
    : { ...change, updatedAt };
  return { ...layout, pending: compactPending(layout.pending, timed) };
}

export function useAtlasLayout<T extends AtlasPlaceSeed>(accountId: string, connected: boolean, places: readonly T[], {
  memory, suspended, allowMemoryChange, historyReady,
}: { memory?: RefObject<LocalAtlasLayout>; suspended?: RefObject<boolean>; allowMemoryChange?: (change: AtlasChange) => boolean;
  historyReady?: boolean } = {}) {
  const legacyKey = `pathlab:atlas-positions:${accountId}`;
  const migratedKey = `pathlab:atlas-positions-migrated:${accountId}`;
  const [state, setState] = useState(() => memory?.current ?? emptyAtlasLayout);
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const [syncFailed, setSyncFailed] = useState(false);
  const current = useRef(state);
  const localLayout = useRef(state);
  const localEdits = useRef<AtlasChange[]>([]);
  const localWrites = useRef(Promise.resolve());
  const inFlight = useRef<Promise<void> | undefined>(undefined);
  const retry = useRef(false);
  const memoryOnly = useRef(false);
  const placesRef = useRef(places);
  placesRef.current = places;

  const resolved = useMemo(() => resolveAtlasLayout(state, state.pending, places), [state, places]);
  const resolvedRef = useRef(resolved);
  resolvedRef.current = resolved;

  const publish = useCallback(() => {
    const next = localEdits.current.reduce(queueChange, localLayout.current);
    current.current = next;
    setState(next);
  }, []);

  const persist = useCallback((change: (cached: LocalAtlasLayout) => LocalAtlasLayout, optimistic?: AtlasChange) => {
    if (optimistic) {
      localEdits.current.push(optimistic);
      publish();
    }
    const task = localWrites.current.then(async () => {
      let next: LocalAtlasLayout;
      try {
        next = await changeLocalAtlasLayout(accountId, (cached) => {
          if (!memoryOnly.current) return change(cached);
          const pending = new Map(cached.pending.map((item) => [item.id, item]));
          for (const item of localLayout.current.pending) pending.set(item.id, item);
          const newest = cached.version >= localLayout.current.version ? cached : localLayout.current;
          return change({ ...newest, pending: [...pending.values()] });
        });
        memoryOnly.current = false;
      } catch {
        next = change(localLayout.current);
        memoryOnly.current = true;
      }
      localLayout.current = next;
      // 正在等待落盘的新操作继续叠在本机快照上。
      if (optimistic) localEdits.current.shift();
      publish();
      setStorageUnavailable(memoryOnly.current);
      return next;
    });
    localWrites.current = task.then(() => {}, () => {});
    return task;
  }, [accountId, publish]);

  const refresh = useCallback(async () => {
    if (memory || suspended?.current) return;
    if (inFlight.current) {
      retry.current = true;
      return inFlight.current;
    }
    const run = async () => {
      do {
        retry.current = false;
        try {
          const local = await persist((cached) => {
            if (suspended?.current) return cached;
            if (connected || cached.version >= 0 || cached.pending.length || isLegacyMigrated(migratedKey)) return cached;
            const legacy = readLegacyOffsets(legacyKey);
            if (!legacy.size) return cached;
            const pending = legacyPlacementChanges(legacy, placesRef.current, latestTimestamp(cached));
            return pending.length === legacy.size ? { ...cached, pending } : cached;
          });
          if (suspended?.current) return;
          if (!connected) {
            setSyncFailed(false);
            return;
          }

          const receipt = await flushAtlasPending(local.pending,
            (change) => api("/api/atlas", change, "POST", accountId), () => Boolean(suspended?.current));

          if (suspended?.current) return;
          let snapshot = await api<AtlasSnapshot>("/api/atlas", undefined, "GET", accountId);
          if (suspended?.current) return;
          if (historyReady && snapshot.version === 0 && !snapshot.folders.length && !snapshot.placements.length && !isLegacyMigrated(migratedKey)) {
            const changes = legacyPlacementChanges(readLegacyOffsets(legacyKey), placesRef.current, Date.now());
            let seeded = false;
            for (const change of changes) {
              if (suspended?.current) return;
              try {
                await api("/api/atlas", change, "POST", accountId);
                seeded = true;
              } catch { /* 单条缺失不影响其余迁移。 */ }
            }
            if (suspended?.current) return;
            markLegacyMigrated(migratedKey);
            if (seeded) snapshot = await api<AtlasSnapshot>("/api/atlas", undefined, "GET", accountId);
          } else if (snapshot.version > 0 || snapshot.folders.length || snapshot.placements.length) {
            markLegacyMigrated(migratedKey);
          }

          await persist((cached) => suspended?.current ? cached : reconcileAtlasLayout(cached, snapshot, receipt));
          if (!suspended?.current) setSyncFailed(false);
        } catch {
          if (!suspended?.current) setSyncFailed(current.current.pending.length > 0);
        }
      } while (retry.current && !suspended?.current);
    };
    const task = run().finally(() => { inFlight.current = undefined; });
    inFlight.current = task;
    await task;
  }, [accountId, connected, historyReady, legacyKey, memory, migratedKey, persist, suspended]);

  const pending = !memory && state.pending.length > 0;
  const notice = useDelayedSyncFailure(!pending ? "" : storageUnavailable && (!connected || syncFailed)
    ? "这次地图摆放暂留在当前页面。你可以继续整理。"
    : connected && syncFailed ? "地图已保存在这台设备上，稍后会再同步。" : "");

  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;

  useEffect(() => {
    if (memory) return;
    let active = true;
    function sync() {
      if (document.visibilityState === "hidden") return;
      const previous = inFlight.current;
      if (previous) void previous.then(() => { if (active) void latestRefresh.current(); });
      else void latestRefresh.current();
    }
    sync();
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    const timer = setInterval(() => {
      if (!inFlight.current && current.current.pending.length && (connected || memoryOnly.current)) sync();
    }, 10_000);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [connected, memory, refresh]);

  const enqueue = useCallback((build: (snapshot: AtlasSnapshot, timestamp: number) => AtlasChange | undefined) => {
    if (memory) {
      const change = build(current.current, latestTimestamp(current.current));
      if (!change) return false;
      const snapshot = applyAtlasChange(current.current, change);
      if (snapshot === current.current || allowMemoryChange?.(change) === false) return false;
      const next = { ...snapshot, pending: [] };
      memory.current = next;
      current.current = next;
      setState(next);
      return true;
    }
    const cached = current.current;
    const change = build(applyAtlasChanges(cached, cached.pending), latestTimestamp(cached));
    if (!change) return false;
    void persist((local) => queueChange(local, change), change);
    if (connected) void latestRefresh.current();
    return true;
  }, [allowMemoryChange, connected, memory, persist]);

  function movePlace(conversationId: string, anchorSlot: number, offset: AtlasOffset) {
    enqueue((_snapshot, updatedAt) => ({
      id: atlasId(), action: "movePlace", conversationId, anchorSlot, offset, updatedAt,
    }));
  }

  function moveFolder(folderId: string, anchorSlot: number, offset: AtlasOffset) {
    enqueue((_snapshot, updatedAt) => ({
      id: atlasId(), action: "moveFolder", folderId, anchorSlot, offset, updatedAt,
    }));
  }

  function renameFolder(folderId: string, name: string) {
    const title = name.trim().slice(0, atlasFolderTitleLimit);
    if (!title) return false;
    return enqueue((_snapshot, updatedAt) => ({
      id: atlasId(), action: "renameFolder", folderId, title, updatedAt,
    }));
  }

  function mergeIntoTarget(draggedConversationId: string, target: AtlasMergeTarget): string | undefined {
    const effective = applyAtlasChanges(current.current, current.current.pending);
    if (target.kind === "folder") {
      if (target.id === effective.folders.find((f) => f.items.includes(draggedConversationId))?.id) return;
      const accepted = enqueue((_snapshot, updatedAt) => ({
        id: atlasId(), action: "addToFolder", folderId: target.id, conversationId: draggedConversationId, updatedAt,
      }));
      return accepted ? target.id : undefined;
    }
    if (target.id === draggedConversationId) return;
    const folderId = atlasId();
    const targetStandalone = resolvedRef.current.standalone.find(({ item }) => item.id === target.id);
    const fallbackPlace = placesRef.current.find(({ id }) => id === target.id);
    const anchorSlot = targetStandalone?.anchorSlot ?? fallbackPlace?.atlas.slot ?? 0;
    const offset = targetStandalone?.offset ?? { x: 0, y: 0 };
    const accepted = enqueue((_snapshot, updatedAt) => ({
      id: atlasId(),
      action: "createFolder",
      folder: {
        id: folderId,
        title: defaultAtlasFolderTitle,
        anchorSlot,
        offset,
        items: [target.id, draggedConversationId],
        updatedAt,
      },
    }));
    return accepted ? folderId : undefined;
  }

  function extractToMap(folderId: string, conversationId: string, placement: { anchorSlot: number; offset: AtlasOffset }) {
    return enqueue((_snapshot, updatedAt) => ({
      id: atlasId(), action: "removeFromFolder", folderId, conversationId, placement, updatedAt,
    }));
  }

  function dissolveFolder(folderId: string) {
    enqueue((snapshot, updatedAt) => {
      const folder = snapshot.folders.find(({ id }) => id === folderId);
      if (!folder) return;
      return {
        id: atlasId(),
        action: "dissolveFolder",
        folderId,
        placements: fallbackUnpackPlacements(folder),
        updatedAt,
      };
    });
  }

  return {
    folders: resolved.folders,
    standalone: resolved.standalone,
    inFolder: resolved.inFolder,
    previewSlot: resolved.previewSlot,
    notice,
    refresh,
    movePlace,
    moveFolder,
    renameFolder,
    mergeIntoTarget,
    extractToMap,
    dissolveFolder,
    applySnapshotUpdate(snapshot: AtlasSnapshot) {
      return applyAtlasChange(snapshot, { id: "noop", action: "dissolveFolder", folderId: "", placements: [], updatedAt: 0 });
    },
  };
}
