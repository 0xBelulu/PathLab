import { searchLimits } from "@/lib/search-types";
import { ApiError, guard, json, readJson, requiredText } from "@/lib/server/http";
import { limit } from "@/lib/server/rate-limit";
import { requireAccount } from "@/lib/server/session";
import { recordPublicSearch } from "@/lib/server/daily-budget";
import { search } from "@/lib/server/zhihu";

export function POST(request: Request) {
  return guard(async () => {
    const { id, publicExperience } = await requireAccount(request);
    const { scope, query, count = 5 } = await readJson(request);
    if (scope !== "zhihu" && scope !== "web") {
      throw new ApiError(400, "invalid_scope", "请选择知乎站内或全网搜索。");
    }
    const keyword = requiredText(query, 200, "关键词");
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > searchLimits[scope]) {
      throw new ApiError(400, "invalid_count", `结果数应为 1–${searchLimits[scope]} 的整数。`);
    }
    limit(`search:${id}`, 20, 60);
    const fresh = request.headers.get("cache-control")?.toLowerCase().split(",")
      .some((directive) => directive.trim() === "no-cache");
    return json(await search(scope, keyword, count, {
      fresh, signal: request.signal, ...(publicExperience && { recordDispatch: recordPublicSearch }),
    }));
  });
}
