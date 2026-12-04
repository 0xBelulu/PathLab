import { newExplorationTitle } from "@/lib/experiences";
import type { ConversationPreview, ConversationRevert, ConversationStatus, ConversationSummary, ProbeEvent } from "@/lib/probe-events";
import type { ProbeReplay } from "@/lib/probe-replay";
import type { ResearchSource } from "@/lib/search-types";
import type { Database, Statement } from "../environment";
import { dissolveUndersizedAtlasFolders } from "../atlas-store";
import { ApiError } from "../http";
import { bodyChunks, deserializeConversation, readConversationState, serializeState, type Part, type Row } from "./conversation-codec";
import { branchNavigation, turnKeys, type BranchRow } from "./conversation-branches";
import { replayFromParts } from "./conversation-replay";
import { assertIdle, conversationDetail, type ActiveRun, type Conversation, type TurnSnapshot } from "./conversations";

type ListedRow = Row & { atlas_slot: number; original_question: string | null };

const leaseMs = 30_000;
const columns = "id, title, updated_at, revision, active_run, lease_until, waiting, branch_id, atlas_turn";
const committed = "EXISTS (SELECT 1 FROM conversations WHERE id = ? AND owner = ? AND commit_id = ?)";
const hasReplay = `EXISTS (SELECT 1 FROM conversation_parts WHERE conversation_id = conversations.id
  AND section GLOB 'replay-run-*') AS has_replay`;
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

function changed() {
  return new ApiError(409, "conversation_changed", "这条探索刚有更新，请同步后重试。");
}

const tailParts = `((section IN ('message', 'snapshot') AND ordinal >= ?)
  OR (section GLOB 'event-*' AND CAST(substr(section, 7) AS INTEGER) >= ?)
  OR (section = 'turn' AND ordinal >= ?)
  OR (section GLOB 'replay-run-*' AND ordinal > ?)
  OR section IN (SELECT value FROM json_each(?)))`;

type Fork = { branchId: string; keys: string[]; cut: [number, number, number, number, string] };

export class ConversationStore {
  private row?: Row;
  private parts = new Map<string, string>();
  private eventBodies = new WeakMap<ProbeEvent, string>();
  private sourceBodies = new WeakMap<ResearchSource, string>();
  private turnBodies = new WeakMap<Conversation["turns"][number], string>();
  private messageBodies: { value: string; body: string }[] = [];
  private stateBody?: Pick<Conversation, "experiences" | "modelSelection" | "revertedAtRevision"> & {
    canvasRevision: number; body: string;
  };
  private lease?: string;
  private branches: BranchRow[] = [];
  private fork?: Fork;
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

  private serializeState(conversation: Conversation) {
    const { experiences, modelSelection, revertedAtRevision } = conversation;
    const cached = this.stateBody;
    if (cached?.experiences === experiences && cached.canvasRevision === experiences.revision &&
        cached.modelSelection === modelSelection && cached.revertedAtRevision === revertedAtRevision) return cached.body;
    const body = serializeState(conversation);
    this.stateBody = { experiences, modelSelection, revertedAtRevision, canvasRevision: experiences.revision, body };
    return body;
  }

  async list() {
    this.queries += 1;
    const [account, records] = await this.db.batch([
      this.db.prepare("SELECT history_version FROM accounts WHERE id = ?").bind(this.owner),
      this.db.prepare(`SELECT ${columns}, atlas_slot,
        (
          SELECT json_extract(body, '$') FROM conversation_parts WHERE conversation_id = conversations.id
            AND section = 'message' AND ordinal = MAX(conversations.atlas_turn, 0) AND chunk = 0
        ) AS original_question
        FROM conversations WHERE owner = ? AND atlas_slot IS NOT NULL AND ${currentFilter}
        ORDER BY updated_at DESC`).bind(this.owner),
    ]);
    return {
      version: (account.results[0] as { history_version: number }).history_version,
      conversations: (records.results as ListedRow[]).map((row) => ({
        ...summary(row),
        atlas: { slot: row.atlas_slot, question: row.original_question ?? "" },
      })),
    };
  }

