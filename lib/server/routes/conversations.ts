import { ConversationStore } from "../agent/conversation-store";
import { serverEnvironment } from "../environment";
import { guard, json, readJson, requiredText } from "../http";
import { requireSession } from "../session";

async function store(request: Request) {
  return new ConversationStore(serverEnvironment().DB, await requireSession(request));
}

export function GET(request: Request) {
  return guard(async () => {
    const history = await store(request);
    const params = new URL(request.url).searchParams;
    const id = params.get("id");
    if (id !== null && params.get("replay") === "1") return json(await history.replay(id));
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
