import { randomUUID } from "node:crypto";
import type { ProbeDiagnostic } from "@/lib/account";
import { environment, serverEnvironment } from "./environment";

export type DiagnosticInput = {
  source: "server" | "client";
  code: string;
  message: string;
  owner?: string;
  conversationId?: string;
  runId?: string;
  httpStatus?: number;
  elapsedMs?: number;
  sinceLastMs?: number;
  d1Queries?: number;
  rayId?: string;
};

function clip(value: string | undefined, max: number) {
  return value ? value.replace(/\s+/g, " ").trim().slice(0, max) : null;
}

function intOrNull(value: number | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null;
}

export async function recordDiagnostic(entry: DiagnosticInput) {
  const db = environment.getStore()?.DB;
  if (!db) return;
  try {
    await db.prepare(`INSERT INTO probe_diagnostics
      (id, created_at, source, code, message, owner, conversation_id, run_id, http_status, elapsed_ms, since_last_ms, d1_queries, ray_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(
        randomUUID(),
        Date.now(),
        entry.source,
        clip(entry.code, 64) ?? "unknown",
        clip(entry.message, 240) ?? "",
        clip(entry.owner, 64),
        clip(entry.conversationId, 64),
        clip(entry.runId, 64),
        intOrNull(entry.httpStatus),
        intOrNull(entry.elapsedMs),
        intOrNull(entry.sinceLastMs),
        intOrNull(entry.d1Queries),
        clip(entry.rayId, 64),
      ).run();
    // Bound table growth on Free tier without a separate scheduled worker.
    if (Math.random() < 0.05) {
      await db.prepare(`DELETE FROM probe_diagnostics WHERE id NOT IN (
        SELECT id FROM probe_diagnostics ORDER BY created_at DESC LIMIT 200
      )`).run();
    }
  } catch (error) {
    console.error("could not record probe diagnostic", entry.code, error);
  }
}

export async function recentDiagnostics(limit = 50): Promise<ProbeDiagnostic[]> {
  const { DB } = serverEnvironment();
  const { results } = await DB.prepare(`SELECT d.id, d.created_at AS createdAt, d.source, d.code, d.message,
      d.owner, a.username, a.name AS accountName, d.conversation_id AS conversationId, d.run_id AS runId,
      d.http_status AS httpStatus, d.elapsed_ms AS elapsedMs, d.since_last_ms AS sinceLastMs,
      d.d1_queries AS d1Queries, d.ray_id AS rayId
    FROM probe_diagnostics d
    LEFT JOIN accounts a ON a.id = d.owner
    ORDER BY d.created_at DESC
    LIMIT ?`).bind(limit).all<ProbeDiagnostic>();
  return results;
}
