import { newExplorationTitle } from "@/lib/experiences";
import type { ConversationSummary, ProbeEvent } from "@/lib/probe-events";
import type { ProbeReplay, RecordedProbe } from "@/lib/probe-replay";
import type { Database, Statement } from "../environment";
import { ApiError, asRecord } from "../http";
import { assertIdle, conversationDetail, type ActiveRun, type Conversation } from "./conversations";
import { newSimulation } from "./simulation";
import { withHistoricalModelCost } from "./model-cost";

type Row = {
  id: string; title: string; updated_at: number; revision: number;
  active_run: string | null; lease_until: number | null; waiting: number;
  has_replay?: number;
};
type Part = { section: string; ordinal: number; body: string };
type StoredSimulation = NonNullable<Conversation["simulation"]>;
type Entries<T> = T extends Map<infer K, infer V> ? [K, V][] : never;
type State = Pick<Conversation, "canvas" | "modelSelection" | "run" | "experiences"> & {
  sources: Entries<Conversation["sources"]>;
  simulation?: Pick<StoredSimulation, "seed" | "revision" | "noteVersion" | "traces" | "modelUsage"> & {
    nodes: Entries<StoredSimulation["nodes"]>;
    notes: Entries<StoredSimulation["notes"]>;
    comparisons: Entries<StoredSimulation["comparisons"]>;
  };
};

const leaseMs = 240_000;
const partSize = 64 * 1024;
const columns = "id, title, updated_at, revision, active_run, lease_until, waiting";

function* bodyChunks(body: string) {
  for (let offset = 0; offset < body.length;) {
    let end = Math.min(body.length, offset + partSize);
    // Do not split a UTF-16 surrogate pair across database values.
    if (end < body.length && /[\ud800-\udbff]/.test(body[end - 1])) end--;
    yield { offset, text: body.slice(offset, end) };
    offset = end;
  }
}

function serializeState(conversation: Conversation, waiting?: ActiveRun) {
  const { canvas, modelSelection, sources, simulation, experiences } = conversation;
  return JSON.stringify({
    canvas, modelSelection, sources: [...sources], run: waiting, ...(experiences && { experiences }),
    ...(simulation && { simulation: {
      seed: simulation.seed, revision: simulation.revision, noteVersion: simulation.noteVersion,
      traces: simulation.traces, nodes: [...simulation.nodes], notes: [...simulation.notes],
      comparisons: [...simulation.comparisons], modelUsage: simulation.modelUsage,
    } }),
  });
}

function running(row: Row) {
  return Boolean(row.active_run && row.lease_until && row.lease_until > Date.now());
}

function summary(row: Row): ConversationSummary {
  return {
    id: row.id, title: row.title || newExplorationTitle, updatedAt: row.updated_at, revision: row.revision,
    status: running(row) ? "running" : row.waiting ? "waiting" : "ready",
  };
}

function fixInterruptedHistory(conversation: Conversation, row: Row) {
  const events = conversation.history.at(-1)?.events;
  const waiting = conversation.run?.waiting;
  const previous = events?.at(-2);
  // Older failed answer submissions restored the already-answered question.
  if (!conversation.busy && waiting && events?.at(-1)?.type === "run.waiting" &&
    (previous?.type === "run.error" || previous?.type === "run.stopped") &&
    events.some((event) => event.type === "tool.finish" && event.id === waiting.pending.id && asRecord(event.output)?.answers)) {
    events.pop();
    conversation.run = undefined;
  }
  if (!row.active_run || conversation.busy) return;
  const simulation = conversation.simulation;
  if (simulation) {
    const error = { code: "run_interrupted", message: "操作已中断，可以重试。" };
    for (const [key, node] of simulation.nodes) {
      if (node.search === "searching") simulation.nodes.set(key, { ...node, search: "error", searchError: error.message });
    }
    simulation.traces = simulation.traces.map((trace) => trace.durationMs === undefined ? { ...trace, durationMs: 0, error } : trace);
  }
  const last = events?.at(-1);
  if (!events || !last || ["run.end", "run.error", "run.stopped", "run.waiting"].includes(last.type)) return;
  const interrupted = conversation.run?.waiting;
  if (interrupted?.answers && !events.some((event) => event.type === "tool.finish" && event.id === interrupted.pending.id)) {
    events.push({ type: "tool.finish", id: interrupted.pending.id, output: {
      questions: interrupted.pending.questions, answers: interrupted.answers, ...(interrupted.message && { message: interrupted.message }),
    }, durationMs: 0 });
  }
  const pending = interrupted && !interrupted.answers ? interrupted.pending : undefined;
  const event: ProbeEvent = pending ? { type: "run.waiting", ...pending }
    : row.lease_until === 0 ? { type: "run.stopped" }
      : { type: "run.error", error: { code: "run_interrupted", message: "操作已中断，可以重试。" } };
  events.push(event);
  if (!pending) conversation.run = undefined;
}

export class ConversationStore {
  private row?: Row;
  private parts = new Map<string, string>();
  private eventBodies = new WeakMap<ProbeEvent, string>();
  private lease?: string;

