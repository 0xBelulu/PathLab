import {
  conversationDetail, deleteConversation, findConversation, listConversations, summarize,
} from "@/lib/server/agent/conversations";
import { errorResponse, json, readJson, requiredText } from "@/lib/server/http";
import { requireSession } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const id = new URL(request.url).searchParams.get("id");
    if (id === null) return json({ conversations: listConversations(session) });
    return json({ conversation: conversationDetail(findConversation(session, id)) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireSession();
    const { id, title } = await readJson(request);
    const conversation = findConversation(session, id);
    conversation.title = requiredText(title, 100, "研究标题");
    conversation.updatedAt = Date.now();
    return json({ conversation: summarize(conversation) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await requireSession();
    const { id } = await readJson(request);
    deleteConversation(findConversation(session, id));
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
