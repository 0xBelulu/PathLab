import { ConversationStore } from "../agent/conversation-store";
import { serverEnvironment } from "../environment";
import { errorResponse, json, readJson, requiredText } from "../http";
import { requireSession } from "../session";

async function store(request: Request) {
  return new ConversationStore(serverEnvironment().DB, await requireSession(request));
}

export async function GET(request: Request) {
  try {
    const history = await store(request);
    const id = new URL(request.url).searchParams.get("id");
    return id === null ? json(await history.list()) : json({ conversation: await history.detail(id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const history = await store(request);
    const { id, title } = await readJson(request);
    return json({ conversation: await history.rename(id, requiredText(title, 100, "研究标题")) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const history = await store(request);
    const { id } = await readJson(request);
    await history.delete(id);
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
