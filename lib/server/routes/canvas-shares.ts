import { createCanvasShare, listCanvasShares, missingCanvasShare, previewCanvasShare, readCanvasShare, revokeCanvasShare } from "../canvas-share-store";
import { serverEnvironment } from "../environment";
import { ApiError, guard, json, readJson, requiredText } from "../http";
import { requireSession } from "../session";

const shareToken = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function GET(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { DB } = serverEnvironment();
    const id = new URL(request.url).searchParams.get("conversationId");
    return id === null ? json({ shares: await listCanvasShares(DB, owner) })
      : json(await previewCanvasShare(DB, owner, requiredText(id, 64, "探索编号")));
  });
}

export function POST(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { conversationId, revision } = await readJson(request);
    if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
      throw new ApiError(400, "invalid_input", "请先预览要分享的画布。");
    }
    const share = await createCanvasShare(serverEnvironment().DB, owner, requiredText(conversationId, 64, "探索编号"), revision);
    return json({ share });
  });
}

export function DELETE(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    const { token } = await readJson(request);
    if (typeof token !== "string" || !shareToken.test(token)) throw missingCanvasShare();
    await revokeCanvasShare(serverEnvironment().DB, owner, token);
    return json({ ok: true });
  });
}

export async function publicCanvas(request: Request) {
  const response = await guard(async () => {
    const token = new URL(request.url).searchParams.get("token");
    if (!token || !shareToken.test(token)) throw missingCanvasShare();
    return json(await readCanvasShare(serverEnvironment().DB, token));
  });
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}
