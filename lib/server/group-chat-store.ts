import { randomUUID } from "node:crypto";
import {
  groupChatCandidate, groupChatThoughtPreview, type GroupChatListItem, type GroupChatMember, type GroupChatMessage, type GroupChatRound, type GroupChatSettings,
  type GroupChatSource, type GroupChatTrace, type LiveGroupChatRoom,
} from "@/lib/group-chat";
import type { ModelMessage } from "@/lib/model-messages";
import { recentCard, viewedPerson } from "@/lib/revisit";
import { readConversationState } from "./agent/conversation-codec";
import { ApiError } from "./http";
import type { ServerEnvironment } from "./environment";
import { kanshanAvatarSrc } from "@/lib/person-avatars";

type Member = Omit<GroupChatMember, "identity" | "version"> & {
  source: GroupChatSource; history: string[];
};
export type ChatMessage = GroupChatMessage & { operation?: string; versions?: Record<string, number> };
export type ChatLease = {
  id: string; stage: GroupChatTrace["stage"]; member?: string; expiresAt: number; trace: GroupChatTrace;
};
export type ChatState = {
  members: Member[]; settings: GroupChatSettings; started: boolean;
  round?: GroupChatRound; lease?: ChatLease; nextSeq: number; attempts: GroupChatTrace[];
};
type StateRow = { id: string; revision: number; state: string };
export type SavedGroupChat = { id: string; revision: number; state: ChatState; messages: ChatMessage[] };
type Change = { state: ChatState | null; append?: { message: ChatMessage; replay?: ModelMessage[] }; removeFrom?: number };
const avatarVariants = ["glasses", "beanie", "headphones", "scarf", "beret", "plain"] as const;

function sourceMissing() {
  return new ApiError(404, "group_chat_source_missing", "已找不到这位成员的原文材料，请换一位成员。");
}

export function groupChatMissing() {
  return new ApiError(404, "group_chat_missing", "这个群聊已找不到。");
}

export function groupChatChanged() {
  return new ApiError(409, "group_chat_changed", "群聊状态已变化，请稍后重试。");
}

export function publicGroupChat(room: SavedGroupChat): LiveGroupChatRoom {
  const { id, revision, state, messages } = room;
  const { members, settings, started, attempts, round, lease } = state;
  return {
    id, revision, settings: { modelId: settings.modelId, levels: {
      identity: settings.levels.identity, speech: settings.levels.speech,
    } }, started, attempts, round,
    members: members.map(({ source: _, history, ...member }) => ({
      ...member, identity: history.at(-1) ?? "", version: history.length || undefined,
    })),
    versions: Object.fromEntries(members.map(({ id: member, history }) => [member,
      Object.fromEntries(history.map((identity, index) => [index + 1, identity]))])),
    ...(lease && lease.stage !== "warmup" && lease.expiresAt > Date.now() &&
      { writing: { stage: lease.stage, member: lease.member, level: lease.trace.level, id: lease.id, reason: lease.trace.reason } }),
    messages: messages.map(({ versions: _, operation: _operation, ...message }) => message),
  };
}

export function groupChatTrace(state: ChatState, trace: GroupChatTrace) {
  return [...state.attempts, trace].slice(-80);
}

export function interruptGroupChat(state: ChatState) {
  const { lease, round } = state;
  if (!lease && !round) return state;
  return { ...state, lease: undefined, round: undefined,
    ...(lease && { attempts: groupChatTrace(state, { ...lease.trace, outcome: "已中断" }) }) };
}

export class GroupChatStore {
  constructor(private readonly db: ServerEnvironment["DB"], private readonly owner: string) {}

  async source(source: GroupChatSource) {
    const { results } = await this.db.prepare(`SELECT c.title, c.branch_id, v.card_id, p.body FROM conversations c
      JOIN person_visits v ON v.owner = c.owner AND v.conversation_id = c.id AND v.person_key = ?
      JOIN conversation_parts p ON p.conversation_id = c.id AND p.section = 'state' AND p.ordinal = 0
      WHERE c.owner = ? AND c.id = ? ORDER BY p.chunk`).bind(source.personKey, this.owner, source.conversationId)
      .all<{ title: string; branch_id: string; card_id: string; body: string }>();
    const row = results[0];
    if (!row) throw sourceMissing();
    let collection;
    try { collection = readConversationState(results.map(({ body }) => body).join("")).experiences; }
    catch (error) {
      if (error instanceof ApiError && error.code === "conversation_legacy") throw sourceMissing();
      throw error;
    }
    const person = viewedPerson({ ...source, cardId: row.card_id, viewedAt: 0 }, row.title, row.branch_id, collection);
    if (!person) throw sourceMissing();
    const candidate = groupChatCandidate(person);
    if (!candidate.available) throw sourceMissing();
    const { item } = recentCard(person);
    return { candidate, item };
  }

  async list() {
    const { results } = await this.db.prepare(`SELECT id, revision, state,
      (SELECT COUNT(*) FROM group_chat_messages m WHERE m.owner = r.owner AND m.room_id = r.id) AS count
      FROM group_chat_rooms r WHERE owner = ? AND state IS NOT NULL ORDER BY updated_at DESC, id`)
      .bind(this.owner).all<StateRow & { count: number }>();
    return results.map(({ id, state, count }): GroupChatListItem => {
      const { members } = JSON.parse(state) as ChatState;
      return { id, members: members.map(({ source: _, history: _history, ...member }) => member),
        count, ready: members.every(({ history }) => history.length > 0) };
    });
  }

