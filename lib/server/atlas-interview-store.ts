import { randomUUID } from "node:crypto";
import { interviewAnswerTimeoutMs, type InterviewPhase, type InterviewRecommendation, type InterviewSnapshot, type InterviewTurn } from "@/lib/atlas-interview";
import type { Database } from "./environment";
import { ApiError } from "./http";

type InterviewRow = { revision: number; rounds: number; phase: InterviewPhase | "feedback" | "revision" | "accepted"; recommendations: string };
type TurnRow = { revision: number; body: string };
type InterviewProgress = Pick<InterviewSnapshot, "rounds" | "phase" | "recommendations">;

const initialProgress: InterviewProgress = { rounds: 0, phase: "interview", recommendations: [] };

function emptyInterview(revision = 0): InterviewSnapshot {
  return { ...initialProgress, revision, turns: [] };
}

function advanceInterview(state: InterviewProgress, turn: InterviewTurn): InterviewProgress {
  const recommendations = turn.work?.recommendations;
  return {
    phase: recommendations?.length ? "recommended" : state.phase,
    rounds: state.rounds + Number(state.phase === "interview" && turn.action === "answer"),
    recommendations: recommendations ?? state.recommendations,
  };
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
    const [interview, turns] = await this.db.batch([
      this.db.prepare(`SELECT revision, rounds, phase, recommendations FROM atlas_interviews WHERE owner = ?`).bind(this.owner),
      this.db.prepare(`SELECT revision, body FROM atlas_interview_turns WHERE owner = ? ORDER BY revision`).bind(this.owner),
    ]);
    const row = interview.results[0] as InterviewRow | undefined;
    const rows = turns.results as TurnRow[];
    const snapshot: InterviewSnapshot = row ? {
      revision: row.revision, rounds: row.rounds, phase: row.phase === "interview" ? "interview" : "recommended",
      recommendations: JSON.parse(row.recommendations) as InterviewRecommendation[],
      turns: rows.map(({ body }) => restoreInterviewReply(body)),
    } : emptyInterview();
    return { snapshot, rows };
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

  async save(previous: InterviewSnapshot, token: string, turn: InterviewTurn): Promise<InterviewSnapshot> {
    const revision = previous.revision + 1;
    const next = advanceInterview(previous, turn);
    const [inserted] = await this.db.batch([
      this.db.prepare(`INSERT INTO atlas_interview_turns (owner, revision, operation_id, body)
        SELECT owner, ?, ?, ? FROM atlas_interviews WHERE owner = ? AND revision = ? AND claim_token = ?`)
        .bind(revision, turn.id, JSON.stringify(turn), this.owner, previous.revision, token),
      this.db.prepare(`UPDATE atlas_interviews SET revision = ?, rounds = ?, phase = ?, recommendations = ?, claim_token = NULL, claim_until = 0
        WHERE owner = ? AND revision = ? AND claim_token = ?`)
        .bind(revision, next.rounds, next.phase, JSON.stringify(next.recommendations), this.owner, previous.revision, token),
    ]);
    if (!inserted.meta.changes) throw interviewChanged();
    return { ...next, revision, turns: [...previous.turns, turn] };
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
    const progress = turns.reduce(advanceInterview, initialProgress);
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
    return { ...progress, revision: revision + 1, turns };
  }

  async reset(revision: number) {
    // 保留递增的版本号，让重置之前已经发出的请求无法重新写回记录。
    const [, , updated] = await this.db.batch([
      this.db.prepare(`INSERT OR IGNORE INTO atlas_interviews (owner) VALUES (?)`).bind(this.owner),
      this.db.prepare(`DELETE FROM atlas_interview_turns WHERE owner = ? AND EXISTS
        (SELECT 1 FROM atlas_interviews WHERE owner = ? AND revision = ?)`).bind(this.owner, this.owner, revision),
      this.db.prepare(`UPDATE atlas_interviews SET revision = revision + 1, rounds = 0, phase = 'interview',
        recommendations = '[]', claim_token = NULL, claim_until = 0 WHERE owner = ? AND revision = ?`).bind(this.owner, revision),
    ]);
    if (!updated.meta.changes) throw interviewChanged();
    return emptyInterview(revision + 1);
  }
}
