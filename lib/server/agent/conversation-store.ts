import { hasExperienceCards, newExplorationTitle } from "@/lib/experiences";
import type { ConversationPreview, ConversationStatus, ConversationSummary, ProbeEvent } from "@/lib/probe-events";
import type { ProbeReplay } from "@/lib/probe-replay";
import type { ResearchSource } from "@/lib/search-types";
import type { Database, Statement } from "../environment";
import { dissolveUndersizedAtlasFolders } from "../atlas-store";
import { ApiError } from "../http";
import { bodyChunks, deserializeConversation, readConversationState, serializeState, type Part, type Row } from "./conversation-codec";
import { replayFromParts } from "./conversation-replay";
import { assertIdle, conversationDetail, type ActiveRun, type Conversation } from "./conversations";

type ListedRow = Row & { atlas_slot: number | null; original_question: string | null };

const leaseMs = 60_000;
const columns = "id, title, updated_at, revision, active_run, lease_until, waiting";
// 旧版导图/预演记录没有 experiences 状态段；列表直接过滤，打开时再给出明确报错。
const currentFilter = `EXISTS (SELECT 1 FROM conversation_parts WHERE conversation_id = conversations.id
  AND section = 'state' AND body LIKE '%"experiences"%')`;

function running(row: Row) {
  return Boolean(row.active_run && row.lease_until && row.lease_until > Date.now());
}

function summary(row: Row): ConversationSummary {
  return {
    id: row.id, title: row.title || newExplorationTitle, updatedAt: row.updated_at, revision: row.revision,
    status: running(row) ? "running" : "ready",
  };
}

export class ConversationStore {
  private row?: Row;
  private parts = new Map<string, string>();
  private eventBodies = new WeakMap<ProbeEvent, string>();
  private sourceBodies = new WeakMap<ResearchSource, string>();
  private turnBodies = new WeakMap<Conversation["turns"][number], string>();
  private messageBodies: { value: string; body: string }[] = [];
  private lease?: string;
  public queries = 0;
  public lastVerifiedAt = 0;

  constructor(private db: Database, private owner: string) {}

  serializeEvent(event: ProbeEvent) {
    const cached = this.eventBodies.get(event);
    if (cached !== undefined) return cached;
    const body = JSON.stringify(event);
    this.eventBodies.set(event, body);
    return body;
  }

  async list() {
    this.queries += 1;
    const [account, records] = await this.db.batch([
      this.db.prepare("SELECT history_version FROM accounts WHERE id = ?").bind(this.owner),
      this.db.prepare(`SELECT ${columns}, atlas_slot,
        CASE WHEN atlas_slot IS NOT NULL THEN (
          SELECT json_extract(body, '$') FROM conversation_parts WHERE conversation_id = conversations.id
            AND section = 'message' AND ordinal = conversations.atlas_turn AND chunk = 0
        ) END AS original_question
        FROM conversations WHERE owner = ? AND ${currentFilter}
        ORDER BY updated_at DESC`).bind(this.owner),
    ]);
    return {
      version: (account.results[0] as { history_version: number }).history_version,
      conversations: (records.results as ListedRow[]).map((row) => ({
        ...summary(row),
        ...(row.atlas_slot !== null && row.original_question && {
          atlas: { slot: row.atlas_slot, question: row.original_question },
        }),
      })),
    };
  }

  async load(id: unknown, includeReplayFlag = false): Promise<Conversation> {
    if (typeof id !== "string") throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    this.queries += 1;
    const [metadata, data] = await this.db.batch([
      this.db.prepare(`SELECT ${columns}${includeReplayFlag ? `,
        EXISTS (SELECT 1 FROM conversation_parts WHERE conversation_id = conversations.id
          AND section GLOB 'replay-run-*') AS has_replay` : ""}
        FROM conversations WHERE owner = ? AND id = ?`).bind(this.owner, id),
      this.db.prepare(`SELECT section, ordinal, body FROM conversation_parts
        WHERE conversation_id = (SELECT id FROM conversations WHERE owner = ? AND id = ?)
          AND section NOT GLOB 'replay-*'
        ORDER BY section, ordinal, chunk`).bind(this.owner, id),
    ]);
    const row = metadata.results[0] as Row | undefined;
    if (!row) throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    this.row = row;
    this.parts.clear();
    this.messageBodies.length = 0;
    for (const { section, ordinal, body } of data.results as Part[]) {
      const key = `${section}:${ordinal}`;
      this.parts.set(key, (this.parts.get(key) ?? "") + body);
    }
    return deserializeConversation(this.parts, id, this.owner, row,
      (event, body) => this.eventBodies.set(event, body),
      (source, body) => this.sourceBodies.set(source, body),
      (turn, body) => this.turnBodies.set(turn, body),
      (message, body, index) => { this.messageBodies[index] = { value: message, body }; });
  }

