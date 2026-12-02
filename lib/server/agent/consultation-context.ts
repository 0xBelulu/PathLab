import { experiencePersonKey, type Experience, type ExperienceCollection } from "@/lib/experiences";
import { consultationSourceUrl, type ConsultationTarget } from "@/lib/consultation";
import type { CanvasSubmission } from "@/lib/canvas-interactions";
import type { ProbeEvent } from "@/lib/probe-events";
import type { Database } from "../environment";
import { ApiError } from "../http";
import { readConversationState } from "./conversation-codec";
import { experienceIndex } from "./experiences";

const recentTurnCount = 3;
const contextChanged = () => new ApiError(409, "consultation_context_changed", "原探索已更新，请重新打开这段经历。");

type Part = { section: string; ordinal: number; body: string };
type ContextRow = { title: string; branchId: string; revision: number; turnCount: number };
type VisibleTurn = { turn: number; message?: string; submission?: CanvasSubmission; reply?: string };
type RelevantEvent = Extract<ProbeEvent, { type: "run.start" | "assistant.delta" | "run.end" }>;

export function consultationExcerpt(text: string, limit: number) {
  if (text.length <= limit) return text;
  const end = /[\ud800-\udbff]/.test(text[limit - 1]) ? limit - 1 : limit;
  return text.slice(0, end) + "…";
}

function projectTurn(turn: number, message: string, events: RelevantEvent[], replyLimit: number): VisibleTurn {
  const submission = events.find((event) => event.type === "run.start" && !event.resume && event.canvasSubmission);
  const submitted = submission?.type === "run.start" ? submission.canvasSubmission : undefined;
  const deltas = events.filter((event) => event.type === "assistant.delta");
  const last = deltas.at(-1);
  const reply = last && events.some(({ type }) => type === "run.end")
    ? deltas.filter(({ id }) => id === last.id).map(({ text }) => text).join("").trim() : "";
  const user = submitted && (submitted.type === "batch" || submitted.type === "questions") ? submitted.message : submitted ? "" : message;
  return {
    turn, ...(user && { message: consultationExcerpt(user, 700) }), ...(submitted && { submission: submitted }),
    ...(reply && { reply: consultationExcerpt(reply, replyLimit) }),
  };
}

async function readTurns(db: Database, owner: string, target: ConsultationTarget, revision: number, turns: number[], replyLimit: number) {
  if (!turns.length) return [];
  const placeholders = turns.map(() => "?").join(", ");
  const [identity, parts] = await db.batch([
    db.prepare("SELECT revision FROM conversations WHERE owner = ? AND id = ? AND branch_id = ?").bind(owner, target.conversationId, target.branchId),
    db.prepare(`WITH owned AS (
      SELECT id FROM conversations WHERE owner = ? AND id = ? AND branch_id = ? AND revision = ?
    ), visible AS (
      SELECT p.section, p.ordinal FROM conversation_parts AS p JOIN owned ON owned.id = p.conversation_id
      WHERE p.chunk = 0 AND p.section IN (${placeholders}) AND (
        p.body LIKE '{"type":"run.start",%' OR p.body LIKE '{"type":"assistant.delta",%' OR p.body LIKE '{"type":"run.end"%'
      )
    )
    SELECT p.section, p.ordinal, p.body FROM conversation_parts AS p JOIN owned ON owned.id = p.conversation_id
    WHERE (p.section = 'message' AND p.ordinal IN (${placeholders}))
      OR (p.section, p.ordinal) IN (SELECT section, ordinal FROM visible)
    ORDER BY p.section, p.ordinal, p.chunk`).bind(owner, target.conversationId, target.branchId, revision,
      ...turns.map((turn) => `event-${turn - 1}`), ...turns.map((turn) => turn - 1)),
  ]);
  if ((identity.results[0] as { revision: number } | undefined)?.revision !== revision) throw contextChanged();
  const bodies = new Map<string, string>();
  for (const { section, ordinal, body } of parts.results as Part[]) {
    const key = section + ":" + ordinal;
    bodies.set(key, (bodies.get(key) ?? "") + body);
  }
  const events = new Map<string, RelevantEvent[]>();
  for (const [key, body] of bodies) {
    if (!key.startsWith("event-")) continue;
    const section = key.split(":")[0];
    const entries = events.get(section) ?? [];
    entries.push(JSON.parse(body) as RelevantEvent);
    events.set(section, entries);
  }
  return turns.flatMap((turn) => {
    const message = bodies.get(`message:${turn - 1}`);
    return message === undefined ? [] : [projectTurn(turn, JSON.parse(message) as string, events.get(`event-${turn - 1}`) ?? [], replyLimit)];
  });
}

