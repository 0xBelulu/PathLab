import { randomUUID } from "node:crypto";
import { advanceInterview, interviewAnswerTimeoutMs, interviewProgress, type InterviewPhase, type InterviewRecommendation,
  type InterviewSnapshot, type InterviewTurn } from "@/lib/atlas-interview";
import { turnBranchNavigation } from "@/lib/turn-branches";
import type { Database } from "./environment";
import { ApiError } from "./http";

type InterviewRow = { revision: number; rounds: number; phase: InterviewPhase | "feedback" | "revision" | "accepted";
  recommendations: string; branch_id: string };
type TurnRow = { revision: number; operation_id: string; body: string };
type BranchRow = { id: string; title: string | null; keys: string };
type Claim = [owner: string, revision: number, token: string];
const hasClaim = "EXISTS (SELECT 1 FROM atlas_interviews WHERE owner = ? AND revision = ? AND claim_token = ?)";

function emptyInterview(revision = 0): InterviewSnapshot {
  return { ...interviewProgress([]), revision, turns: [] };
}

function restoreInterviewReply(body: string): InterviewTurn {
  const turn = JSON.parse(body) as InterviewTurn;
  // 旧的自动确认提示随推荐保存。保留对话与回执，只省略这段固定提示。
  const text = turn.work?.recommendations?.length
    ? turn.reply.text.replace(/(?:这次)?符合你的预期吗？$/u, "")
    : turn.work?.recommendationUnchanged ? turn.reply.text.replace(/你想再具体说说要调整哪一点吗？$/u, "")
      : turn.reply.text;
  return text === turn.reply.text ? turn : { ...turn, reply: { ...turn.reply, text } };
}

export function interviewChanged() {
  return new ApiError(409, "interview_changed", "采访已在别处更新，请查看最新记录后再试。");
}

export class AtlasInterviewStore {
  constructor(private readonly db: Database, private readonly owner: string) {}

  private async read() {
    const [interview, turns, archives] = await this.db.batch([
      this.db.prepare(`SELECT revision, rounds, phase, recommendations, branch_id FROM atlas_interviews WHERE owner = ?`).bind(this.owner),
      this.db.prepare(`SELECT revision, operation_id, body FROM atlas_interview_turns WHERE owner = ? ORDER BY revision`).bind(this.owner),
      this.db.prepare(`SELECT b.id,
        (SELECT json_group_array(key) FROM (
          SELECT revision || ':' || operation_id AS key FROM atlas_interview_branch_turns
          WHERE owner = b.owner AND branch_id = b.id ORDER BY revision)) AS keys,
        (SELECT substr(json_extract(body, '$.answer'), 1, 80) FROM atlas_interview_branch_turns
          WHERE owner = b.owner AND branch_id = b.id ORDER BY revision DESC LIMIT 1) AS title
        FROM atlas_interview_branches b WHERE b.owner = ? ORDER BY b.viewed_at DESC, b.id`).bind(this.owner),
    ]);
    const row = interview.results[0] as InterviewRow | undefined;
    const rows = turns.results as TurnRow[];
    const branches = archives.results as BranchRow[];
    const navigation = row && (branches.length || row.branch_id !== "original") ? turnBranchNavigation(row.branch_id,
      rows.map(({ revision, operation_id }) => `${revision}:${operation_id}`),
      branches.map(({ id, title, keys }) => ({ id, title: title || "采访开场", keys: JSON.parse(keys) as string[] }))) : undefined;
    const snapshot: InterviewSnapshot = row ? {
      revision: row.revision, rounds: row.rounds, phase: row.phase === "interview" ? "interview" : "recommended",
      recommendations: JSON.parse(row.recommendations) as InterviewRecommendation[],
      turns: rows.map(({ body }) => restoreInterviewReply(body)), ...navigation,
    } : emptyInterview();
    return { snapshot, rows, branches };
  }

  async snapshot(): Promise<InterviewSnapshot> {
    return (await this.read()).snapshot;
  }

