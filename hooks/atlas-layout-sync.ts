import type { AtlasChange, AtlasSnapshot } from "@/lib/atlas";
import { ApiRequestError } from "@/lib/client/client-api";
import type { LocalAtlasLayout } from "@/lib/client/local-history";

export async function flushAtlasPending(
  changes: readonly AtlasChange[],
  post: (change: AtlasChange) => Promise<unknown>,
  suspended: () => boolean,
) {
  const settled = new Set<string>();
  for (const change of changes) {
    if (suspended()) break;
    try {
      await post(change);
    } catch (problem) {
      if (!(problem instanceof ApiRequestError) || ![400, 404, 413].includes(problem.status)) throw problem;
    }
    settled.add(change.id);
  }
  return settled;
}

export function reconcileAtlasLayout(cached: LocalAtlasLayout, snapshot: AtlasSnapshot, settled: ReadonlySet<string>) {
  return {
    ...(snapshot.version >= cached.version ? snapshot : cached),
    pending: cached.pending.filter((change) => !settled.has(change.id)),
  };
}
