import { consultationTimeoutMs, type ConsultationArchive, type ConsultationBranchHead,
  type ConsultationRecording, type ConsultationTarget } from "@/lib/consultation";
import type { Database } from "./environment";
import { ApiError } from "./http";

const scope = "conversation_id = ? AND branch_id = ? AND card_id = ?";
const active = "EXISTS (SELECT 1 FROM conversations WHERE id = ? AND owner = ? AND branch_id = ?)";
const currentBranch = `SELECT session_branch_id, head_id, position FROM consultation_branches
  WHERE ${scope} ORDER BY position DESC LIMIT 1`;
const pageSize = 8;
type ArchivedRow = { seq: number; body: string };
type RequestRow = { request_hash: string; body: string | null };
type Operation = Pick<ConsultationRecording, "id" | "sessionBranchId" | "previousId" | "submittedAt">;

const changed = () => new ApiError(409, "consultation_context_changed", "原探索已更新，请重新打开这段经历。");

export class ConsultationStore {
  private key: [string, string, string];
  private context: [string, string, string];

  constructor(private db: Database, owner: string, target: ConsultationTarget) {
    this.key = [target.conversationId, target.branchId, target.cardId];
    this.context = [target.conversationId, owner, target.branchId];
  }

  async archive(before: number): Promise<ConsultationArchive> {
    const page = this.db.prepare(`SELECT seq, body FROM consultation_turns
      WHERE ${scope} AND ${active} AND body IS NOT NULL AND seq < ? ORDER BY seq DESC LIMIT ?`)
      .bind(...this.key, ...this.context, before, pageSize + 1);
    const [records, branches] = before === Number.MAX_SAFE_INTEGER ? await this.db.batch([
      page,
      this.db.prepare(`SELECT session_branch_id AS id, head_id AS headId FROM consultation_branches
        WHERE ${scope} AND ${active} ORDER BY position DESC`).bind(...this.key, ...this.context),
    ]) : [await page.all()];
    const results = records.results as ArchivedRow[];
    const rows = results.slice(0, pageSize).reverse();
    return {
      turns: rows.map(({ body }) => JSON.parse(body) as ConsultationRecording),
      ...(branches && { branches: branches.results as ConsultationBranchHead[] }),
      ...(results.length > pageSize && { nextBefore: rows[0].seq }),
    };
  }

  async claim(operation: Operation, requestHash: string, expected?: ConsultationBranchHead) {
    const { id, sessionBranchId, previousId, submittedAt } = operation;
    const now = Date.now();
    const until = now + consultationTimeoutMs;
    const claimed = await this.db.prepare(`WITH current AS (${currentBranch})
      INSERT INTO consultation_turns
      (conversation_id, branch_id, card_id, operation_id, session_branch_id, previous_id, submitted_at, request_hash, claim_until)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${active} AND (? IS NULL OR EXISTS (SELECT 1 FROM consultation_turns
        WHERE ${scope} AND operation_id = ? AND body IS NOT NULL))
      AND (? IS NULL OR (COALESCE((SELECT session_branch_id FROM current), 'original') = ?
        AND (SELECT head_id FROM current) IS ?))
      AND NOT EXISTS (SELECT 1 FROM consultation_turns WHERE ${scope} AND body IS NULL AND operation_id <> ? AND claim_until > ?)
      ON CONFLICT(conversation_id, branch_id, card_id, operation_id) DO UPDATE
        SET claim_until = excluded.claim_until, submitted_at = excluded.submitted_at
        WHERE consultation_turns.body IS NULL AND consultation_turns.claim_until <= ?
          AND consultation_turns.request_hash = excluded.request_hash
      RETURNING claim_until`)
      .bind(...this.key, ...this.key, id, sessionBranchId, previousId, submittedAt, requestHash, until, ...this.context,
        previousId, ...this.key, previousId, expected?.id ?? null, expected?.id ?? null, expected?.headId ?? null,
        ...this.key, id, now, now).first<{ claim_until: number }>();
    if (claimed) return { until: claimed.claim_until };
    const row = await this.db.prepare(`SELECT request_hash, body FROM consultation_turns
      WHERE ${scope} AND operation_id = ? AND ${active}`).bind(...this.key, id, ...this.context).first<RequestRow>();
    if (!row) throw changed();
    if (row.request_hash !== requestHash) throw new ApiError(409, "consultation_operation_changed", "本次请教内容已变化，请重新发送。");
    if (row.body) return { recording: JSON.parse(row.body) as ConsultationRecording };
    throw new ApiError(409, "consultation_running", "这条请教正在处理，请稍后再试。");
  }

  async move(expected: ConsultationBranchHead, branchId: string, turnId?: string) {
    const path = turnId === undefined ? "" : `, turns AS (
      SELECT operation_id, previous_id FROM consultation_turns WHERE ${scope} AND body IS NOT NULL
    ), current_turns(operation_id, previous_id) AS (
      SELECT operation_id, previous_id FROM turns WHERE operation_id = (SELECT head_id FROM current)
      UNION ALL
      SELECT turns.operation_id, turns.previous_id FROM turns JOIN current_turns ON turns.operation_id = current_turns.previous_id
    )`;
    const move = turnId === undefined ? "" : ", head_id = (SELECT previous_id FROM current_turns WHERE operation_id = ?)";
    const turnExists = turnId === undefined ? "" : "AND EXISTS (SELECT 1 FROM current_turns WHERE operation_id = ?)";
    const result = await this.db.prepare(`WITH RECURSIVE current AS (${currentBranch})${path}
      UPDATE consultation_branches SET position = (SELECT position FROM current) + 1${move}
      WHERE ${scope} AND session_branch_id = ? AND ${active}
        AND (SELECT session_branch_id FROM current) = ? AND (SELECT head_id FROM current) IS ?
        AND NOT EXISTS (SELECT 1 FROM consultation_turns WHERE ${scope} AND body IS NULL AND claim_until > ?)
        ${turnExists}
      RETURNING session_branch_id AS id, head_id AS headId`)
      .bind(...this.key, ...(turnId === undefined ? [] : [...this.key, turnId]), ...this.key, branchId, ...this.context,
        expected.id, expected.headId, ...this.key, Date.now(), ...(turnId === undefined ? [] : [turnId]))
      .first<ConsultationBranchHead>();
    if (!result) throw changed();
    return result;
  }

  async save(recording: ConsultationRecording, claim: number) {
    const saved = await this.db.prepare(`UPDATE consultation_turns SET body = ?, claim_until = 0
      WHERE ${scope} AND operation_id = ? AND claim_until = ? AND body IS NULL AND ${active} RETURNING operation_id`)
      .bind(JSON.stringify(recording), ...this.key, recording.id, claim, ...this.context).first();
    if (!saved) throw changed();
  }

  async release(id: string, claim: number) {
    await this.db.prepare(`DELETE FROM consultation_turns WHERE ${scope} AND operation_id = ? AND claim_until = ? AND body IS NULL`)
      .bind(...this.key, id, claim).run();
  }
}