  async claim(revision: number) {
    const token = randomUUID();
    const now = Date.now();
    const { meta } = await this.db.prepare(`INSERT INTO atlas_interviews (owner, claim_token, claim_until) VALUES (?, ?, ?)
      ON CONFLICT(owner) DO UPDATE SET claim_token = excluded.claim_token, claim_until = excluded.claim_until
      WHERE atlas_interviews.revision = ? AND atlas_interviews.claim_until <= ?`)
      .bind(this.owner, token, now + interviewAnswerTimeoutMs + 5_000, revision, now).run();
    if (meta.changes) return token;
    return this.changeConflict(revision);
  }

  private async changeConflict(revision: number): Promise<never> {
    const row = await this.db.prepare(`SELECT revision FROM atlas_interviews WHERE owner = ?`)
      .bind(this.owner).first<Pick<InterviewRow, "revision">>();
    if (row?.revision !== revision) throw interviewChanged();
    throw new ApiError(409, "interview_busy", "小山正在处理上一条回答，请稍后再试。");
  }

  private archiveCurrent(claim: Claim) {
    const [owner] = claim;
    return [
      this.db.prepare(`INSERT INTO atlas_interview_branches (owner, id, viewed_at)
        SELECT owner, branch_id, ? FROM atlas_interviews WHERE owner = ? AND revision = ? AND claim_token = ?`)
        .bind(Date.now(), ...claim),
      this.db.prepare(`INSERT INTO atlas_interview_branch_turns (owner, branch_id, revision, operation_id, body)
        SELECT t.owner, i.branch_id, t.revision, t.operation_id, t.body FROM atlas_interview_turns t
        JOIN atlas_interviews i ON t.owner = i.owner WHERE t.owner = ? AND ${hasClaim}`).bind(owner, ...claim),
    ];
  }

  async save(previous: InterviewSnapshot, token: string, turn: InterviewTurn, editIndex?: number): Promise<InterviewSnapshot> {
    const revision = previous.revision + 1;
    const claim: Claim = [this.owner, previous.revision, token];
    const editing = editIndex !== undefined;
    const next = advanceInterview(editing ? interviewProgress(previous.turns.slice(0, editIndex)) : previous, turn);
    const changes = editing ? [...this.archiveCurrent(claim),
      this.db.prepare(`DELETE FROM atlas_interview_turns WHERE owner = ? AND revision >=
        (SELECT revision FROM atlas_interview_turns WHERE owner = ? AND operation_id = ?) AND ${hasClaim}`)
        .bind(this.owner, this.owner, previous.turns[editIndex].id, ...claim),
    ] : [];
    const results = await this.db.batch([
      ...changes,
      this.db.prepare(`INSERT INTO atlas_interview_turns (owner, revision, operation_id, body)
        SELECT owner, ?, ?, ? FROM atlas_interviews WHERE owner = ? AND revision = ? AND claim_token = ?`)
        .bind(revision, turn.id, JSON.stringify(turn), ...claim),
      this.db.prepare(`UPDATE atlas_interviews SET revision = ?, rounds = ?, phase = ?, recommendations = ?, branch_id = ?,
        claim_token = NULL, claim_until = 0
        WHERE owner = ? AND revision = ? AND claim_token = ?`)
        .bind(revision, next.rounds, next.phase, JSON.stringify(next.recommendations),
          editing ? randomUUID() : previous.branchId ?? "original", ...claim),
    ]);
    if (!results.at(-1)?.meta.changes) throw interviewChanged();
    return this.snapshot();
  }

  async release(token: string) {
    await this.db.prepare(`UPDATE atlas_interviews SET claim_token = NULL, claim_until = 0 WHERE owner = ? AND claim_token = ?`)
      .bind(this.owner, token).run();
  }

