import { ConversationStore } from "../agent/conversation-store";
import { serverEnvironment } from "../environment";
import { ApiError, guard, json, readJson, requiredText } from "../http";
import { requireSession } from "../session";

async function store(request: Request) {
  return new ConversationStore(serverEnvironment().DB, await requireSession(request));
}

export function GET(request: Request) {
  return guard(async () => {
    const history = await store(request);
    const params = new URL(request.url).searchParams;
    const id = params.get("id");
    if (id !== null && params.get("replay") === "1") return json(await history.replay(id, params.get("branchId") ?? undefined));
    if (id !== null && params.get("preview") === "1") return json({ conversation: await history.preview(id) });
    if (id !== null && params.get("status") === "1") return json({ conversation: await history.status(id) });
    return id === null ? json(await history.list()) : json({ conversation: await history.detail(id) });
  });
}

export function PATCH(request: Request) {
  return guard(async () => {
    const history = await store(request);
    const { id, title } = await readJson(request);
    return json({ conversation: await history.rename(id, requiredText(title, 100, "研究标题")) });
  });
}

export function DELETE(request: Request) {
  return guard(async () => {
    const history = await store(request);
    const { id } = await readJson(request);
    await history.delete(id);
    return json({ ok: true });
  });
}

export function POST(request: Request) {
  return guard(async () => {
    const history = await store(request);
    const { id, targetTurnIndex, revision, branchId } = await readJson(request);
    if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
      throw new ApiError(400, branchId === undefined ? "invalid_revert" : "invalid_revision", "请提供有效的探索版本。");
    }
    if (branchId !== undefined) {
      return json({ conversation: await history.switchBranch(requiredText(id, 64, "探索 ID"), requiredText(branchId, 64, "分支 ID"), revision) });
    }
    if (typeof targetTurnIndex !== "number" || !Number.isSafeInteger(targetTurnIndex) || targetTurnIndex < 0) {
      throw new ApiError(400, "invalid_revert", "请提供有效的撤回轮次和探索版本。");
    }
    return json(await history.revert(requiredText(id, 64, "探索 ID"), targetTurnIndex, revision));
  });
}
