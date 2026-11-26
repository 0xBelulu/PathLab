import { recordDiagnostic } from "../diagnostics";
import { asRecord, guard, json, readJson, requiredText } from "../http";
import { limit } from "../rate-limit";
import { requireSession } from "../session";

function optionalText(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) || undefined : undefined;
}

function optionalNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function POST(request: Request) {
  return guard(async () => {
    const session = await requireSession(request);
    limit(`diag:${session}`, 20, 60);
    const body = asRecord(await readJson(request)) ?? {};
    const code = requiredText(body.code, 64, "错误代码");
    const message = optionalText(body.message, 240) ?? "";
    await recordDiagnostic({
      source: "client",
      code,
      message,
      owner: session,
      conversationId: optionalText(body.conversationId, 64),
      runId: optionalText(body.runId, 64),
      httpStatus: optionalNumber(body.status),
      elapsedMs: optionalNumber(body.elapsedMs),
      sinceLastMs: optionalNumber(body.sinceLastReceivedMs),
      rayId: optionalText(body.rayId, 64) ?? request.headers.get("cf-ray") ?? undefined,
    });
    return json({ ok: true });
  });
}