  constructor(private db: Database, private owner: string) {}

  async list() {
    const [account, records] = await this.db.batch([
      this.db.prepare("SELECT history_version FROM accounts WHERE id = ?").bind(this.owner),
      this.db.prepare(`SELECT ${columns} FROM conversations WHERE owner = ? ORDER BY updated_at DESC`).bind(this.owner),
    ]);
    return {
      version: (account.results[0] as { history_version: number }).history_version,
      conversations: (records.results as Row[]).map(summary),
    };
  }

  async load(id: unknown, includeReplayFlag = false): Promise<Conversation> {
    if (typeof id !== "string") throw new ApiError(404, "conversation_missing", "找不到这条研究记录。");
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
    if (!row) throw new ApiError(404, "conversation_missing", "找不到这条研究记录。");
    this.row = row;
    this.parts.clear();
    for (const { section, ordinal, body } of data.results as Part[]) {
      const key = `${section}:${ordinal}`;
      this.parts.set(key, (this.parts.get(key) ?? "") + body);
    }
    const state = this.parts.get("state:0");
    if (!state) throw new ApiError(409, "conversation_busy", "研究仍在初始化，请稍后再打开。");
    const saved = JSON.parse(state) as State;
    function readSeries<T>(parts: Map<string, string>, section: string, parse: (body: string) => T): T[] {
      const series: T[] = [];
      for (let i = 0; parts.has(`${section}:${i}`); i++) series.push(parse(parts.get(`${section}:${i}`)!));
      return series;
    }
    const { simulation, sources, ...rest } = saved;
    const conversation: Conversation = {
      ...rest, id, session: this.owner, title: row.title, updatedAt: row.updated_at,
      revision: row.revision, busy: running(row), sources: new Map(sources),
      history: readSeries(this.parts, "message", JSON.parse).map((message, index) => ({
        message,
        events: readSeries(this.parts, `event-${index}`, (body) => {
          const event = JSON.parse(body) as ProbeEvent;
          this.eventBodies.set(event, body);
          return event;
        }),
      })),
      turns: readSeries(this.parts, "turn", JSON.parse),
      ...(simulation && { simulation: {
        ...newSimulation(simulation.seed), ...simulation,
        nodes: new Map(simulation.nodes), notes: new Map(simulation.notes),
        comparisons: new Map(simulation.comparisons),
      } }),
    };
    fixInterruptedHistory(conversation, row);
    return conversation;
  }

  async detail(id: unknown) {
    const conversation = await this.load(id, true);
    return {
      ...conversationDetail(conversation, conversation.busy ? this.row?.active_run ?? undefined : undefined),
      ...(this.row?.has_replay && { hasReplay: true }),
    };
  }

  async replay(id: string): Promise<ProbeReplay> {
    const [metadata, data] = await this.db.batch([
      this.db.prepare("SELECT id FROM conversations WHERE owner = ? AND id = ?").bind(this.owner, id),
      this.db.prepare(`SELECT ordinal, section, body FROM conversation_parts
        WHERE conversation_id = (SELECT id FROM conversations WHERE owner = ? AND id = ?)
          AND section GLOB 'replay-*'
        ORDER BY ordinal, section, chunk`).bind(this.owner, id),
    ]);
    if (!metadata.results.length) throw new ApiError(404, "conversation_missing", "找不到这条研究记录。");
    const recordings = new Map<string, string>();
    const stops = new Map<string, number>();
    for (const { section, body } of data.results as Part[]) {
      if (section.startsWith("replay-run-")) recordings.set(section, (recordings.get(section) ?? "") + body);
      else stops.set(section.slice("replay-stop-".length), Number(body));
    }
    const runs = [...recordings.values()].map((body) => {
      const run = JSON.parse(body) as RecordedProbe;
      for (const frame of run.frames) {
        if (frame.type === "event") frame.event = withHistoricalModelCost(frame.event);
      }
      const stoppedAt = stops.get(run.runId);
      if (stoppedAt !== undefined) {
        const terminal = run.frames.length - 1;
        const at = Math.min(run.frames[terminal].at, Math.max(0, stoppedAt - run.startedAt));
        const next = run.frames.findIndex((frame) => frame.at > at);
        run.frames.splice(next < 0 ? terminal : next, 0, { type: "stop", at, runId: run.runId });
      }
      return run;
    });
    return { version: 1, runs };
  }

  async saveReplay(id: string, runId: string, order: number, body: string) {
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
    const results = await this.db.batch(statements);
    if (!results.at(-1)?.meta.changes) {
      const duplicate = await this.db.prepare("SELECT id FROM operations WHERE owner = ? AND id = ?")
        .bind(this.owner, operationId).first();
      throw duplicate ? new ApiError(409, "operation_duplicate", "这个请求已经提交，请查看探索记录。")
        : new ApiError(409, "conversation_busy", "这条研究刚有更新，请刷新后重试。");
    }
    if (seed) this.parts.set("state:0", seed);
    this.lease = lease;
    return lease;
  }

