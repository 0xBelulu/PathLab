import { newExplorationTitle } from "@/lib/experiences";
import { turnBranchNavigation } from "@/lib/turn-branches";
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

export function branchNavigation(conversation: Conversation, branches: BranchRow[]) {
  return turnBranchNavigation(conversation.branchId ?? "original", turnKeys(conversation.history), branches.map((branch) => ({
    id: branch.id, title: branch.title || newExplorationTitle, keys: JSON.parse(branch.turn_keys) as string[],
  })));
}
