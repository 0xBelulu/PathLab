"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  applyAtlasChange, applyAtlasChanges, atlasFolderTitleLimit, defaultAtlasFolderTitle, fallbackUnpackPlacements,
  resolveAtlasLayout, type AtlasChange, type AtlasFolder, type AtlasOffset, type AtlasSnapshot,
} from "@/lib/atlas";
import { api, ApiRequestError } from "@/lib/client/client-api";
import { changeLocalAtlasLayout, emptyAtlasLayout, type LocalAtlasLayout } from "@/lib/client/local-history";

type AtlasPlaceSeed = { id: string; atlas: { slot: number } };
type MergeTarget = { kind: "place" | "folder"; id: string };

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

export function useAtlasLayout<T extends AtlasPlaceSeed>(accountId: string, connected: boolean, places: readonly T[], {
  memory, suspended,
}: { memory?: RefObject<LocalAtlasLayout>; suspended?: RefObject<boolean> } = {}) {
  const legacyKey = `pathlab:atlas-positions:${accountId}`;
  const migratedKey = `pathlab:atlas-positions-migrated:${accountId}`;
  const [state, setState] = useState(() => memory?.current ?? emptyAtlasLayout);
  const current = useRef(state);
  const localWrites = useRef(Promise.resolve());
  const inFlight = useRef<Promise<void> | undefined>(undefined);
  const retry = useRef(false);
  const memoryOnly = useRef(false);
  const placesRef = useRef(places);
  placesRef.current = places;

  const resolved = useMemo(() => resolveAtlasLayout(state, state.pending, places), [state, places]);
  const resolvedRef = useRef(resolved);
  resolvedRef.current = resolved;

  const persist = useCallback((change: (cached: LocalAtlasLayout) => LocalAtlasLayout, syncOptimistic = true) => {
    if (syncOptimistic) {
      const optimistic = change(current.current);
      current.current = optimistic;
      setState(optimistic);
    }
    const task = localWrites.current.then(async () => {
      let next: LocalAtlasLayout;
      try {
        next = await changeLocalAtlasLayout(accountId, (cached) => {
          if (!memoryOnly.current) return change(cached);
          const pending = new Map(cached.pending.map((item) => [item.id, item]));
          for (const item of current.current.pending) pending.set(item.id, item);
          const newest = cached.version >= current.current.version ? cached : current.current;
          return change({ ...newest, pending: [...pending.values()] });
        });
        memoryOnly.current = false;
      } catch {
        next = change(current.current);
        memoryOnly.current = true;
      }
      current.current = next;
      setState(next);
      return next;
    });
    localWrites.current = task.then(() => {}, () => {});
    return task;
  }, [accountId]);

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
            if (cached.version >= 0 || cached.pending.length || isLegacyMigrated(migratedKey)) return cached;
            const legacy = readLegacyOffsets(legacyKey);
            if (!legacy.size) return cached;
            const byId = new Map(placesRef.current.map((place) => [place.id, place]));
            const now = latestTimestamp(cached);
            const pending: AtlasChange[] = [];
            for (const [key, offset] of legacy) {
              const conversationId = key.slice(6);
              const place = byId.get(conversationId);
              if (place) pending.push({ id: crypto.randomUUID(), action: "movePlace", conversationId, anchorSlot: place.atlas.slot, offset, updatedAt: now });
            }
            return pending.length ? { ...cached, pending } : cached;
          }, false);
          if (!connected || suspended?.current) return;

          const acknowledged = new Set<string>();
          for (const change of local.pending) {
            if (suspended?.current) return;
            try {
              await api("/api/atlas", change, "POST", accountId);
            } catch (problem) {
              if (!(problem instanceof ApiRequestError) || ![400, 404, 413].includes(problem.status)) throw problem;
            }
            acknowledged.add(change.id);
          }

          if (suspended?.current) return;
          let snapshot = await api<AtlasSnapshot>("/api/atlas", undefined, "GET", accountId);
          if (suspended?.current) return;
          if (snapshot.version === 0 && !snapshot.folders.length && !snapshot.placements.length && !isLegacyMigrated(migratedKey)) {
            const legacy = readLegacyOffsets(legacyKey);
            const byId = new Map(placesRef.current.map((place) => [place.id, place]));
            const now = Date.now();
            let seeded = false;
            for (const [key, offset] of legacy) {
              if (suspended?.current) return;
              const conversationId = key.slice(6);
              const place = byId.get(conversationId);
              if (!place) continue;
              const migration: AtlasChange = {
                id: crypto.randomUUID(), action: "movePlace", conversationId, anchorSlot: place.atlas.slot, offset, updatedAt: now,
              };
              try {
                await api("/api/atlas", migration, "POST", accountId);
                seeded = true;
              } catch { /* 单条缺失不影响其余迁移。 */ }
            }
            if (suspended?.current) return;
            markLegacyMigrated(migratedKey);
            if (seeded) snapshot = await api<AtlasSnapshot>("/api/atlas", undefined, "GET", accountId);
          } else if (snapshot.version > 0 || snapshot.folders.length || snapshot.placements.length) {
            markLegacyMigrated(migratedKey);
          }

          await persist((cached) => ({
            ...(snapshot.version >= cached.version ? snapshot : { version: cached.version, folders: cached.folders, placements: cached.placements }),
            pending: cached.pending.filter((change) => !acknowledged.has(change.id)),
          }), false);
        } catch {
          // 离线或临时错误时继续展示本机布局，等待下次触发再同步。
        }
      } while (retry.current && !suspended?.current);
    };
    const task = run().finally(() => { inFlight.current = undefined; });
    inFlight.current = task;
    await task;
  }, [accountId, connected, legacyKey, memory, migratedKey, persist, suspended]);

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
    return () => {
      active = false;
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [memory, refresh]);

  const enqueue = useCallback((build: (snapshot: AtlasSnapshot, timestamp: number) => AtlasChange | undefined) => {
    if (memory) {
      const change = build(current.current, latestTimestamp(current.current));
      if (!change) return;
      const next = { ...applyAtlasChange(current.current, change), pending: [] };
      memory.current = next;
      current.current = next;
      setState(next);
      return;
    }
    void persist((cached) => {
      const effective = applyAtlasChanges(cached, cached.pending);
      const change = build(effective, latestTimestamp(cached));
      if (!change) return cached;
      return { ...cached, pending: compactPending(cached.pending, change) };
    });
    if (connected) void latestRefresh.current();
  }, [connected, memory, persist]);

  function movePlace(conversationId: string, anchorSlot: number, offset: AtlasOffset) {
    enqueue((_snapshot, updatedAt) => ({
      id: crypto.randomUUID(), action: "movePlace", conversationId, anchorSlot, offset, updatedAt,
    }));
  }

  function moveFolder(folderId: string, anchorSlot: number, offset: AtlasOffset) {
    enqueue((_snapshot, updatedAt) => ({
      id: crypto.randomUUID(), action: "moveFolder", folderId, anchorSlot, offset, updatedAt,
    }));
  }

  function renameFolder(folderId: string, name: string) {
    const title = name.trim().slice(0, atlasFolderTitleLimit);
    if (!title) return;
    enqueue((_snapshot, updatedAt) => ({
      id: crypto.randomUUID(), action: "renameFolder", folderId, title, updatedAt,
    }));
  }

  function mergeIntoTarget(draggedConversationId: string, target: MergeTarget): string | undefined {
    const effective = applyAtlasChanges(current.current, current.current.pending);
    if (target.kind === "folder") {
      if (target.id === effective.folders.find((f) => f.items.includes(draggedConversationId))?.id) return;
      enqueue((_snapshot, updatedAt) => ({
        id: crypto.randomUUID(), action: "addToFolder", folderId: target.id, conversationId: draggedConversationId, updatedAt,
      }));
      return target.id;
    }
    if (target.id === draggedConversationId) return;
    const folderId = crypto.randomUUID();
    const targetStandalone = resolvedRef.current.standalone.find(({ item }) => item.id === target.id);
    const fallbackPlace = placesRef.current.find(({ id }) => id === target.id);
    const anchorSlot = targetStandalone?.anchorSlot ?? fallbackPlace?.atlas.slot ?? 0;
    const offset = targetStandalone?.offset ?? { x: 0, y: 0 };
    enqueue((_snapshot, updatedAt) => ({
      id: crypto.randomUUID(),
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
    return folderId;
  }

  function extractToMap(folderId: string, conversationId: string, placement: { anchorSlot: number; offset: AtlasOffset }) {
    enqueue((_snapshot, updatedAt) => ({
      id: crypto.randomUUID(), action: "removeFromFolder", folderId, conversationId, placement, updatedAt,
    }));
  }

  function dissolveFolder(folderId: string) {
    enqueue((snapshot, updatedAt) => {
      const folder = snapshot.folders.find(({ id }) => id === folderId);
      if (!folder) return;
      return {
        id: crypto.randomUUID(),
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
