import { experiencePersonKey, type Experience, type ExperienceGroup } from "@/lib/experiences";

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
