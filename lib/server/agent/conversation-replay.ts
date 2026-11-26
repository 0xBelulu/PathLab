import type { ProbeReplay, RecordedProbe } from "@/lib/probe-replay";
import type { Part } from "./conversation-codec";
import { withHistoricalModelCost } from "./model-cost";

export function replayFromParts(parts: Part[]): ProbeReplay {
  const recordings = new Map<string, string>();
  const stops = new Map<string, number>();
  for (const { section, body } of parts) {
    if (section.startsWith("replay-run-")) recordings.set(section, (recordings.get(section) ?? "") + body);
    else stops.set(section.slice("replay-stop-".length), Number(body));
  }
  const runs = [...recordings.values()].map((body) => {
    const run = JSON.parse(body) as RecordedProbe;
    for (const frame of run.frames) {
      if (frame.type === "event") frame.event = withHistoricalModelCost(frame.event);
    }
    const stoppedAt = stops.get(run.runId);
    if (stoppedAt !== undefined) {
      const terminal = run.frames.length - 1;
      const last = run.frames[terminal];
      const at = Math.min(last.at, Math.max(0, stoppedAt - run.startedAt));
      const next = run.frames.findIndex((frame) => frame.at > at);
      run.frames.splice(next < 0 ? terminal : next, 0, { type: "stop", at, runId: run.runId });
      if (last.type === "event" && last.event.type === "run.handoff") {
        run.frames.push({ type: "event", at: last.at, event: { type: "run.stopped", elapsedMs: last.event.elapsedMs } });
      }
    }
    return run;
  });
  return { version: 1, runs };
}