  async read(id: string): Promise<SavedGroupChat> {
    const [rooms, messages] = await this.db.batch([
      this.db.prepare("SELECT id, revision, state FROM group_chat_rooms WHERE owner = ? AND id = ? AND state IS NOT NULL")
        .bind(this.owner, id),
      this.db.prepare("SELECT body FROM group_chat_messages WHERE owner = ? AND room_id = ? ORDER BY seq").bind(this.owner, id),
    ]);
    const room = rooms.results[0] as StateRow | undefined;
    if (!room) throw groupChatMissing();
    return { id, revision: room.revision, state: JSON.parse(room.state),
      messages: (messages.results as { body: string }[]).map(({ body }) => JSON.parse(body)) };
  }

  async create(id: string, sources: GroupChatSource[], settings: GroupChatSettings) {
    const existing = await this.db.prepare("SELECT state FROM group_chat_rooms WHERE owner = ? AND id = ?")
      .bind(this.owner, id).first<{ state: string | null }>();
    if (existing) return this.read(id);
    const resolved = await Promise.all(sources.map((source) => this.source(source)));
    if (new Set(sources.map(({ personKey }) => personKey)).size !== sources.length) {
      throw new ApiError(400, "group_chat_duplicate", "同一位分身只能选一次。");
    }
    const avatars = new Set<string>();
    const names = new Set<string>();
    const members: Member[] = resolved.map(({ candidate }, index) => {
      const { id: _, source, available: _available, ...person } = candidate;
      const originalName = person.name.replace(/[^\p{L}\p{N}_]/gu, "").slice(0, 24) || "分身";
      let name = originalName;
      for (let suffix = 2; names.has(name); suffix++) name = `${originalName}_${suffix}`;
      names.add(name);
      const avatar = avatars.has(person.avatar)
        ? avatarVariants.map(kanshanAvatarSrc).find((entry) => !avatars.has(entry))! : person.avatar;
      avatars.add(avatar);
      return { ...person, id: String(index + 1), source, name, avatar, history: [] };
    });
    const state: ChatState = { members, settings, started: false, nextSeq: 1, attempts: [] };
    await this.db.prepare(`INSERT INTO group_chat_rooms (owner, id, updated_at, state) VALUES (?, ?, ?, ?)
      ON CONFLICT (owner, id) DO NOTHING`).bind(this.owner, id, Date.now(), JSON.stringify(state)).run();
    return this.read(id);
  }

  async replay(room: SavedGroupChat, member: string) {
    const { results } = await this.db.prepare(`SELECT seq, replay FROM group_chat_messages
      WHERE owner = ? AND room_id = ? AND speaker = ? AND seq < ? ORDER BY seq DESC LIMIT 32`)
      .bind(this.owner, room.id, member, room.state.nextSeq).all<{ seq: number; replay: string }>();
    return new Map(results.map(({ seq, replay }) => [seq, JSON.parse(replay) as ModelMessage[]]));
  }

  async speechThought(id: string, seq: number) {
    const row = await this.db.prepare(`SELECT m.replay FROM group_chat_messages m
      JOIN group_chat_rooms r ON r.owner = m.owner AND r.id = m.room_id AND r.state IS NOT NULL
      WHERE m.owner = ? AND m.room_id = ? AND m.seq = ? AND m.speaker <> 'user'`)
      .bind(this.owner, id, seq).first<{ replay: string | null }>();
    if (!row) throw new ApiError(404, "group_chat_message_missing", "找不到这条分身发言。");
    const turns = row.replay ? JSON.parse(row.replay) as ModelMessage[] : [];
    const thought = turns.flatMap((turn) => turn.role === "assistant" && turn.reasoning_content?.trim()
      ? [turn.reasoning_content] : []).join("\n\n");
    return groupChatThoughtPreview(thought);
  }

  async change(id: string, change: (room: SavedGroupChat) => Change | undefined) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const room = await this.read(id);
      const mutation = change(room);
      if (!mutation) return room;
      const { state, append, removeFrom } = mutation;
      const token = randomUUID();
      const statements = [
        this.db.prepare(`UPDATE group_chat_rooms SET state = ?, revision = revision + 1, updated_at = ?, mutation = ?
          WHERE owner = ? AND id = ? AND revision = ? AND state IS NOT NULL`)
          .bind(state === null ? null : JSON.stringify(state), Date.now(), token, this.owner, id, room.revision),
      ];
      const gate = "SELECT 1 FROM group_chat_rooms WHERE owner = ? AND id = ? AND mutation = ?";
      if (append) {
        const { message, replay } = append;
        statements.push(this.db.prepare(`INSERT INTO group_chat_messages (owner, room_id, seq, operation, speaker, body, replay)
          SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (${gate})`)
          .bind(this.owner, id, message.id, message.operation ?? null, message.speaker, JSON.stringify(message),
            replay ? JSON.stringify(replay) : null, this.owner, id, token));
      }
      if (removeFrom !== undefined || state === null) {
        statements.push(this.db.prepare(`DELETE FROM group_chat_messages WHERE owner = ? AND room_id = ?
          AND seq >= ? AND EXISTS (${gate})`).bind(this.owner, id, removeFrom ?? 0, this.owner, id, token));
      }
      const [result] = await this.db.batch(statements);
      if (!result.meta.changes) continue;
      const retained = removeFrom === undefined ? room.messages : room.messages.filter(({ id: seq }) => seq < removeFrom);
      return { ...room, revision: room.revision + 1, state: state ?? room.state,
        messages: append ? [...retained, append.message] : retained };
    }
    throw groupChatChanged();
  }
}
