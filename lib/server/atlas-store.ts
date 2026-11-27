import {
  fallbackUnpackPlacements,
  type AtlasChange, type AtlasFolder, type AtlasOffset, type AtlasPlacement, type AtlasSnapshot,
} from "@/lib/atlas";
import type { Database, Statement } from "./environment";
import { ApiError } from "./http";

type FolderRow = {
  id: string;
  title: string;
  anchorSlot: number;
  offsetX: number;
  offsetY: number;
  updatedAt: number;
};

type FolderItemRow = {
  folderId: string;
  conversationId: string;
};

type PlacementRow = {
  conversationId: string;
  anchorSlot: number;
  offsetX: number;
  offsetY: number;
  updatedAt: number;
};

export function dissolveUndersizedAtlasFolders(db: Database, owner: string, updatedAt: number): Statement[] {
  return [
    db.prepare(`INSERT INTO atlas_placements (owner, conversation_id, anchor_slot, offset_x, offset_y, updated_at)
      SELECT f.owner, i.conversation_id, f.anchor_slot, f.offset_x, f.offset_y, ?
      FROM atlas_folders AS f
      JOIN atlas_folder_items AS i ON i.owner = f.owner AND i.folder_id = f.id
      WHERE f.owner = ?
        AND (SELECT COUNT(*) FROM atlas_folder_items AS c WHERE c.owner = f.owner AND c.folder_id = f.id) = 1
      ON CONFLICT (owner, conversation_id) DO UPDATE SET
        anchor_slot = excluded.anchor_slot,
        offset_x = excluded.offset_x,
        offset_y = excluded.offset_y,
        updated_at = excluded.updated_at`).bind(updatedAt, owner),
    db.prepare(`DELETE FROM atlas_folders WHERE owner = ?
      AND (SELECT COUNT(*) FROM atlas_folder_items AS c WHERE c.owner = atlas_folders.owner AND c.folder_id = atlas_folders.id) < 2`)
      .bind(owner),
  ];
}

export class AtlasStore {
  constructor(private db: Database, private owner: string) {}

  private async accountVersion() {
    const row = await this.db.prepare("SELECT atlas_version FROM accounts WHERE id = ?")
      .bind(this.owner).first<{ atlas_version: number }>();
    return row?.atlas_version ?? 0;
  }

  private async existingAtlasIds(ids: readonly string[]) {
    if (!ids.length) return new Set<string>();
    const { results } = await this.db.prepare(`SELECT id FROM conversations
      WHERE owner = ? AND atlas_slot IS NOT NULL AND id IN (SELECT value FROM json_each(?))`)
      .bind(this.owner, JSON.stringify(ids)).all<{ id: string }>();
    return new Set(results.map(({ id }) => id));
  }

  private async requireAtlasPlace(conversationId: string) {
    const row = await this.db.prepare("SELECT id FROM conversations WHERE owner = ? AND id = ? AND atlas_slot IS NOT NULL")
      .bind(this.owner, conversationId).first<{ id: string }>();
    if (!row) throw new ApiError(404, "atlas_source_missing", "找不到这条探索在地图上的位置。");
  }

  private upsertPlacement(conversationId: string, anchorSlot: number, offset: AtlasOffset, updatedAt: number) {
    return this.db.prepare(`INSERT INTO atlas_placements (owner, conversation_id, anchor_slot, offset_x, offset_y, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (owner, conversation_id) DO UPDATE SET
        anchor_slot = excluded.anchor_slot,
        offset_x = excluded.offset_x,
        offset_y = excluded.offset_y,
        updated_at = excluded.updated_at
      WHERE atlas_placements.updated_at <= excluded.updated_at`)
      .bind(this.owner, conversationId, anchorSlot, offset.x, offset.y, updatedAt);
  }

