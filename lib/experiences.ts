import type { CanvasContinuation, CanvasExperiment, CanvasQuestion, CanvasThought } from "./canvas-interactions";

export type ExperienceSection = { heading: string; text: string };
export type ExperienceGender = "male" | "female" | "unknown";
export const experienceRoles = ["mirror", "solution", "general"] as const;
export type ExperienceRole = typeof experienceRoles[number];

export function isExperienceRole(value: unknown): value is ExperienceRole {
  return experienceRoles.some((role) => role === value);
}

export function oppositeExperienceRole(role?: ExperienceRole) {
  return role === "mirror" ? "solution" : role === "solution" ? "mirror" : undefined;
}

export function experienceAvatar(sourceRef: string, gender?: ExperienceGender) {
  if (gender === "female") return "/avatars/line-bob.png";
  if (gender !== "male") return "/avatars/line-neutral.svg";
  let hash = 2166136261;
  for (const character of sourceRef) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  return `/avatars/${["line-glasses", "line-waves"][hash % 2]}.png`;
}

export type ExperienceSource = {
  ref: string;
  title: string;
  author: string;
  url: string;
  excerpt: string;
};

export type Experience = {
  id: string;
  groupId: string;
  personRef?: string;
  title: string;
  nickname?: string;
  personLabel?: string;
  gender?: ExperienceGender;
  tags?: string[];
  identity: string;
  summary: string;
  relevance: string;
  sections: ExperienceSection[];
  source: ExperienceSource;
};

export type ExperienceGroup = { id: string; title: string; role?: ExperienceRole };
export type ExperienceDraftPerson = {
  index: number;
  sourceRef?: string;
  personRef?: string;
  nickname?: string;
  personLabel?: string;
  gender?: ExperienceGender;
  complete?: boolean;
};
export type ExperienceDraftPath = {
  index: number;
  id?: string;
  title?: string;
  role?: ExperienceRole;
  people: ExperienceDraftPerson[];
};

export function experiencePersonKey(sourceRef: string, personRef?: string) {
  return JSON.stringify([sourceRef, personRef ?? ""]);
}

export function experienceGender(value: unknown): ExperienceGender {
  const gender = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (["male", "男", "男性"].includes(gender)) return "male";
  if (["female", "女", "女性"].includes(gender)) return "female";
  return "unknown";
}

export type ExperienceNote = { id: string; version: number; title: string; content: string };
export type ExperienceBlockKind = "question" | "path" | "experiment" | "thought" | "note" | "continuation";
export type ExperienceBlockRef = `${ExperienceBlockKind}:${string}`;
export type ExperienceCanvasSection = { id: string; section: string };
export type ExperienceCanvasEntry = ExperienceBlockRef | ExperienceCanvasSection;

export type ExperienceCollection = {
  query: string;
  revision: number;
  groups: ExperienceGroup[];
  items: Experience[];
  questions?: CanvasQuestion[];
  experiments?: CanvasExperiment[];
  thoughts?: CanvasThought[];
  notes?: ExperienceNote[];
  continuations?: CanvasContinuation[];
  order: ExperienceCanvasEntry[];
};

export function hasExperienceCards(collection?: ExperienceCollection) {
  return Boolean(collection && (collection.groups.length || collection.questions?.length || collection.thoughts?.length ||
    collection.experiments?.length || collection.notes?.length || collection.continuations?.length));
}

export function experienceName(item: Pick<Experience, "nickname" | "personLabel" | "title">) {
  return item.nickname || item.personLabel || item.title;
}

export const newExplorationTitle = "新探索";

export type ExperienceChange = {
  kind?: "title" | "group" | "question" | "experiment" | "thought" | "note" | "continuation" | "section" | "layout";
  operation: "add" | "update" | "remove";
  status: "success" | "skipped";
  id?: string;
  label: string;
  fields?: string[];
  message?: string;
};
