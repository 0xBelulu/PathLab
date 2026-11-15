import { findConversation } from "@/lib/server/agent/conversations";
import { snapshot } from "@/lib/server/agent/simulation";
import { compareExperience, requireSimulation } from "@/lib/server/agent/simulation-jobs";
import { errorResponse, json, readJson, requiredText } from "@/lib/server/http";
import { llmSettings } from "@/lib/server/llm";
import { selectedReasoning } from "@/lib/server/llm-profiles";
import { requireSession } from "@/lib/server/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const input = await readJson(request);
    const conversation = findConversation(session, input.conversationId);
    const settings = llmSettings(input.modelId ?? conversation.modelSelection?.modelId);
    const nodeId = requiredText(input.nodeId, 64, "节点 ID");
    const experienceId = requiredText(input.experienceId, 64, "经历 ID");
    request.signal.throwIfAborted();
    await compareExperience(conversation, nodeId, experienceId, settings, selectedReasoning(settings.profile, input.reasoningLevel));
    return json({ simulation: snapshot(requireSimulation(conversation)) });
  } catch (error) {
    return errorResponse(error);
  }
}