  async load(id: unknown, detail = false, snapshotIndex = -1): Promise<Conversation> {
    if (typeof id !== "string") throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    this.queries += 1;
    const [metadata, data, branches] = await this.db.batch([
      this.db.prepare(`SELECT ${columns}${detail ? `, ${hasReplay},
        (SELECT json_group_array(ordinal) FROM conversation_parts WHERE conversation_id = conversations.id
          AND section = 'snapshot' AND chunk = 0) AS snapshot_indices` : ""}
        FROM conversations WHERE owner = ? AND id = ?`).bind(this.owner, id),
      this.db.prepare(`SELECT section, ordinal, body FROM conversation_parts
        WHERE conversation_id = (SELECT id FROM conversations WHERE owner = ? AND id = ?)
          AND section NOT GLOB 'replay-*' AND (section != 'snapshot' OR ordinal = ?)
        ORDER BY section, ordinal, chunk`).bind(this.owner, id, snapshotIndex),
      ...(detail ? [this.db.prepare(`SELECT id, title, atlas_turn, active_run, lease_until, viewed_at, turn_keys
        FROM conversation_branches WHERE conversation_id = (SELECT id FROM conversations WHERE owner = ? AND id = ?)
        ORDER BY viewed_at DESC, id`).bind(this.owner, id)] : []),
    ]);
    const row = metadata.results[0] as Row | undefined;
    if (!row) throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    this.row = row;
    this.branches = (branches?.results ?? []) as BranchRow[];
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
      ...branchNavigation(conversation, this.branches),
      revertibleTurns: this.snapshotIndices(conversation.history.length),
      ...(this.row?.has_replay && { hasReplay: true }),
    };
  }

  private snapshotIndices(before: number) {
    return (JSON.parse(this.row?.snapshot_indices ?? "[]") as number[]).filter((index) => index < before);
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

  async replay(id: string, branchId?: string): Promise<ProbeReplay> {
    this.queries += 1;
    const [metadata, data] = await this.db.batch([
      this.db.prepare("SELECT branch_id FROM conversations WHERE owner = ? AND id = ?").bind(this.owner, id),
      this.db.prepare(`SELECT ordinal, section, body FROM conversation_parts
        WHERE conversation_id = (SELECT id FROM conversations WHERE owner = ? AND id = ?)
          AND section GLOB 'replay-*'
        ORDER BY ordinal, section, chunk`).bind(this.owner, id),
    ]);
    if (!metadata.results.length) throw new ApiError(404, "conversation_missing", "找不到这条探索记录。");
    if (branchId !== undefined && (metadata.results[0] as Row).branch_id !== branchId) throw changed();
    return replayFromParts(data.results as Part[]);
  }

  async saveReplay(id: string, runId: string, order: number, body: string, turnIndex: number) {
    // 回放可能在租约释放后才写入。用已归档的开场事件校验身份，防止同一序号重用后补写旧录制。
    const start = JSON.stringify({ type: "run.start", conversationId: id, runId }).slice(0, -1);
    this.queries += 1;
    const section = "replay-run-" + runId;
    const eventSection = "event-" + turnIndex;
    await this.db.batch([...bodyChunks(body)].flatMap(({ offset, text }) => [
      this.db.prepare(`INSERT OR IGNORE INTO conversation_parts (conversation_id, section, ordinal, chunk, body)
        SELECT id, ?, ?, ?, ? FROM conversations WHERE owner = ? AND id = ? AND EXISTS (
          SELECT 1 FROM conversation_parts WHERE conversation_id = conversations.id AND section = ?
            AND chunk = 0 AND instr(body, ?) = 1
        )`).bind(section, order, offset, text, this.owner, id, eventSection, start),
      this.db.prepare(`INSERT OR IGNORE INTO conversation_branch_parts (conversation_id, branch_id, section, ordinal, chunk, body)
        SELECT conversation_id, branch_id, ?, ?, ?, ? FROM conversation_branch_parts
        WHERE conversation_id = (SELECT id FROM conversations WHERE owner = ? AND id = ?)
          AND section = ? AND chunk = 0 AND instr(body, ?) = 1`).bind(section, order, offset, text, this.owner, id, eventSection, start),
    ]));
  }

  private archiveBranch(id: string, keys: string[], now: number, commit: [string, string, string]) {
    const { branch_id: branchId = "original", title, atlas_turn = 0, active_run, lease_until } = this.row!;
    return [
      this.db.prepare(`INSERT INTO conversation_branches (conversation_id, id, title, atlas_turn, active_run, lease_until, viewed_at, turn_keys)
        SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${committed}`)
        .bind(id, branchId, title, atlas_turn, active_run, lease_until, now, JSON.stringify(keys), ...commit),
      this.db.prepare(`INSERT INTO conversation_branch_parts (conversation_id, branch_id, section, ordinal, chunk, body)
        SELECT conversation_id, ?, section, ordinal, chunk, body FROM conversation_parts
        WHERE conversation_id = ? AND ${committed}`).bind(branchId, id, ...commit),
    ];
  }

  async switchBranch(id: string, branchId: string, revision: number) {
    const conversation = await this.load(id, true);
    if (conversation.branchId === branchId) return this.detail(id);
    assertIdle(conversation);
    if (conversation.revision !== revision) throw changed();
    const target = this.branches.find((branch) => branch.id === branchId);
    if (!target) throw new ApiError(404, "branch_missing", "找不到这个消息版本。");
    const now = Date.now();
    const token = crypto.randomUUID();
    const commit: [string, string, string] = [id, this.owner, token];
    this.queries += 1;
    const [result] = await this.db.batch([
      this.db.prepare(`UPDATE conversations SET branch_id = ?, title = ?, updated_at = ?, revision = revision + 1,
        commit_id = ?, atlas_turn = ?, active_run = ?, lease_until = ?, waiting = 0
        WHERE id = ? AND owner = ? AND revision = ? AND (active_run IS NULL OR lease_until <= ?)`)
        .bind(branchId, target.title, now, token, target.atlas_turn, target.active_run, target.lease_until, id, this.owner, revision, now),
      ...this.archiveBranch(id, turnKeys(conversation.history), now, commit),
      this.db.prepare(`DELETE FROM conversation_parts WHERE conversation_id = ? AND ${committed}`).bind(id, ...commit),
      this.db.prepare(`INSERT INTO conversation_parts (conversation_id, section, ordinal, chunk, body)
        SELECT conversation_id, section, ordinal, chunk, body FROM conversation_branch_parts
        WHERE conversation_id = ? AND branch_id = ? AND ${committed}`).bind(id, branchId, ...commit),
      this.db.prepare(`DELETE FROM conversation_branches WHERE conversation_id = ? AND id = ? AND ${committed}`).bind(id, branchId, ...commit),
      this.db.prepare(`UPDATE accounts SET history_version = history_version + 1 WHERE id = ? AND ${committed}`).bind(this.owner, ...commit),
    ]);
    if (!result.meta.changes) throw changed();
    const detail = await this.detail(id);
    if (detail.branchId !== branchId) throw changed();
    return detail;
  }

  private cutAt(conversation: Conversation, target: number) {
    const body = this.parts.get(`snapshot:${target}`);
    if (target >= conversation.history.length || !body) {
      throw new ApiError(409, "snapshot_missing", "这条消息缺少轮前画布快照。");
    }
    const snapshot = JSON.parse(body) as TurnSnapshot;
    const stopSections = conversation.history.slice(target).flatMap(({ events }) =>
      events.flatMap((event) => event.type === "run.start" ? ["replay-stop-" + event.runId] : []));
    const firstRemoved = conversation.turns.findIndex((turn, index) => (turn.historyIndex ?? index) >= target);
    const keepTurns = firstRemoved < 0 ? conversation.turns.length : firstRemoved;
    const cut: Fork["cut"] = [target, target, keepTurns, snapshot.revision, JSON.stringify(stopSections)];
    return { snapshot, keepTurns, cut };
  }

  forkAt(conversation: Conversation, target: number, revision: number, newBranchId: string, message: string) {
    assertIdle(conversation);
    if (conversation.revision !== revision) throw changed();
    const { snapshot, keepTurns, cut } = this.cutAt(conversation, target);
    if (snapshot.input.message === undefined) throw new ApiError(400, "invalid_edit", "请选择一条文字消息来编辑。");
    if (snapshot.input.message.trim() === message) throw new ApiError(400, "unchanged_message", "修改消息内容后再发送。");
    this.fork = { branchId: newBranchId, keys: turnKeys(conversation.history), cut };
    // 尾部统一在事务中移除，后续增量保存从共同前缀开始比较。
    for (const key of this.parts.keys()) {
      const [section, ordinal] = key.split(":");
      if ((section === "message" || section === "snapshot") && Number(ordinal) >= target ||
          section.startsWith("event-") && Number(section.slice(6)) >= target ||
          section === "turn" && Number(ordinal) >= keepTurns) this.parts.delete(key);
    }
    conversation.branchId = newBranchId;
    conversation.revertedAtRevision = undefined;
    conversation.title = snapshot.title;
    conversation.experiences = snapshot.experiences;
    conversation.history.length = target;
    conversation.turns.length = keepTurns;
    conversation.run = undefined;
    return snapshot.input.quotes;
  }

  async claim(conversation: Conversation, operationId: string, submitted = false, replacingRun?: string) {
    if (!replacingRun) assertIdle(conversation);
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
        WHERE id = ? AND owner = ? AND revision = ?
        AND ${replacingRun ? "active_run = ?" : "(active_run IS NULL OR lease_until <= ?)"}
        AND NOT EXISTS (SELECT 1 FROM operations WHERE owner = ? AND id = ?)`)
        .bind(lease, now + leaseMs, now, id, this.owner, revision, replacingRun ?? now, this.owner, operationId),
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

  async save(conversation: Conversation, finished: boolean, snapshotBody?: string) {
    if (!this.lease) throw new ApiError(409, "operation_interrupted", "操作已停止或超时。");
    const { id, title, history, turns, run, sources } = conversation;
    const next = new Map<string, string>();
    // 轮前状态在处理提交前序列化，与首条消息在同一次事务中落盘。
    const snapshotKey = `snapshot:${history.length - 1}`;
    if (snapshotBody !== undefined) next.set(snapshotKey, snapshotBody);
    next.set("state:0", this.serializeState(conversation));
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
    const guard = committed;
    const fork = this.fork;
    const changes = [this.db.prepare(`UPDATE conversations SET revision = revision + 1,
      title = ?, updated_at = ?, waiting = 0, active_run = ?, lease_until = ?, commit_id = ?
      ${fork ? ", branch_id = ?, atlas_turn = CASE WHEN atlas_turn >= ? THEN -1 ELSE atlas_turn END" : ""}
      WHERE id = ? AND owner = ? AND active_run = ? AND lease_until > ?`)
      .bind(title, now, finished ? null : this.lease, finished ? null : now + leaseMs, token,
        ...(fork ? [fork.branchId, fork.cut[0]] : []), id, this.owner, this.lease, now)];
    if (fork) {
      changes.push(...this.archiveBranch(id, fork.keys, now, [id, this.owner, token]),
        this.db.prepare(`DELETE FROM conversation_parts WHERE conversation_id = ? AND ${guard} AND ${tailParts}`)
          .bind(id, id, this.owner, token, ...fork.cut));
    }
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
    this.fork = undefined;
    next.delete(snapshotKey);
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

  async revert(id: string, target: number, revision: number): Promise<ConversationRevert> {
    const conversation = await this.load(id, true, target);
    assertIdle(conversation);
    if (conversation.revision !== revision) throw changed();
    const { snapshot, keepTurns, cut } = this.cutAt(conversation, target);
    const now = Date.now();
    const token = crypto.randomUUID();
    const guard = "EXISTS (SELECT 1 FROM conversations WHERE id = ? AND owner = ? AND commit_id = ?)";
    const commit = [id, this.owner, token] as const;
    const restored: Conversation = {
      ...conversation, title: snapshot.title, experiences: snapshot.experiences,
      revision: revision + 1, revertedAtRevision: revision + 1, updatedAt: now, run: undefined,
      history: conversation.history.slice(0, target), turns: conversation.turns.slice(0, keepTurns),
    };
    this.queries += 1;
    const [result, , , replay] = await this.db.batch([
      this.db.prepare(`UPDATE conversations SET title = ?, updated_at = ?, revision = revision + 1, commit_id = ?,
        active_run = NULL, lease_until = NULL, waiting = 0, atlas_turn = CASE WHEN atlas_turn >= ? THEN -1 ELSE atlas_turn END
        WHERE id = ? AND owner = ? AND revision = ? AND (active_run IS NULL OR lease_until <= ?)`)
        .bind(restored.title, now, token, target, id, this.owner, revision, now),
      // 每段录制的 ordinal 是开场事件落盘后的会话版本。同轮接力与后续轮次的版本均大于轮前版本。
      this.db.prepare(`DELETE FROM conversation_parts WHERE conversation_id = ? AND ${guard} AND (
        section IN ('state', 'run') OR ${tailParts}
      )`).bind(id, ...commit, ...cut),
      this.db.prepare(`UPDATE accounts SET history_version = history_version + 1 WHERE id = ? AND ${guard}`)
        .bind(this.owner, ...commit),
      // 回放标记与更新在同一事务读取，避免把并发新轮的录制带入返回值。
      this.db.prepare(`SELECT ${hasReplay} FROM conversations WHERE id = ? AND owner = ?`).bind(id, this.owner),
      ...[...bodyChunks(serializeState(restored))].map(({ offset, text }) => this.db.prepare(`
        INSERT INTO conversation_parts (conversation_id, section, ordinal, chunk, body)
        SELECT ?, 'state', 0, ?, ? WHERE ${guard}`).bind(id, offset, text, ...commit)),
    ]);
    if (!result.meta.changes) throw changed();
    return { conversation: { ...conversationDetail(restored), ...branchNavigation(restored, this.branches), revertibleTurns: this.snapshotIndices(target),
      ...((replay.results[0] as Pick<Row, "has_replay"> | undefined)?.has_replay && { hasReplay: true }) },
      input: snapshot.input };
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