  async detail(id: unknown) {
    const conversation = await this.load(id, true);
    return {
      ...conversationDetail(conversation, conversation.busy ? this.row?.active_run ?? undefined : undefined),
      ...(this.row?.has_replay && { hasReplay: true }),
    };
  }

  async preview(id: string): Promise<ConversationPreview> {
    this.queries += 1;
    const [metadata, state] = await this.db.batch([
      this.db.prepare(`SELECT revision, (SELECT COUNT(*) FROM conversation_parts
        WHERE conversation_id = conversations.id AND section = 'message' AND chunk = 0) AS turnCount
        FROM conversations WHERE owner = ? AND id = ?`).bind(this.owner, id),
      this.db.prepare(`SELECT body FROM conversation_parts
        WHERE conversation_id = (SELECT id FROM conversations WHERE owner = ? AND id = ?)
          AND section = 'state' AND ordinal = 0 ORDER BY chunk`).bind(this.owner, id),
    ]);
    const row = metadata.results[0] as Pick<ConversationPreview, "revision" | "turnCount"> | undefined;
    if (!row) throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    const { experiences } = readConversationState((state.results as Pick<Part, "body">[]).map(({ body }) => body).join(""));
    return { ...row, experiences };
  }

  async status(id: unknown): Promise<ConversationStatus> {
    if (typeof id !== "string") throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    this.queries += 1;
    const row = await this.db.prepare("SELECT revision, active_run, lease_until FROM conversations WHERE owner = ? AND id = ?")
      .bind(this.owner, id).first<Pick<Row, "revision" | "active_run" | "lease_until">>();
    if (!row) throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    const busy = Boolean(row.active_run && row.lease_until && row.lease_until > Date.now());
    return {
      status: busy ? "running" : "ready",
      revision: row.revision,
      ...(busy && row.active_run && { activeRunId: row.active_run }),
    };
  }

  async replay(id: string): Promise<ProbeReplay> {
    this.queries += 1;
    const [metadata, data] = await this.db.batch([
      this.db.prepare("SELECT id FROM conversations WHERE owner = ? AND id = ?").bind(this.owner, id),
      this.db.prepare(`SELECT ordinal, section, body FROM conversation_parts
        WHERE conversation_id = (SELECT id FROM conversations WHERE owner = ? AND id = ?)
          AND section GLOB 'replay-*'
        ORDER BY ordinal, section, chunk`).bind(this.owner, id),
    ]);
    if (!metadata.results.length) throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    return replayFromParts(data.results as Part[]);
  }

  async saveReplay(id: string, runId: string, order: number, body: string) {
    this.queries += 1;
    await this.db.batch([...bodyChunks(body)].map(({ offset, text }) => this.db.prepare(`
      INSERT INTO conversation_parts (conversation_id, section, ordinal, chunk, body)
      SELECT id, ?, ?, ?, ? FROM conversations WHERE owner = ? AND id = ?`)
      .bind("replay-run-" + runId, order, offset, text, this.owner, id)));
  }

