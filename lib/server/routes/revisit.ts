import { experiencePersonKey, newExplorationTitle, type ExperienceCollection } from "@/lib/experiences";
import { viewedPerson, type PersonVisit, type RevisitSnapshot } from "@/lib/revisit";
import { readConversationState } from "../agent/conversation-codec";
import { serverEnvironment } from "../environment";
import { ApiError, guard, json, readJson, requiredText } from "../http";
import { requireSession } from "../session";

function savedCollection(body: string): ExperienceCollection | undefined {
  if (!body) return;
  try {
    return readConversationState(body).experiences;
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "conversation_legacy") throw error;
  }
}

type StateChunk = { id: string; title: string; branch_id: string; body: string };

export function GET(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { DB } = serverEnvironment();
    const [records, chunks] = await DB.batch([
      DB.prepare(`SELECT conversation_id AS conversationId, person_key AS personKey, card_id AS cardId, viewed_at AS viewedAt
        FROM person_visits WHERE owner = ? ORDER BY viewed_at DESC, conversation_id, person_key`).bind(owner),
      DB.prepare(`SELECT c.id, c.title, c.branch_id, p.body FROM conversations AS c
        JOIN conversation_parts AS p ON p.conversation_id = c.id AND p.section = 'state' AND p.ordinal = 0
        WHERE c.owner = ? AND EXISTS (SELECT 1 FROM person_visits AS v WHERE v.owner = c.owner AND v.conversation_id = c.id)
        ORDER BY c.id, p.chunk`).bind(owner),
    ]);
    const states = new Map<string, { title: string; branchId: string; chunks: string[] }>();
    for (const { id, title, branch_id, body } of chunks.results as StateChunk[]) {
      const state = states.get(id);
      if (state) state.chunks.push(body);
      else states.set(id, { title: title || newExplorationTitle, branchId: branch_id, chunks: [body] });
    }
    const canvases = new Map([...states].map(([id, { title, branchId, chunks }]) =>
      [id, { title, branchId, collection: savedCollection(chunks.join("")) }]));
    const visits = records.results as PersonVisit[];
    const people = visits.flatMap((visit) => {
      const canvas = canvases.get(visit.conversationId);
      const person = canvas && viewedPerson(visit, canvas.title, canvas.branchId, canvas.collection);
      return person ? [person] : [];
    });
    return json({ visits, people } satisfies RevisitSnapshot);
  });
}

export function POST(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const input = await readJson(request);
    const id = requiredText(input.conversationId, 64, "探索编号");
    const branch = requiredText(input.branchId, 64, "消息版本");
    const cardId = requiredText(input.cardId, 100, "人物卡编号");
    if (typeof input.viewedAt !== "number" || !Number.isSafeInteger(input.viewedAt) || input.viewedAt <= 0) {
      throw new ApiError(400, "invalid_input", "查看时间无效。");
    }
    const { DB } = serverEnvironment();
    const { results } = await DB.prepare(`SELECT p.chunk, p.body FROM conversations AS c
      JOIN conversation_parts AS p ON p.conversation_id = c.id AND p.section = 'state' AND p.ordinal = 0
      WHERE c.owner = ? AND c.id = ? AND c.branch_id = ?
      UNION ALL
      SELECT p.chunk, p.body FROM conversations AS c JOIN conversation_branch_parts AS p
        ON p.conversation_id = c.id AND p.branch_id = ? AND p.section = 'state' AND p.ordinal = 0
      WHERE c.owner = ? AND c.id = ? AND c.branch_id <> ?
      ORDER BY chunk`).bind(owner, id, branch, branch, owner, id, branch).all<{ body: string }>();
    const card = savedCollection(results.map(({ body }) => body).join(""))?.items.find((item) => item.id === cardId);
    if (!card) throw new ApiError(404, "person_missing", "这张人物卡已不可打开。");
    const key = experiencePersonKey(card.source.ref, card.personRef);
    await DB.prepare(`INSERT INTO person_visits (owner, conversation_id, person_key, card_id, viewed_at)
      SELECT owner, id, ?, ?, ? FROM conversations WHERE owner = ? AND id = ?
      ON CONFLICT (owner, conversation_id, person_key) DO UPDATE SET card_id = excluded.card_id, viewed_at = excluded.viewed_at
      WHERE excluded.viewed_at >= person_visits.viewed_at`).bind(key, cardId, Math.min(input.viewedAt, Date.now()), owner, id).run();
    return json({ ok: true });
  });
}
