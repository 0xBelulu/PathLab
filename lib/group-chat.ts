import type { ModelUsage } from "./model-usage";
import { experienceAvatar, experienceName } from "./experiences";
import { personVisitKey, recentCard, type ViewedPerson } from "./revisit";
import { consultationSourceUrl } from "./consultation";

export const groupChatPath = "/api/group-chat";
export const groupChatMinimumMembers = 2;
export const groupChatMemberLimit = 4;
export const groupChatMessageLimit = 1000;
export const groupChatSpeechLimit = 90;
export const groupChatCallTimeoutMs = 125_000;
const groupChatThoughtLimit = 4_000;

export type GroupChatStage = "identity" | "speech";
export type GroupChatSettings = { modelId: string; levels: Record<GroupChatStage, string | null> };
export const groupChatStages = [
  { id: "identity", label: "整理设定" },
  { id: "speech", label: "群聊发言" },
] as const;

export type GroupChatSource = { conversationId: string; personKey: string };
export type GroupChatPerson = { id: string; name: string; title: string; avatar: string; sourceUrl?: string; excerpt?: string };
export type GroupChatCandidate = GroupChatPerson & { source: GroupChatSource; available: boolean };
export type GroupChatMember = GroupChatPerson & { identity: string; version?: number };
export type GroupChatCorrection = { code: string; message: string };
export type GroupChatSpeechWork = {
  id: string; reason: string; durationMs?: number; thinkingEnabled?: boolean; correction?: GroupChatCorrection;
};
export type GroupChatMessage = {
  id: number; speaker: string; text: string; replyTo?: number; identityVersion?: number; work?: GroupChatSpeechWork;
};
export type GroupChatMention = { start: number; end: number; query: string };
export type GroupChatIdentityWrite = {
  status: "draft" | "writing" | "saved" | "failed"; experience?: string; voice?: string;
};
export type GroupChatThought = { thought?: string; thoughtTruncated?: boolean };
export type GroupChatIdentityProcess = GroupChatThought & { write?: GroupChatIdentityWrite; correction?: GroupChatCorrection };
export type GroupChatTrace = {
  id: string; stage: GroupChatStage | "warmup"; member?: string; reason: string; outcome: string;
  model: string; level?: string; durationMs?: number; modelCalls?: number; usage?: ModelUsage; costUnits?: number; error?: string;
  process?: GroupChatIdentityProcess;
};
export type GroupChatRound = { id: string; introducing?: boolean; targets?: string[]; preferred?: string; tried: string[] };
export type GroupChatListItem = { id: string; members: GroupChatPerson[]; count: number; ready: boolean };
export type GroupChatRoom = {
  id: string; members: GroupChatMember[]; started: boolean;
  messages: GroupChatMessage[]; attempts: GroupChatTrace[];
};
export type LiveGroupChatRoom = GroupChatRoom & {
  revision: number; settings: GroupChatSettings; round?: GroupChatRound;
  writing?: { stage: GroupChatStage; member?: string; level?: string; id?: string; reason?: string };
  versions: Record<string, Record<number, string>>;
};
export type GroupChatEvent =
  | { type: "group-chat.running"; writing: NonNullable<LiveGroupChatRoom["writing"]> }
  | { type: "group-chat.thought"; text: string; truncated?: boolean }
  | { type: "group-chat.identity-write"; write: GroupChatIdentityWrite }
  | { type: "group-chat.speech-sending" }
  | { type: "group-chat.correction"; correction: GroupChatCorrection }
  | { type: "group-chat.end"; room: LiveGroupChatRoom }
  | { type: "group-chat.error"; status: number; error: { code: string; message: string } };

export function groupChatThoughtPreview(text: string) {
  if (text.length <= groupChatThoughtLimit) return { thought: text };
  return { thought: text.slice(0, groupChatThoughtLimit).replace(/[\uD800-\uDBFF]$/u, ""), thoughtTruncated: true };
}

export function groupChatIdentityForPrompt(identity: string) {
  // 兼容旧版生成的设定，完整原文仍可从人物的来源链接查看。
  return identity.replace(/^(原文经历\r?\n[\s\S]*?)\r?\n\r?\n原文依据\r?\n[\s\S]*?(\r?\n\r?\nAI 演绎\r?\n[\s\S]*)$/u, "$1$2");
}

export function groupChatName({ members }: { members: Pick<GroupChatPerson, "name">[] }) {
  const [first, second] = members;
  return members.length === 2 ? `${first.name}和${second.name}的小桌` : `${first.name}、${second.name}等人的小桌`;
}

export function groupChatSpeaker(room: {
  members: Pick<GroupChatMember, "id">[]; messages: Pick<GroupChatMessage, "speaker">[];
}, round: GroupChatRound) {
  if (round.introducing) {
    const next = room.members.find(({ id }) => !round.tried.includes(id));
    return next && { id: next.id, reason: "按入群顺序打招呼" };
  }
  const target = round.targets?.find((id) => !round.tried.includes(id));
  if (round.targets) return target ? { id: target, reason: "被你点名" } : undefined;
  if (round.tried.length >= 3) return;
  if (!round.tried.length && round.preferred) return { id: round.preferred, reason: "你引用了这位成员的消息" };
  const lastSpeaker = room.messages.at(-1)?.speaker;
  const ranked = room.members.filter(({ id }) => id !== lastSpeaker && !round.tried.includes(id))
    .map(({ id }) => ({ id, last: room.messages.findLastIndex(({ speaker }) => speaker === id) }))
    .sort((a, b) => a.last - b.last);
  const next = ranked[0];
  return next && { id: next.id, reason: next.last < 0 ? "还没发过言，按入群顺序" : "距离上次发言最久" };
}

export function groupChatTargets(room: { members: Pick<GroupChatMember, "id" | "name">[] }, text: string) {
  const names = new Map(room.members.map(({ id, name }) => [name, id]));
  const targets = [...text.matchAll(/[@＠]([\p{L}\p{N}_]+)/gu)]
    .flatMap(([, name]) => names.has(name) ? [names.get(name)!] : []);
  return [...new Set(targets)].slice(0, 3);
}

export function groupChatMentionAt(text: string, caret: number): GroupChatMention | undefined {
  const match = /[@＠]([\p{L}\p{N}_]*)$/u.exec(text.slice(0, caret));
  if (match) return { start: match.index, end: caret, query: match[1] };
}

export function groupChatCandidate(person: ViewedPerson): GroupChatCandidate {
  const { item } = recentCard(person);
  return {
    id: personVisitKey(person.visit), name: experienceName(item), title: item.title,
    avatar: experienceAvatar(item.source.ref, item.personRef), sourceUrl: consultationSourceUrl(item.source.url),
    source: { conversationId: person.visit.conversationId, personKey: person.visit.personKey },
    available: Boolean(item.source.ref && item.source.excerpt?.trim()),
  };
}