  async claim(conversation: Conversation, operationId: string, submitted = false) {
    assertIdle(conversation);
    const lease = crypto.randomUUID();
    const { id, title, revision } = conversation;
    const now = Date.now();
    const seed = this.row ? undefined : serializeState(conversation);
    const statements: Statement[] = [];
    if (!this.row) statements.push(this.db.prepare(`INSERT OR IGNORE INTO conversations (id, owner, title, updated_at)
      SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM operations WHERE owner = ? AND id = ?)`)
      .bind(id, this.owner, title, now, this.owner, operationId));
    statements.push(
      this.db.prepare(`UPDATE conversations SET active_run = ?, lease_until = ?, updated_at = ?
        WHERE id = ? AND owner = ? AND revision = ? AND (active_run IS NULL OR lease_until <= ?)
        AND NOT EXISTS (SELECT 1 FROM operations WHERE owner = ? AND id = ?)`)
        .bind(lease, now + leaseMs, now, id, this.owner, revision, now, this.owner, operationId),
      this.db.prepare(`INSERT INTO operations (owner, id, conversation_id, submitted_at)
        SELECT ?, ?, id, ? FROM conversations WHERE owner = ? AND id = ? AND active_run = ?`)
        .bind(this.owner, operationId, submitted ? now : null, this.owner, id, lease),
    );
    if (seed) statements.push(this.db.prepare(`INSERT INTO conversation_parts (conversation_id, section, ordinal, chunk, body)
      SELECT id, 'state', 0, 0, ? FROM conversations WHERE id = ? AND owner = ? AND active_run = ?`)
      .bind(seed, id, this.owner, lease));
    this.queries += 1;
    const results = await this.db.batch(statements);
    if (!results.at(-1)?.meta.changes) {
      this.queries += 1;
      const duplicate = await this.db.prepare("SELECT id FROM operations WHERE owner = ? AND id = ?")
        .bind(this.owner, operationId).first();
      throw duplicate ? new ApiError(409, "operation_duplicate", "这个请求已经提交，请查看探索记录。")
        : new ApiError(409, "conversation_busy", "这条探索刚有更新，请刷新后重试。");
    }
    if (seed) this.parts.set("state:0", seed);
    this.lease = lease;
    this.lastVerifiedAt = now;
    return lease;
  }

  async save(conversation: Conversation, finished: boolean) {
    if (!this.lease) throw new ApiError(409, "operation_interrupted", "操作已停止或超时。");
    const { id, title, history, turns, run, sources, experiences } = conversation;
    const next = new Map<string, string>();
    next.set("state:0", serializeState(conversation));
    if (run) next.set("run:0", JSON.stringify(run));
    let sourceIndex = 0;
    for (const [ref, source] of sources) {
      const body = this.sourceBodies.get(source) ?? JSON.stringify([ref, source]);
      this.sourceBodies.set(source, body);
      next.set(`source:${sourceIndex++}`, body);
    }
    history.forEach(({ message, events }, turnIndex) => {
      const cached = this.messageBodies[turnIndex];
      const messageBody = cached?.value === message ? cached.body : JSON.stringify(message);
      this.messageBodies[turnIndex] = { value: message, body: messageBody };
      next.set(`message:${turnIndex}`, messageBody);
      events.forEach((event, index) => {
        next.set(`event-${turnIndex}:${index}`, this.serializeEvent(event));
      });
    });
    turns.forEach((turn, index) => {
      const body = this.turnBodies.get(turn) ?? JSON.stringify(turn);
      this.turnBodies.set(turn, body);
      next.set(`turn:${index}`, body);
    });

    const token = crypto.randomUUID();
    const now = Date.now();
    const guard = "EXISTS (SELECT 1 FROM conversations WHERE id = ? AND owner = ? AND commit_id = ?)";
    const placeOnAtlas = history.length > 0 && hasExperienceCards(experiences);
    const atlasAssignment = placeOnAtlas ? `,
      atlas_turn = CASE WHEN atlas_slot IS NULL THEN ? ELSE atlas_turn END,
      atlas_slot = COALESCE(atlas_slot, (
        SELECT COALESCE(MAX(placed.atlas_slot), -1) + 1 FROM conversations AS placed
          WHERE placed.owner = conversations.owner AND placed.atlas_slot IS NOT NULL
      ))` : "";
    const changes = [this.db.prepare(`UPDATE conversations SET revision = revision + 1,
      title = ?, updated_at = ?, waiting = 0, active_run = ?, lease_until = ?, commit_id = ?${atlasAssignment}
      WHERE id = ? AND owner = ? AND active_run = ? AND lease_until > ?`)
      .bind(title, now, finished ? null : this.lease, finished ? null : now + leaseMs, token,
        ...(placeOnAtlas ? [history.length - 1] : []), id, this.owner, this.lease, now)];
    for (const key of new Set([...this.parts.keys(), ...next.keys()])) {
      const body = next.get(key);
      if (this.parts.get(key) === body) continue;
      const [section, ordinal] = key.split(":");
      changes.push(this.db.prepare(`DELETE FROM conversation_parts WHERE conversation_id = ?
        AND section = ? AND ordinal = ? AND ${guard}`).bind(id, section, Number(ordinal), id, this.owner, token));
      if (body === undefined) continue;
      for (const { offset, text } of bodyChunks(body)) {
        changes.push(this.db.prepare(`INSERT INTO conversation_parts (conversation_id, section, ordinal, chunk, body)
          SELECT ?, ?, ?, ?, ? WHERE ${guard}`)
          .bind(id, section, Number(ordinal), offset, text, id, this.owner, token));
      }
    }
    changes.push(this.db.prepare(`UPDATE accounts SET history_version = history_version + 1 WHERE id = ? AND ${guard}`)
      .bind(this.owner, id, this.owner, token));
    this.queries += 1;
    const [result] = await this.db.batch(changes);
    if (!result.meta.changes) throw new ApiError(409, "operation_interrupted", "操作已停止或超时。");
    this.parts = next;
    this.lastVerifiedAt = now;
    conversation.revision++;
    conversation.updatedAt = now;
    conversation.busy = !finished;
  }

