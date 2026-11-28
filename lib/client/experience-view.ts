export type ExperienceView = { groupId?: string; personId?: string };
export type ExperiencePage = "overview" | `path:${string}` | `person:${string}`;

export function experiencePage({ groupId, personId }: ExperienceView): ExperiencePage {
  return personId ? `person:${personId}` : groupId ? `path:${groupId}` : "overview";
}
