import { errorResponse, json, readJson, requiredText } from "@/lib/server/http";
import { complete } from "@/lib/server/llm";
import { limit } from "@/lib/server/rate-limit";
import { requireSession } from "@/lib/server/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const { prompt, modelId } = await readJson(request);
    const content = requiredText(prompt, 1500, "提示词");
    limit(`llm:${session}`, 8, 60);
    limit("llm:all", 120, 3600);
    return json(await complete([{ role: "user", content }], modelId));
  } catch (error) {
    return errorResponse(error);
  }
}