  async active(id: string, renewLease = false) {
    const now = Date.now();
    const lease = this.lease ?? null;
    const guard = "WHERE owner = ? AND id = ? AND active_run = ? AND lease_until > ?";
    this.queries += 1;
    const row = await this.db.prepare(`SELECT lease_until FROM conversations ${guard}`)
      .bind(this.owner, id, lease, now).first<{ lease_until: number }>();
    if (!row) throw new ApiError(409, "operation_interrupted", "操作已停止或超时。");
    this.lastVerifiedAt = now;
    if (renewLease && row.lease_until - now <= leaseMs / 2) {
      const renewedAt = Date.now();
      this.queries += 1;
      const result = await this.db.prepare(`UPDATE conversations SET lease_until = MAX(lease_until, ?) ${guard}`)
        .bind(renewedAt + leaseMs, this.owner, id, lease, renewedAt).run();
      if (!result.meta.changes) throw new ApiError(409, "operation_interrupted", "操作已停止或超时。");
      this.lastVerifiedAt = renewedAt;
    }
  }

  async rename(id: unknown, title: string) {
    const conversation = await this.load(id);
    await this.mutate(conversation, this.db.prepare(`UPDATE conversations SET title = ?, updated_at = ?, revision = revision + 1
      WHERE id = ? AND owner = ? AND revision = ? AND (active_run IS NULL OR lease_until <= ?)`)
      .bind(title, Date.now(), conversation.id, this.owner, conversation.revision, Date.now()));
    const row = await this.db.prepare(`SELECT ${columns} FROM conversations WHERE id = ? AND owner = ?`)
      .bind(conversation.id, this.owner).first<Row>();
    // mutate 与重查之间对话可能被并发删除，此时不能再假定行存在。
    if (!row) throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    return summary(this.row = row);
  }

