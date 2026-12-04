import type { AtlasChange, AtlasSnapshot } from "@/lib/atlas";
import { ApiRequestError } from "@/lib/client/client-api";
import type { LocalAtlasLayout } from "@/lib/client/local-history";

export async function flushAtlasPending(
  changes: readonly AtlasChange[],
  post: (change: AtlasChange) => Promise<unknown>,
  suspended: () => boolean,
) {
  const settled = new Set<string>();
  const rejected = new Set<string>();
  for (const change of changes) {
    if (suspended()) break;
    try {
      await post(change);
    } catch (problem) {
      if (!(problem instanceof ApiRequestError) || ![400, 404, 413].includes(problem.status)) throw problem;
      rejected.add(change.id);
    }
    settled.add(change.id);
  }
  return { settled, rejected };
}

export function reconcileAtlasLayout(cached: LocalAtlasLayout, snapshot: AtlasSnapshot, { settled, rejected }: {
  settled: ReadonlySet<string>;
  rejected: ReadonlySet<string>;
}) {
  return {
    // 只报告这次确实撤销的操作；已被更新位移替代的旧操作不打扰用户。
    rolledBack: cached.pending.some((change) => rejected.has(change.id)),
    layout: {
      ...(snapshot.version >= cached.version ? snapshot : {
        version: cached.version, folders: cached.folders, placements: cached.placements,
      }),
      pending: cached.pending.filter((change) => !settled.has(change.id)),
    },
  };
}

export function atlasLayoutNotice({ pending, storageUnavailable, waiting, rejected }: {
  pending: boolean;
  storageUnavailable: boolean;
  waiting: boolean;
  rejected: boolean;
}) {
  if (rejected) return { text: "有地图改动未保存，已恢复为上次保存的布局。", rejected: true };
  if (pending && storageUnavailable) return { text: "浏览器未能保存地图改动。请保持页面打开，等待同步。", rejected: false };
  if (pending && waiting) return { text: "地图改动已存本机，待同步。", rejected: false };
}