  async snapshot(): Promise<AtlasSnapshot> {
    const [account, folderRows, itemRows, placementRows] = await this.db.batch([
      this.db.prepare("SELECT atlas_version FROM accounts WHERE id = ?").bind(this.owner),
      this.db.prepare(`SELECT id, title, anchor_slot AS anchorSlot, offset_x AS offsetX, offset_y AS offsetY,
        updated_at AS updatedAt FROM atlas_folders WHERE owner = ? ORDER BY updated_at ASC, id ASC`).bind(this.owner),
      this.db.prepare(`SELECT i.folder_id AS folderId, i.conversation_id AS conversationId
        FROM atlas_folder_items AS i
        JOIN conversations AS c ON c.owner = i.owner AND c.id = i.conversation_id
        WHERE i.owner = ? AND c.atlas_slot IS NOT NULL
        ORDER BY i.folder_id, i.position, i.conversation_id`).bind(this.owner),
      this.db.prepare(`SELECT p.conversation_id AS conversationId, p.anchor_slot AS anchorSlot,
        p.offset_x AS offsetX, p.offset_y AS offsetY, p.updated_at AS updatedAt
        FROM atlas_placements AS p
        JOIN conversations AS c ON c.owner = p.owner AND c.id = p.conversation_id
        WHERE p.owner = ? AND c.atlas_slot IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM atlas_folder_items AS i WHERE i.owner = p.owner AND i.conversation_id = p.conversation_id)
        ORDER BY p.conversation_id`).bind(this.owner),
    ]);

    const version = (account.results[0] as { atlas_version: number } | undefined)?.atlas_version ?? 0;
    const membersByFolder = new Map<string, string[]>();
    for (const row of itemRows.results as FolderItemRow[]) {
      const list = membersByFolder.get(row.folderId);
      if (list) list.push(row.conversationId);
      else membersByFolder.set(row.folderId, [row.conversationId]);
    }

    const placements: AtlasPlacement[] = (placementRows.results as PlacementRow[]).map((row) => ({
      conversationId: row.conversationId,
      anchorSlot: row.anchorSlot,
      offset: { x: row.offsetX, y: row.offsetY },
      updatedAt: row.updatedAt,
    }));
    const placementIds = new Set(placements.map(({ conversationId }) => conversationId));
    const folders: AtlasFolder[] = [];

    for (const row of folderRows.results as FolderRow[]) {
      const items = membersByFolder.get(row.id) ?? [];
      if (items.length >= 2) {
        folders.push({
          id: row.id,
          title: row.title,
          anchorSlot: row.anchorSlot,
          offset: { x: row.offsetX, y: row.offsetY },
          items,
          updatedAt: row.updatedAt,
        });
      } else if (items.length === 1 && !placementIds.has(items[0])) {
        placements.push({
          conversationId: items[0],
          anchorSlot: row.anchorSlot,
          offset: { x: row.offsetX, y: row.offsetY },
          updatedAt: row.updatedAt,
        });
      }
    }

    return { version, folders, placements };
  }

