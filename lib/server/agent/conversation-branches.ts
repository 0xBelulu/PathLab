import { newExplorationTitle } from "@/lib/experiences";
import type { ConversationDetail, TurnVersions } from "@/lib/probe-events";
import type { Conversation } from "./conversations";

export type BranchRow = {
  id: string; title: string; atlas_turn: number; active_run: string | null; lease_until: number | null;
  viewed_at: number; turn_keys: string;
};

export function turnKeys(history: Conversation["history"]) {
  return history.map(({ events }, index) => {
    const start = events.find((event) => event.type === "run.start");
    return `${start?.turnRevision ?? 0}:${start?.runId ?? start?.operationId ?? index}`;
  });
}

export function branchNavigation(conversation: Conversation, branches: BranchRow[]): Pick<ConversationDetail, "branchId" | "turnVersions" | "otherBranches"> {
  const branchId = conversation.branchId ?? "original";
  const current = turnKeys(conversation.history);
  const groups = new Map<number, Map<string, string>>();
  const otherBranches: NonNullable<ConversationDetail["otherBranches"]> = [];
  // 已归档分支按最近访问排序。相同消息版本带回上次走过的后续路径。
  for (const branch of branches) {
    const keys = JSON.parse(branch.turn_keys) as string[];
    const index = current.findIndex((key, i) => keys[i] !== key);
    if (index < 0 || index >= keys.length) {
      otherBranches.push({ id: branch.id, title: branch.title || newExplorationTitle });
      continue;
    }
    const versions = groups.get(index) ?? new Map([[current[index], branchId]]);
    if (!versions.has(keys[index])) versions.set(keys[index], branch.id);
    groups.set(index, versions);
  }
  const turnVersions: Record<number, TurnVersions> = {};
  for (const [turn, versions] of groups) {
    const ids = [...versions].sort(([a], [b]) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b)).map(([, id]) => id);
    turnVersions[turn] = { index: ids.indexOf(branchId), ids };
  }
  return { branchId, ...(groups.size && { turnVersions }), ...(otherBranches.length && { otherBranches }) };
}
