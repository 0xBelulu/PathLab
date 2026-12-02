import type { TurnVersions } from "./probe-events";

export type TurnBranch = { id: string; title: string };
export type ArchivedTurnBranch = TurnBranch & { keys: string[] };
export type TurnBranchNavigation = {
  branchId: string;
  turnVersions?: Record<number, TurnVersions>;
  otherBranches?: TurnBranch[];
};

export function turnBranchNavigation(branchId: string, current: string[], branches: readonly ArchivedTurnBranch[]): TurnBranchNavigation {
  const groups = new Map<number, Map<string, string>>();
  const otherBranches: TurnBranch[] = [];
  // 相同消息版本带回最近访问的后续路径。
  for (const { id, title, keys } of branches) {
    const index = current.findIndex((key, i) => keys[i] !== key);
    if (index < 0 || index >= keys.length) {
      otherBranches.push({ id, title });
      continue;
    }
    const versions = groups.get(index) ?? new Map([[current[index], branchId]]);
    if (!versions.has(keys[index])) versions.set(keys[index], id);
    groups.set(index, versions);
  }
  const turnVersions: Record<number, TurnVersions> = {};
  for (const [turn, versions] of groups) {
    const ids = [...versions].sort(([a], [b]) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b)).map(([, id]) => id);
    turnVersions[turn] = { index: ids.indexOf(branchId), ids };
  }
  return { branchId, ...(groups.size && { turnVersions }), ...(otherBranches.length && { otherBranches }) };
}