  async apply(change: AtlasChange): Promise<{ ok: true; version: number }> {
    if (change.action === "movePlace") {
      await this.requireAtlasPlace(change.conversationId);
      const inFolder = await this.db.prepare("SELECT folder_id FROM atlas_folder_items WHERE owner = ? AND conversation_id = ?")
        .bind(this.owner, change.conversationId).first<{ folder_id: string }>();
      if (!inFolder) {
        const [upsert] = await this.db.batch([
          this.upsertPlacement(change.conversationId, change.anchorSlot, change.offset, change.updatedAt),
          this.db.prepare("UPDATE accounts SET atlas_version = atlas_version + 1 WHERE id = ? AND changes() > 0").bind(this.owner),
        ]);
        void upsert;
      }
      return { ok: true, version: await this.accountVersion() };
    }

    if (change.action === "moveFolder") {
      const folder = await this.db.prepare("SELECT id FROM atlas_folders WHERE owner = ? AND id = ?")
        .bind(this.owner, change.folderId).first<{ id: string }>();
      if (!folder) throw new ApiError(404, "atlas_folder_missing", "这个文件夹已不在地图上。");
      await this.db.batch([
        this.db.prepare(`UPDATE atlas_folders SET anchor_slot = ?, offset_x = ?, offset_y = ?, updated_at = ?
          WHERE owner = ? AND id = ? AND updated_at <= ?`)
          .bind(change.anchorSlot, change.offset.x, change.offset.y, change.updatedAt, this.owner, change.folderId, change.updatedAt),
        this.db.prepare("UPDATE accounts SET atlas_version = atlas_version + 1 WHERE id = ? AND changes() > 0").bind(this.owner),
      ]);
      return { ok: true, version: await this.accountVersion() };
    }

    if (change.action === "renameFolder") {
      const folder = await this.db.prepare("SELECT id FROM atlas_folders WHERE owner = ? AND id = ?")
        .bind(this.owner, change.folderId).first<{ id: string }>();
      if (!folder) throw new ApiError(404, "atlas_folder_missing", "这个文件夹已不在地图上。");
      await this.db.batch([
        this.db.prepare(`UPDATE atlas_folders SET title = ?, updated_at = ?
          WHERE owner = ? AND id = ? AND updated_at <= ?`)
          .bind(change.title, change.updatedAt, this.owner, change.folderId, change.updatedAt),
        this.db.prepare("UPDATE accounts SET atlas_version = atlas_version + 1 WHERE id = ? AND changes() > 0").bind(this.owner),
      ]);
      return { ok: true, version: await this.accountVersion() };
    }

    if (change.action === "createFolder") {
      const { folder } = change;
      const existingFolder = await this.db.prepare("SELECT id FROM atlas_folders WHERE owner = ? AND id = ?")
        .bind(this.owner, folder.id).first<{ id: string }>();
      if (existingFolder) return { ok: true, version: await this.accountVersion() };
      const uniqueItems = [...new Set(folder.items)];
      const existing = await this.existingAtlasIds(uniqueItems);
      if (existing.size !== uniqueItems.length || uniqueItems.length < 2) {
        throw new ApiError(404, "atlas_source_missing", "部分探索记录已不可用，无法创建文件夹。");
      }
      const itemsJson = JSON.stringify(uniqueItems);
      await this.db.batch([
        this.db.prepare(`DELETE FROM atlas_folder_items WHERE owner = ? AND conversation_id IN (SELECT value FROM json_each(?))`)
          .bind(this.owner, itemsJson),
        ...dissolveUndersizedAtlasFolders(this.db, this.owner, folder.updatedAt),
        this.db.prepare(`DELETE FROM atlas_placements WHERE owner = ? AND conversation_id IN (SELECT value FROM json_each(?))`)
          .bind(this.owner, itemsJson),
        this.db.prepare(`INSERT INTO atlas_folders (owner, id, title, anchor_slot, offset_x, offset_y, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(
          this.owner, folder.id, folder.title, folder.anchorSlot, folder.offset.x, folder.offset.y, folder.updatedAt,
        ),
        ...uniqueItems.map((conversationId, position) => this.db.prepare(`
          INSERT INTO atlas_folder_items (owner, conversation_id, folder_id, position) VALUES (?, ?, ?, ?)`)
          .bind(this.owner, conversationId, folder.id, position)),
        this.db.prepare("UPDATE accounts SET atlas_version = atlas_version + 1 WHERE id = ?").bind(this.owner),
      ]);
      return { ok: true, version: await this.accountVersion() };
    }

    if (change.action === "addToFolder") {
      await this.requireAtlasPlace(change.conversationId);
      const folder = await this.db.prepare("SELECT id FROM atlas_folders WHERE owner = ? AND id = ?")
        .bind(this.owner, change.folderId).first<{ id: string }>();
      if (!folder) throw new ApiError(404, "atlas_folder_missing", "目标文件夹已不存在。");
      const current = await this.db.prepare("SELECT folder_id FROM atlas_folder_items WHERE owner = ? AND conversation_id = ?")
        .bind(this.owner, change.conversationId).first<{ folder_id: string }>();
      if (current?.folder_id === change.folderId) return { ok: true, version: await this.accountVersion() };
      await this.db.batch([
        this.db.prepare("DELETE FROM atlas_folder_items WHERE owner = ? AND conversation_id = ?").bind(this.owner, change.conversationId),
        ...dissolveUndersizedAtlasFolders(this.db, this.owner, change.updatedAt),
        this.db.prepare("DELETE FROM atlas_placements WHERE owner = ? AND conversation_id = ?").bind(this.owner, change.conversationId),
        this.db.prepare(`INSERT INTO atlas_folder_items (owner, conversation_id, folder_id, position)
          SELECT ?, ?, ?, COALESCE(MAX(position), -1) + 1 FROM atlas_folder_items WHERE owner = ? AND folder_id = ?`)
          .bind(this.owner, change.conversationId, change.folderId, this.owner, change.folderId),
        this.db.prepare("UPDATE atlas_folders SET updated_at = MAX(updated_at, ?) WHERE owner = ? AND id = ?")
          .bind(change.updatedAt, this.owner, change.folderId),
        this.db.prepare("UPDATE accounts SET atlas_version = atlas_version + 1 WHERE id = ?").bind(this.owner),
      ]);
      return { ok: true, version: await this.accountVersion() };
    }

    if (change.action === "removeFromFolder") {
      await this.requireAtlasPlace(change.conversationId);
      const membership = await this.db.prepare("SELECT folder_id FROM atlas_folder_items WHERE owner = ? AND conversation_id = ?")
        .bind(this.owner, change.conversationId).first<{ folder_id: string }>();
      if (membership?.folder_id !== change.folderId) {
        const retried = await this.db.prepare("SELECT updated_at FROM atlas_placements WHERE owner = ? AND conversation_id = ?")
          .bind(this.owner, change.conversationId).first<{ updated_at: number }>();
        if (!membership && retried && retried.updated_at >= change.updatedAt) {
          return { ok: true, version: await this.accountVersion() };
        }
        throw new ApiError(404, "atlas_folder_missing", "这条探索已不在该文件夹中。");
      }
      await this.db.batch([
        this.db.prepare("DELETE FROM atlas_folder_items WHERE owner = ? AND conversation_id = ? AND folder_id = ?")
          .bind(this.owner, change.conversationId, change.folderId),
        this.upsertPlacement(change.conversationId, change.placement.anchorSlot, change.placement.offset, change.updatedAt),
        ...dissolveUndersizedAtlasFolders(this.db, this.owner, change.updatedAt),
        this.db.prepare("UPDATE accounts SET atlas_version = atlas_version + 1 WHERE id = ?").bind(this.owner),
      ]);
      return { ok: true, version: await this.accountVersion() };
    }

    // dissolveFolder
    const folder = await this.db.prepare(`SELECT id, anchor_slot AS anchorSlot, offset_x AS offsetX, offset_y AS offsetY
      FROM atlas_folders WHERE owner = ? AND id = ?`).bind(this.owner, change.folderId)
      .first<Pick<FolderRow, "id" | "anchorSlot" | "offsetX" | "offsetY">>();
    if (!folder) {
      const explicitIds = change.placements.map(({ conversationId }) => conversationId);
      if (explicitIds.length) {
        const { results } = await this.db.prepare(`SELECT conversation_id AS conversationId, updated_at AS updatedAt
          FROM atlas_placements WHERE owner = ? AND conversation_id IN (SELECT value FROM json_each(?))`)
          .bind(this.owner, JSON.stringify(explicitIds)).all<{ conversationId: string; updatedAt: number }>();
        if (results.length && results.every(({ updatedAt }) => updatedAt >= change.updatedAt)) {
          return { ok: true, version: await this.accountVersion() };
        }
      }
      throw new ApiError(404, "atlas_folder_missing", "这个文件夹已不在地图上。");
    }
    const { results: members } = await this.db.prepare(`SELECT i.conversation_id AS conversationId
      FROM atlas_folder_items AS i
      JOIN conversations AS c ON c.owner = i.owner AND c.id = i.conversation_id
      WHERE i.owner = ? AND i.folder_id = ? AND c.atlas_slot IS NOT NULL
      ORDER BY i.position, i.conversation_id`).bind(this.owner, change.folderId).all<{ conversationId: string }>();
    const explicit = new Map(change.placements.map((item) => [item.conversationId, item]));
    const fallbacks = new Map(fallbackUnpackPlacements({
      anchorSlot: folder.anchorSlot,
      offset: { x: folder.offsetX, y: folder.offsetY },
      items: members.map(({ conversationId }) => conversationId),
    }).map((item) => [item.conversationId, item]));
    await this.db.batch([
      ...members.map(({ conversationId }) => {
        const point = explicit.get(conversationId) ?? fallbacks.get(conversationId)!;
        return this.upsertPlacement(conversationId, point.anchorSlot, point.offset, change.updatedAt);
      }),
      this.db.prepare("DELETE FROM atlas_folder_items WHERE owner = ? AND folder_id = ?").bind(this.owner, change.folderId),
      this.db.prepare("DELETE FROM atlas_folders WHERE owner = ? AND id = ?").bind(this.owner, change.folderId),
      this.db.prepare("UPDATE accounts SET atlas_version = atlas_version + 1 WHERE id = ?").bind(this.owner),
    ]);
    return { ok: true, version: await this.accountVersion() };
  }
}