function experienceContext(item: Experience, role?: string) {
  const { id, title, summary, sections, source } = item;
  return {
    id, role, title, summary, sections,
    source: { ...source, excerpt: consultationExcerpt(source.excerpt ?? "", 900) },
  };
}

function readCard(collection: ExperienceCollection, id: string) {
  const person = collection.items.find((item) => item.id === id);
  if (person) return experienceContext(person, collection.groups.find(({ id }) => id === person.groupId)?.role);
  const note = collection.notes?.find((item) => item.id === id);
  if (note) return { ...note, content: consultationExcerpt(note.content, 4_000) };
  return collection.questions?.find((card) => card.id === id) ??
    collection.experiments?.find((card) => card.id === id) ??
    collection.thoughts?.find((card) => card.id === id) ??
    collection.continuations?.find((card) => card.id === id);
}

export async function loadConsultationContext(db: Database, owner: string, target: ConsultationTarget) {
  const [metadata, state] = await db.batch([
    db.prepare(`SELECT title, branch_id AS branchId, revision,
      (SELECT COUNT(*) FROM conversation_parts WHERE conversation_id = c.id AND section = 'message' AND chunk = 0) AS turnCount
      FROM conversations AS c WHERE owner = ? AND id = ?`).bind(owner, target.conversationId),
    db.prepare(`SELECT p.body FROM conversation_parts AS p JOIN conversations AS c ON c.id = p.conversation_id
      WHERE c.owner = ? AND c.id = ? AND p.section = 'state' AND p.ordinal = 0 ORDER BY p.chunk`).bind(owner, target.conversationId),
  ]);
  const row = metadata.results[0] as ContextRow | undefined;
  if (!row) throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
  if (row.branchId !== target.branchId) throw contextChanged();
  const collection = readConversationState((state.results as Pick<Part, "body">[]).map(({ body }) => body).join("")).experiences!;
  const selected = collection.items.find(({ id }) => id === target.cardId);
  if (!selected?.source.author?.trim() || !consultationSourceUrl(selected.source.url)) {
    throw new ApiError(404, "consultation_source_missing", "这张经历卡缺少可核对的原文作者或链接。");
  }
  const key = experiencePersonKey(selected.source.ref, selected.personRef);
  const people = collection.items.filter((item) => experiencePersonKey(item.source.ref, item.personRef) === key);
  const firstRecent = Math.max(1, row.turnCount - recentTurnCount + 1);
  const numbers = Array.from({ length: Math.min(row.turnCount, recentTurnCount) }, (_, index) => firstRecent + index);
  const history = await readTurns(db, owner, target, row.revision, numbers, 350);
  return {
    initial: {
      canvasIndex: experienceIndex(collection, row.title),
      dialogue: { originalQuestion: consultationExcerpt(collection.query, 1_000), turnCount: row.turnCount, recent: history },
      experiences: { selectedCardId: selected.id, cards: people.map((item) =>
        experienceContext(item, collection.groups.find(({ id }) => id === item.groupId)?.role)) },
    },
    readCard(id: string) { return readCard(collection, id); },
    readSource(ref: string) {
      const source = collection.items.find(({ source }) => source.ref === ref)?.source;
      return source && { ...source, excerpt: consultationExcerpt(source.excerpt ?? "", 5_000) };
    },
    readTurns(turns: number[]) { return readTurns(db, owner, target, row.revision, turns, 900); },
  };
}
