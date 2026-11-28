import { dailyQuota } from "../daily-budget";
import { guard, json } from "../http";
import { requireSession } from "../session";

export function GET(request: Request) {
  return guard(async () => {
    const session = await requireSession(request);
    return json(await dailyQuota(session));
  });
}