  async save(conversation: Conversation, waiting: ActiveRun | undefined, finished: boolean) {
    if (!this.lease) throw new ApiError(409, "operation_interrupted", "操作已停止或超时。");
    const { id, title, history, turns } = conversation;
    const next = new Map<string, string>();
    next.set("state:0", serializeState(conversation, waiting));
    history.forEach(({ message, events }, turnIndex) => {
      next.set(`message:${turnIndex}`, JSON.stringify(message));
      events.forEach((event, index) => {
        const body = this.eventBodies.get(event) ?? JSON.stringify(event);
        this.eventBodies.set(event, body);
        next.set(`event-${turnIndex}:${index}`, body);
      });
    });
    turns.forEach((turn, index) => next.set(`turn:${index}`, JSON.stringify(turn)));

    const token = crypto.randomUUID();
    const now = Date.now();
    const guard = "EXISTS (SELECT 1 FROM conversations WHERE id = ? AND owner = ? AND commit_id = ?)";
    const changes = [this.db.prepare(`UPDATE conversations SET revision = revision + 1,
      title = ?, updated_at = ?, waiting = ?, active_run = ?, lease_until = ?, commit_id = ?
      WHERE id = ? AND owner = ? AND active_run = ? AND lease_until > ?`)
      .bind(title, now, waiting?.waiting && !waiting.waiting.answers ? 1 : 0, finished ? null : this.lease, finished ? null : now + leaseMs,
        token, id, this.owner, this.lease, now)];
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
    const [result] = await this.db.batch(changes);
    if (!result.meta.changes) throw new ApiError(409, "operation_interrupted", "操作已停止或超时。");
    this.parts = next;
    conversation.revision++;
    conversation.updatedAt = now;
    conversation.busy = !finished;
  }

  async active(id: string, renewLease = false) {
    const now = Date.now();
    const lease = this.lease ?? null;
    const guard = "WHERE owner = ? AND id = ? AND active_run = ? AND lease_until > ?";
    const row = await this.db.prepare(`SELECT lease_until FROM conversations ${guard}`)
      .bind(this.owner, id, lease, now).first<{ lease_until: number }>();
    if (!row) throw new ApiError(409, "operation_interrupted", "操作已停止或超时。");
    if (renewLease && row.lease_until - now <= leaseMs / 2) {
      const renewedAt = Date.now();
      const result = await this.db.prepare(`UPDATE conversations SET lease_until = MAX(lease_until, ?) ${guard}`)
        .bind(renewedAt + leaseMs, this.owner, id, lease, renewedAt).run();
      if (!result.meta.changes) throw new ApiError(409, "operation_interrupted", "操作已停止或超时。");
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
    if (!row) throw new ApiError(404, "conversation_missing", "找不到这条研究记录。");
    return summary(this.row = row);
  }

  async delete(id: unknown) {
    if (typeof id !== "string" || !id || id.length > 64) throw new ApiError(404, "conversation_missing", "找不到这条研究记录。");
    const results = await this.db.batch([
      // Reserve the initial operation ID so a delayed first request cannot recreate a deleted chat.
      this.db.prepare(`INSERT OR IGNORE INTO operations (owner, id, conversation_id)
        SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM conversations WHERE id = ? AND owner != ?)`)
        .bind(this.owner, id, id, id, this.owner),
      this.db.prepare("DELETE FROM conversations WHERE id = ? AND owner = ?").bind(id, this.owner),
      this.db.prepare(`UPDATE accounts SET history_version = history_version + 1 WHERE id = ? AND
        (changes() > 0 OR EXISTS (SELECT 1 FROM operations WHERE owner = ? AND id = ? AND conversation_id = ?))`)
        .bind(this.owner, this.owner, id, id),
    ]);
    if (!results.at(-1)?.meta.changes) throw new ApiError(404, "conversation_missing", "找不到这条研究记录。");
  }

  private async mutate(conversation: Conversation, statement: Statement) {
    assertIdle(conversation);
    const [result] = await this.db.batch([statement,
      this.db.prepare("UPDATE accounts SET history_version = history_version + 1 WHERE id = ? AND changes() > 0").bind(this.owner),
    ]);
    if (!result.meta.changes) throw new ApiError(409, "conversation_busy", "这条研究刚有更新，请刷新后重试。");
  }

  async stop(id: unknown, runId: string, recordStop = false) {
    if (typeof id !== "string") throw new ApiError(404, "conversation_missing", "找不到这条研究记录。");
    const now = Date.now();
    const [result] = await this.db.batch([
      this.db.prepare(`UPDATE conversations SET lease_until = 0, revision = revision + 1, updated_at = ?
        WHERE owner = ? AND id = ? AND active_run = ? AND lease_until > ?`)
        .bind(now, this.owner, id, runId, now),
      this.db.prepare("UPDATE accounts SET history_version = history_version + 1 WHERE id = ? AND changes() > 0").bind(this.owner),
      ...(recordStop ? [this.db.prepare(`INSERT INTO conversation_parts (conversation_id, section, ordinal, chunk, body)
        SELECT ?, ?, 0, 0, ? WHERE changes() > 0`).bind(id, "replay-stop-" + runId, String(now))] : []),
    ]);
    return Boolean(result.meta.changes);
  }
}
