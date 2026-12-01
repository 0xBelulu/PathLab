import type { ProbeEvent } from "@/lib/probe-events";
import type { ResearchSource } from "@/lib/search-types";
import { ApiError } from "../http";
import type { ActiveRun, Conversation } from "./conversations";

export type Row = {
  id: string; title: string; updated_at: number; revision: number;
  active_run: string | null; lease_until: number | null; waiting: number;
  has_replay?: number;
  snapshot_indices?: string;
  branch_id?: string;
  atlas_turn?: number;
};
export type Part = { section: string; ordinal: number; body: string };
type Entries<T> = T extends Map<infer K, infer V> ? [K, V][] : never;
type State = Pick<Conversation, "modelSelection" | "run" | "experiences" | "revertedAtRevision"> & {
  sources?: Entries<Conversation["sources"]>;
};

export const partSize = 64 * 1024;

export function* bodyChunks(body: string) {
  for (let offset = 0; offset < body.length;) {
    let end = Math.min(body.length, offset + partSize);
    // Do not split a UTF-16 surrogate pair across database values.
    if (end < body.length && /[\ud800-\udbff]/.test(body[end - 1])) end--;
    yield { offset, text: body.slice(offset, end) };
    offset = end;
  }
}

export function serializeState(conversation: Conversation) {
  const { modelSelection, experiences, revertedAtRevision } = conversation;
  return JSON.stringify({ modelSelection, experiences, revertedAtRevision });
}

function fixInterruptedHistory(conversation: Conversation, row: Row) {
  if (!row.active_run || conversation.busy) return;
  const events = conversation.history.at(-1)?.events;
  const last = events?.at(-1);
  if (!events || !last || ["run.end", "run.error", "run.stopped"].includes(last.type)) return;
  events.push(row.lease_until === 0 ? { type: "run.stopped" }
    : { type: "run.error", error: { code: "run_interrupted", message: "操作已中断，可以重试。" } });
  if (!conversation.run?.resumeModel) conversation.run = undefined;
}

function readSeries<T>(parts: Map<string, string>, section: string, parse: (body: string, index: number) => T): T[] {
  const series: T[] = [];
  for (let i = 0; parts.has(`${section}:${i}`); i++) series.push(parse(parts.get(`${section}:${i}`)!, i));
  return series;
}

export function readConversationHistory(parts: Map<string, string>,
  rememberEvent?: (event: ProbeEvent, body: string) => void,
  rememberMessage?: (message: string, body: string, index: number) => void): Conversation["history"] {
  return readSeries(parts, "message", (body, index) => {
    const message = JSON.parse(body) as string;
    rememberMessage?.(message, body, index);
    return message;
  }).map((message, index) => ({
    message,
    events: readSeries(parts, `event-${index}`, (body) => {
      const event = JSON.parse(body) as ProbeEvent;
      rememberEvent?.(event, body);
      return event;
    }),
  }));
}

export function readConversationState(state: string | undefined): State {
  if (!state) throw new ApiError(409, "conversation_busy", "探索仍在初始化，请稍后再打开。");
  const saved = JSON.parse(state) as State;
  if (!saved.experiences) {
    throw new ApiError(404, "conversation_legacy", "这条记录来自旧版导图或预演流程，已不再支持。");
  }
  return saved;
}

export function deserializeConversation(parts: Map<string, string>, id: string, owner: string, row: Row,
  rememberEvent?: (event: ProbeEvent, body: string) => void,
  rememberSource?: (source: ResearchSource, body: string) => void,
  rememberTurn?: (turn: Conversation["turns"][number], body: string) => void,
  rememberMessage?: (message: string, body: string, index: number) => void): Conversation {
  const { sources: legacySources, ...rest } = readConversationState(parts.get("state:0"));
  const partSources = readSeries(parts, "source", (body) => {
    const entry = JSON.parse(body) as [string, ResearchSource];
    rememberSource?.(entry[1], body);
    return entry;
  });
  const checkpoint = parts.get("run:0");
  const conversation: Conversation = {
    ...rest, ...(checkpoint && { run: JSON.parse(checkpoint) as ActiveRun }),
    id, session: owner, title: row.title, updatedAt: row.updated_at,
    branchId: row.branch_id ?? "original",
    revision: row.revision, busy: Boolean(row.active_run && row.lease_until && row.lease_until > Date.now()),
    sources: new Map([...(legacySources ?? []), ...partSources]),
    history: readConversationHistory(parts, rememberEvent, rememberMessage),
    turns: readSeries(parts, "turn", (body) => {
      const turn = JSON.parse(body) as Conversation["turns"][number];
      rememberTurn?.(turn, body);
      return turn;
    }),
  };
  fixInterruptedHistory(conversation, row);
  return conversation;
}
