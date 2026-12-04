import { createHash, randomUUID } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { ApiError, asRecord } from "../http";
import { backupLimit } from "../routes/workspace-backup";
import { readRemote, type RemoteFetch } from "./providers";
import type { LocalDatabase } from "./sqlite";

const tables = ["conversations", "conversation_parts", "operations", "conversation_branches", "conversation_branch_parts",
  "atlas_interviews", "atlas_interview_turns", "atlas_interview_branches", "atlas_interview_branch_turns",
  "consultation_turns", "consultation_branches", "atlas_folders", "atlas_folder_items", "atlas_placements", "favorites", "person_visits"] as const;
const backupPath = "/api/workspace-backup";
const MAX_RESTORE_BYTES = 64 * 1024 * 1024;
const fields = (value: unknown) => typeof value === "string" || (typeof value === "number" && Number.isFinite(value)) || value === null;
const digest = (data: string) => createHash("sha256").update(data).digest("hex");
type Backup = { id: string; revision: number; updatedAt: number };

export function createWorkspaceSync(local: LocalDatabase, remote: RemoteFetch) {
  const id = local.get("workspace_id") ?? randomUUID();
  local.set("workspace_id", id);
  let busy = false;
  let error = "";
  let dirty = local.get("backup_pending") === "true";

  function change() {
    dirty = true;
    local.set("backup_pending", "true");
  }

  async function sync(owner: string) {
    if (!dirty || busy) return;
    busy = true;
    dirty = false;
    try {
      const data = gzipSync(JSON.stringify({ format: 1, owner, tables: Object.fromEntries(tables.map((table) => [
        table, local.sql.prepare(`SELECT * FROM ${table}${table === "consultation_turns" ? " WHERE body IS NOT NULL" : ""}`).all(),
      ])) })).toString("base64");
      if (data.length > backupLimit) throw new ApiError(413, "backup_large", "本机备份过大，记录仍保存在本机。");
      const fingerprint = digest(data);
      if (local.get("backup_digest") !== fingerprint) {
        const pendingDigest = local.get("backup_attempt_digest");
        let revision = Number(local.get("backup_revision") ?? "0");
        if (pendingDigest !== fingerprint) {
          revision++;
          local.transaction(() => {
            local.set("backup_revision", String(revision));
            local.set("backup_attempt_digest", fingerprint);
          });
        }
        await readRemote(await remote(backupPath, {
          method: "POST", body: JSON.stringify({ id, revision, data }), signal: AbortSignal.timeout(15_000),
        }));
        local.set("backup_digest", fingerprint);
        local.set("backup_at", String(Date.now()));
      }
      if (!dirty) local.set("backup_pending", "false");
      error = "";
    } catch (cause) {
      dirty = true;
      error = cause instanceof ApiError ? cause.message : "暂时无法上传，记录已保存在本机。";
    } finally { busy = false; }
  }

  async function list() {
    return (await readRemote<{ backups: Backup[] }>(await remote(backupPath, { signal: AbortSignal.timeout(8_000) }))).backups;
  }

  function empty() {
    return tables.every((table) => !local.sql.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get());
  }

  async function restore(owner: string, backupId: string) {
    if (!empty()) throw new ApiError(409, "workspace_has_data", "请在新的本机工作区恢复备份，现有记录已保留。");
    const snapshot = await readRemote<{ data: string; digest: string }>(await remote(`${backupPath}?id=${encodeURIComponent(backupId)}`, {
      signal: AbortSignal.timeout(20_000),
    }));
    if (typeof snapshot.data !== "string" || snapshot.data.length > backupLimit || digest(snapshot.data) !== snapshot.digest) {
      throw new ApiError(422, "backup_invalid", "备份内容不完整。");
    }
    try {
      const value = asRecord(JSON.parse(gunzipSync(Buffer.from(snapshot.data, "base64"), { maxOutputLength: MAX_RESTORE_BYTES }).toString("utf8")));
      const records = asRecord(value?.tables);
      if (value?.format !== 1 || value.owner !== owner || !records) throw new Error("Invalid backup");
      local.transaction(() => {
        if (!empty()) throw new ApiError(409, "workspace_has_data", "本机已有记录，请在新的工作区恢复备份。");
        for (const table of tables) {
          const rows = records[table];
          if (!Array.isArray(rows)) throw new Error("Invalid table");
          const columns = local.sql.prepare(`PRAGMA table_info(${table})`).all().map((column) => String(column.name));
          const insert = local.sql.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`);
          for (const item of rows) {
            const row = asRecord(item);
            if (!row || ("owner" in row && row.owner !== owner)) throw new Error("Invalid row");
            const values = columns.map((column) => row[column]);
            if (!values.every(fields)) throw new Error("Invalid fields");
            insert.run(...values as (string | number | null)[]);
          }
        }
        local.sql.prepare("UPDATE accounts SET history_version = history_version + 1 WHERE id = ?").run(owner);
        change();
      });
    } catch (cause) {
      if (cause instanceof ApiError) throw cause;
      throw new ApiError(422, "backup_invalid", "无法恢复这份备份，请检查本机工作台的版本。");
    }
  }

  return { change, sync, list, restore, empty, status: () => ({ pending: dirty || busy, error, lastSyncedAt: Number(local.get("backup_at") ?? "0") }) };
}