  async revert(revision: number, targetTurnId: string): Promise<InterviewSnapshot> {
    const { snapshot, rows } = await this.read();
    if (snapshot.revision !== revision) throw interviewChanged();
    const index = snapshot.turns.findIndex(({ id }) => id === targetTurnId);
    if (index < 0) throw new ApiError(404, "interview_turn_missing", "找不到要撤回的这一轮。");
    const turns = snapshot.turns.slice(0, index);
    const progress = interviewProgress(turns);
    const cutoff = rows[index].revision;
    const now = Date.now();
    const [deleted, updated] = await this.db.batch([
      this.db.prepare(`DELETE FROM atlas_interview_turns WHERE owner = ? AND revision >= ? AND EXISTS
        (SELECT 1 FROM atlas_interviews WHERE owner = ? AND revision = ? AND claim_until <= ?)`)
        .bind(this.owner, cutoff, this.owner, revision, now),
      this.db.prepare(`UPDATE atlas_interviews SET revision = revision + 1, rounds = ?, phase = ?, recommendations = ?,
        claim_token = NULL, claim_until = 0 WHERE owner = ? AND revision = ? AND claim_until <= ?`)
        .bind(progress.rounds, progress.phase, JSON.stringify(progress.recommendations), this.owner, revision, now),
    ]);
    if (!updated.meta.changes) return this.changeConflict(revision);
    if (!deleted.meta.changes) throw interviewChanged();
    return this.snapshot();
  }

  async switchBranch(revision: number, branchId: string): Promise<InterviewSnapshot> {
    const { snapshot, branches } = await this.read();
    if (snapshot.revision !== revision) throw interviewChanged();
    if ((snapshot.branchId ?? "original") === branchId) return snapshot;
    if (!branches.some(({ id }) => id === branchId)) throw new ApiError(404, "interview_branch_missing", "找不到这个消息版本。");
    const token = await this.claim(revision);
    const claim: Claim = [this.owner, revision, token];
    try {
      const { results } = await this.db.prepare(`SELECT body FROM atlas_interview_branch_turns
        WHERE owner = ? AND branch_id = ? ORDER BY revision`).bind(this.owner, branchId).all<Pick<TurnRow, "body">>();
      const progress = interviewProgress(results.map(({ body }) => restoreInterviewReply(body)));
      const changes = await this.db.batch([
        ...this.archiveCurrent(claim),
        this.db.prepare(`DELETE FROM atlas_interview_turns WHERE owner = ? AND ${hasClaim}`).bind(this.owner, ...claim),
        this.db.prepare(`INSERT INTO atlas_interview_turns (owner, revision, operation_id, body)
          SELECT owner, revision, operation_id, body FROM atlas_interview_branch_turns
          WHERE owner = ? AND branch_id = ? AND ${hasClaim}`).bind(this.owner, branchId, ...claim),
        this.db.prepare(`DELETE FROM atlas_interview_branches WHERE owner = ? AND id = ? AND ${hasClaim}`)
          .bind(this.owner, branchId, ...claim),
        this.db.prepare(`UPDATE atlas_interviews SET revision = revision + 1, branch_id = ?, rounds = ?, phase = ?, recommendations = ?,
          claim_token = NULL, claim_until = 0 WHERE owner = ? AND revision = ? AND claim_token = ?`)
          .bind(branchId, progress.rounds, progress.phase, JSON.stringify(progress.recommendations), ...claim),
      ]);
      if (!changes.at(-1)?.meta.changes) throw interviewChanged();
      return this.snapshot();
    } catch (error) {
      await this.release(token).catch((failure) => console.error("interview claim release failed", failure));
      throw error;
    }
  }

  async reset(revision: number) {
    // 保留递增的版本号，让重置之前已经发出的请求无法重新写回记录。
    const changes = await this.db.batch([
      this.db.prepare(`INSERT OR IGNORE INTO atlas_interviews (owner) VALUES (?)`).bind(this.owner),
      this.db.prepare(`DELETE FROM atlas_interview_turns WHERE owner = ? AND EXISTS
        (SELECT 1 FROM atlas_interviews WHERE owner = ? AND revision = ?)`).bind(this.owner, this.owner, revision),
      this.db.prepare(`DELETE FROM atlas_interview_branches WHERE owner = ? AND EXISTS
        (SELECT 1 FROM atlas_interviews WHERE owner = ? AND revision = ?)`).bind(this.owner, this.owner, revision),
      this.db.prepare(`UPDATE atlas_interviews SET revision = revision + 1, branch_id = 'original', rounds = 0, phase = 'interview',
        recommendations = '[]', claim_token = NULL, claim_until = 0 WHERE owner = ? AND revision = ?`).bind(this.owner, revision),
    ]);
    if (!changes.at(-1)?.meta.changes) throw interviewChanged();
    return emptyInterview(revision + 1);
  }
}
