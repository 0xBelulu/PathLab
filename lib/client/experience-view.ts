import { experiencePersonKey, type Experience, type ExperienceCollection, type ExperienceGroup } from "@/lib/experiences";

import type { ConversationDetail } from "@/lib/probe-events";

export type RevisitTarget = { branchId: string; cardId: string };
export type RevisitLanding = { view: ExperienceView; notice?: string };

export function revisitLanding(
  target: RevisitTarget,
  branchId: string | undefined,
  experiences: Pick<ExperienceCollection, "items" | "groups"> | undefined,
  branchNotice = "原分支已不可用，已打开探索总览。",
): RevisitLanding {
  if ((branchId ?? "original") !== target.branchId) return { view: {}, notice: branchNotice };
  const item = experiences?.items.find(({ id }) => id === target.cardId);
  if (!item || !experiences?.groups.some(({ id }) => id === item.groupId)) {
    return { view: {}, notice: "原卡片已不在这张画布上，已打开探索总览。" };
  }
  return { view: { groupId: item.groupId, personId: item.id } };
}

export async function resolveRevisit(
  detail: ConversationDetail,
  target: RevisitTarget,
  branchNotice: string | undefined,
  switchBranch: (branchId: string, revision: number) => Promise<ConversationDetail>,
): Promise<{ detail: ConversationDetail; landing: RevisitLanding }> {
  if ((detail.branchId ?? "original") !== target.branchId && !branchNotice) {
    if (detail.status === "running") {
      branchNotice = "这条探索正在运行，暂时无法切回原分支，已打开探索总览。";
    } else if (detail.otherBranches?.some(({ id }) => id === target.branchId)) {
      try {
        detail = await switchBranch(target.branchId, detail.revision);
      } catch {
        branchNotice = "暂时无法切回原分支，已打开探索总览。";
      }
    }
  }
  return { detail, landing: revisitLanding(target, detail.branchId, detail.experiences, branchNotice) };
}

export type ExperienceView = { groupId?: string; personId?: string };
export type ExperiencePage = "overview" | `path:${string}` | `person:${string}`;

export function experiencePage({ groupId, personId }: ExperienceView): ExperiencePage {
  return personId ? `person:${personId}` : groupId ? `path:${groupId}` : "overview";
}

export function experiencePairs(groups: ExperienceGroup[], items: Experience[]) {
  const roles = new Map(groups.map(({ id, role }) => [id, role]));
  const people = { mirror: new Map<string, Experience>(), solution: new Map<string, Experience>() };
  const pairs = new Map<string, Experience>();
  for (const item of items) {
    const role = roles.get(item.groupId);
    if (role !== "mirror" && role !== "solution") continue;
    const key = experiencePersonKey(item.source.ref, item.personRef);
    const other = people[role === "mirror" ? "solution" : "mirror"].get(key);
    if (other) {
      pairs.set(item.id, other);
      pairs.set(other.id, item);
    }
    people[role].set(key, item);
  }
  return pairs;
}
