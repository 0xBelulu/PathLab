import type { PublicStats } from "@/lib/public-stats";
import { serverEnvironment, type Database } from "../environment";
import { guard } from "../http";
import { publicUsageStats } from "../usage";

const cacheTtlMs = 60_000;
const cachedByDb = new WeakMap<Database, { expiresAt: number; data: PublicStats }>();

async function readCachedStats(db: Database): Promise<PublicStats> {
  const now = Date.now();
  const cached = cachedByDb.get(db);
  if (cached && cached.expiresAt > now) return cached.data;
  const data = await publicUsageStats(db);
  cachedByDb.set(db, { expiresAt: now + cacheTtlMs, data });
  return data;
}

export function GET() {
  return guard(async () => {
    const data = await readCachedStats(serverEnvironment().DB);
    return Response.json(data, {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=60, s-maxage=300",
      },
    });
  });
}
