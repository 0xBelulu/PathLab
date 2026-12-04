import { createHash, randomUUID } from "node:crypto";
import { bodyChunks } from "../agent/conversation-codec";
import { serverEnvironment } from "../environment";
import { ApiError, guard, json, readJson, requiredText } from "../http";
import { requireSession } from "../session";
import { limit } from "../rate-limit";

export const backupLimit = 8 * 1024 * 1024;

export function GET(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { DB } = serverEnvironment();
    const id = new URL(request.url).searchParams.get("id");
    if (id === null) {
      const { results } = await DB.prepare(`SELECT id, revision, updated_at AS updatedAt FROM local_workspace_backups
        WHERE owner = ? ORDER BY updated_at DESC`).bind(owner).all();
      return json({ backups: results });
    }
    const [metadata, parts] = await DB.batch([
      DB.prepare("SELECT id, revision, digest FROM local_workspace_backups WHERE owner = ? AND id = ?").bind(owner, id),
      DB.prepare("SELECT body FROM local_workspace_backup_parts WHERE owner = ? AND id = ? ORDER BY offset").bind(owner, id),
    ]);
    if (!metadata.results.length) throw new ApiError(404, "backup_missing", "找不到这份本机备份。");
    const data = (parts.results as { body: string }[]).map(({ body }) => body).join("");
    return json({ ...(metadata.results[0] as object), data });
  });
}

export function POST(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    limit(`workspace-backup:${owner}`, 8, 60);
    const input = await readJson(request, backupLimit + 1024);
    const id = requiredText(input.id, 36, "设备编号");
    const { revision, data } = input;
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) ||
        typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1 ||
        typeof data !== "string" || !data || data.length > backupLimit || !/^[A-Za-z0-9+/=]+$/.test(data)) {
      throw new ApiError(400, "invalid_backup", "本机备份格式无效。");
    }
    const { DB } = serverEnvironment();
    const digest = createHash("sha256").update(data).digest("hex");
    const commit = randomUUID();
    const guard = "EXISTS (SELECT 1 FROM local_workspace_backups WHERE owner = ? AND id = ? AND commit_id = ?)";
    const [result] = await DB.batch([
      DB.prepare(`INSERT INTO local_workspace_backups (owner, id, revision, updated_at, digest, commit_id)
        SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM local_workspace_backups WHERE owner = ? AND id = ?)
        OR (SELECT COUNT(*) FROM local_workspace_backups WHERE owner = ?) < 10
        ON CONFLICT(owner, id) DO UPDATE SET revision = excluded.revision, updated_at = excluded.updated_at,
          digest = excluded.digest, commit_id = excluded.commit_id WHERE excluded.revision > revision`)
        .bind(owner, id, revision, Date.now(), digest, commit, owner, id, owner),
      DB.prepare(`DELETE FROM local_workspace_backup_parts WHERE owner = ? AND id = ? AND ${guard}`)
        .bind(owner, id, owner, id, commit),
      ...[...bodyChunks(data)].map(({ offset, text }) => DB.prepare(`INSERT INTO local_workspace_backup_parts
        (owner, id, offset, body) SELECT ?, ?, ?, ? WHERE ${guard}`).bind(owner, id, offset, text, owner, id, commit)),
    ]);
    if (result.meta.changes) return json({ revision });
    const saved = await DB.prepare("SELECT revision, digest FROM local_workspace_backups WHERE owner = ? AND id = ?")
      .bind(owner, id).first<{ revision: number; digest: string }>();
    if (saved?.revision === revision && saved.digest === digest) return json({ revision });
    throw new ApiError(409, "backup_changed", "云端备份版本已变化，或设备备份数已达上限。本机记录已保留。");
  });
}