  async delete(id: unknown) {
    if (typeof id !== "string" || !id || id.length > 64) throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    const results = await this.db.batch([
      // Reserve the initial operation ID so a delayed first request cannot recreate a deleted chat.
      this.db.prepare(`INSERT OR IGNORE INTO operations (owner, id, conversation_id)
        SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM conversations WHERE id = ? AND owner != ?)`)
        .bind(this.owner, id, id, id, this.owner),
      this.db.prepare("DELETE FROM atlas_folder_items WHERE owner = ? AND conversation_id = ?").bind(this.owner, id),
      this.db.prepare("DELETE FROM atlas_placements WHERE owner = ? AND conversation_id = ?").bind(this.owner, id),
      this.db.prepare("DELETE FROM conversations WHERE id = ? AND owner = ?").bind(id, this.owner),
      this.db.prepare(`UPDATE accounts SET history_version = history_version + 1 WHERE id = ? AND
        (changes() > 0 OR EXISTS (SELECT 1 FROM operations WHERE owner = ? AND id = ? AND conversation_id = ?))`)
        .bind(this.owner, this.owner, id, id),
    ]);
    if (!results.at(-1)?.meta.changes) throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    if (results[1]?.meta.changes || results[2]?.meta.changes) {
      await this.db.batch([
        ...dissolveUndersizedAtlasFolders(this.db, this.owner, Date.now()),
        this.db.prepare("UPDATE accounts SET atlas_version = atlas_version + 1 WHERE id = ?").bind(this.owner),
      ]);
    }
  }

  private async mutate(conversation: Conversation, statement: Statement) {
    assertIdle(conversation);
    const [result] = await this.db.batch([statement,
      this.db.prepare("UPDATE accounts SET history_version = history_version + 1 WHERE id = ? AND changes() > 0").bind(this.owner),
    ]);
    if (!result.meta.changes) throw new ApiError(409, "conversation_busy", "这条探索刚有更新，请刷新后重试。");
  }

  private async releaseLease(id: string, runId: string, leaseUntil: 0 | 1, recordStop = false) {
    const now = Date.now();
    const [result] = await this.db.batch([
      this.db.prepare(`UPDATE conversations SET lease_until = ?, revision = revision + 1, updated_at = ?
        WHERE owner = ? AND id = ? AND active_run = ? AND lease_until > ?`)
        .bind(leaseUntil, now, this.owner, id, runId, now),
      this.db.prepare("UPDATE accounts SET history_version = history_version + 1 WHERE id = ? AND changes() > 0").bind(this.owner),
      ...(recordStop ? [this.db.prepare(`INSERT INTO conversation_parts (conversation_id, section, ordinal, chunk, body)
        SELECT ?, ?, 0, 0, ? WHERE changes() > 0`).bind(id, "replay-stop-" + runId, String(now))] : []),
    ]);
    return Boolean(result.meta.changes);
  }

  async stop(id: unknown, runId: string, recordStop = false) {
    if (typeof id !== "string") throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    return this.releaseLease(id, runId, 0, recordStop);
  }

  async interrupt(id: string, runId: string) {
    this.queries += 1;
    return this.releaseLease(id, runId, 1);
  }

  async stopHandoff(conversation: Conversation, runId: string) {
    const { id, revision, history, busy } = conversation;
    const events = history.at(-1)?.events;
    const handoff = events?.at(-1);
    if (busy || !events || handoff?.type !== "run.handoff" || handoff.runId !== runId) return;

    // 交接已释放租约。使用刚读取的 revision 串行化停止与下一棒的 claim。
    const now = Date.now();
    const token = crypto.randomUUID();
    const guard = "EXISTS (SELECT 1 FROM conversations WHERE id = ? AND owner = ? AND commit_id = ?)";
    const stopped: ProbeEvent = { type: "run.stopped", elapsedMs: handoff.elapsedMs };
    await this.db.batch([
      this.db.prepare(`UPDATE conversations SET revision = revision + 1, updated_at = ?, commit_id = ?
        WHERE id = ? AND owner = ? AND revision = ? AND active_run IS NULL`)
        .bind(now, token, id, this.owner, revision),
      this.db.prepare(`INSERT INTO conversation_parts (conversation_id, section, ordinal, chunk, body)
        SELECT ?, ?, ?, 0, ? WHERE ${guard}`)
        .bind(id, "event-" + (history.length - 1), events.length, this.serializeEvent(stopped), id, this.owner, token),
      this.db.prepare(`INSERT INTO conversation_parts (conversation_id, section, ordinal, chunk, body)
        SELECT ?, ?, 0, 0, ? WHERE ${guard}`).bind(id, "replay-stop-" + runId, String(now), id, this.owner, token),
      this.db.prepare(`UPDATE accounts SET history_version = history_version + 1 WHERE id = ? AND ${guard}`)
        .bind(this.owner, id, this.owner, token),
    ]);
  }
}
