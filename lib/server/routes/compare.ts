import { ConversationStore } from "../agent/conversation-store";
import { serverEnvironment } from "../environment";
import { snapshot } from "@/lib/server/agent/simulation";
import { compareExperience, requireSimulation } from "@/lib/server/agent/simulation-jobs";
import { errorResponse, json, readJson, requiredText } from "@/lib/server/http";
import { llmSettings } from "@/lib/server/llm";
import { selectedReasoning } from "@/lib/server/llm-profiles";
import { requireSession } from "@/lib/server/session";

export async function POST(request: Request) {
  try {
    const session = await requireSession(request);
    const input = await readJson(request);
    const store = new ConversationStore(serverEnvironment().DB, session);
    const conversation = await store.load(input.conversationId);
    const settings = llmSettings(input.modelId ?? conversation.modelSelection?.modelId);
    const nodeId = requiredText(input.nodeId, 64, "节点 ID");
    const experienceId = requiredText(input.experienceId, 64, "经历 ID");
    request.signal.throwIfAborted();
    const operationId = input.operationId === undefined ? crypto.randomUUID() : requiredText(input.operationId, 64, "操作 ID");
    await store.claim(conversation, operationId);
    try {
      await compareExperience(conversation, nodeId, experienceId, settings, selectedReasoning(settings.profile, input.reasoningLevel),
        () => store.active(conversation.id));
    } finally {
      await store.save(conversation, conversation.run, true);
    }
    return json({ simulation: snapshot(requireSimulation(conversation)) });
  } catch (error) {
    return errorResponse(error);
  }
}
