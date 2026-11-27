import {
  atlasFolderTitleLimit, atlasOffsetXLimit, atlasOffsetYLimit, atlasSlotLimit, atlasUuidPattern,
  type AtlasChange, type AtlasOffset,
} from "@/lib/atlas";
import { AtlasStore } from "../atlas-store";
import { serverEnvironment } from "../environment";
import { ApiError, asRecord, guard, json, readJson, requiredText } from "../http";
import { requireSession } from "../session";

const maxBatchMembers = 200;

function requireUuid(value: unknown, label = "文件夹编号") {
  if (typeof value !== "string" || !atlasUuidPattern.test(value)) {
    throw new ApiError(400, "invalid_input", `${label}无效。`);
  }
  return value;
}

function requireConversationId(value: unknown) {
  return requiredText(value, 64, "探索编号");
}

function requireSlot(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > atlasSlotLimit) {
    throw new ApiError(400, "invalid_input", "地图位置槽位无效。");
  }
  return value;
}

function requireTimestamp(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0 || value > 8_640_000_000_000_000) {
    throw new ApiError(400, "invalid_input", "更新时间无效。");
  }
  return value;
}

function requireOffset(value: unknown): AtlasOffset {
  const offset = asRecord(value);
  const x = offset?.x;
  const y = offset?.y;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y) ||
      Math.abs(x) > atlasOffsetXLimit || Math.abs(y) > atlasOffsetYLimit) {
    throw new ApiError(400, "invalid_input", "地图坐标偏移无效。");
  }
  return { x, y };
}

function parseChange(input: Record<string, unknown>): AtlasChange {
  const id = typeof input.id === "string" && input.id.trim() ? requiredText(input.id, 64, "操作编号") : "op";
  const action = input.action;

  if (action === "movePlace") {
    return {
      id,
      action,
      conversationId: requireConversationId(input.conversationId),
      anchorSlot: requireSlot(input.anchorSlot),
      offset: requireOffset(input.offset),
      updatedAt: requireTimestamp(input.updatedAt),
    };
  }
  if (action === "moveFolder") {
    return {
      id,
      action,
      folderId: requireUuid(input.folderId),
      anchorSlot: requireSlot(input.anchorSlot),
      offset: requireOffset(input.offset),
      updatedAt: requireTimestamp(input.updatedAt),
    };
  }
  if (action === "renameFolder") {
    return {
      id,
      action,
      folderId: requireUuid(input.folderId),
      title: requiredText(input.title, atlasFolderTitleLimit, "文件夹名称"),
      updatedAt: requireTimestamp(input.updatedAt),
    };
  }
  if (action === "createFolder") {
    const folder = asRecord(input.folder);
    if (!folder) throw new ApiError(400, "invalid_input", "文件夹信息不完整。");
    if (!Array.isArray(folder.items) || folder.items.length < 2 || folder.items.length > maxBatchMembers) {
      throw new ApiError(400, "invalid_input", "文件夹至少需要两条探索记录。");
    }
    const items = [...new Set(folder.items.map(requireConversationId))];
    if (items.length < 2) throw new ApiError(400, "invalid_input", "文件夹至少需要两条不同的探索记录。");
    return {
      id,
      action,
      folder: {
        id: requireUuid(folder.id),
        title: requiredText(folder.title, atlasFolderTitleLimit, "文件夹名称"),
        anchorSlot: requireSlot(folder.anchorSlot),
        offset: requireOffset(folder.offset),
        items,
        updatedAt: requireTimestamp(folder.updatedAt),
      },
    };
  }
  if (action === "addToFolder") {
    return {
      id,
      action,
      folderId: requireUuid(input.folderId),
      conversationId: requireConversationId(input.conversationId),
      updatedAt: requireTimestamp(input.updatedAt),
    };
  }
  if (action === "removeFromFolder") {
    const placement = asRecord(input.placement);
    if (!placement) throw new ApiError(400, "invalid_input", "移出位置信息不完整。");
    return {
      id,
      action,
      folderId: requireUuid(input.folderId),
      conversationId: requireConversationId(input.conversationId),
      placement: {
        anchorSlot: requireSlot(placement.anchorSlot),
        offset: requireOffset(placement.offset),
      },
      updatedAt: requireTimestamp(input.updatedAt),
    };
  }
  if (action === "dissolveFolder") {
    if (!Array.isArray(input.placements) || input.placements.length > maxBatchMembers) {
      throw new ApiError(400, "invalid_input", "拆散位置信息无效。");
    }
    const placements = input.placements.map((entry) => {
      const record = asRecord(entry);
      if (!record) throw new ApiError(400, "invalid_input", "拆散位置信息无效。");
      return {
        conversationId: requireConversationId(record.conversationId),
        anchorSlot: requireSlot(record.anchorSlot),
        offset: requireOffset(record.offset),
      };
    });
    return {
      id,
      action,
      folderId: requireUuid(input.folderId),
      placements,
      updatedAt: requireTimestamp(input.updatedAt),
    };
  }
  throw new ApiError(400, "invalid_input", "不支持的地图整理操作。");
}

function store(owner: string) {
  return new AtlasStore(serverEnvironment().DB, owner);
}

export function GET(request: Request) {
  return guard(async () => json(await store(await requireSession(request)).snapshot()));
}

export function POST(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const input = await readJson(request, 24_576);
    return json(await store(owner).apply(parseChange(input)));
  });
}
