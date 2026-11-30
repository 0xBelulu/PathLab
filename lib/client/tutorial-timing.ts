import { CardDraftTracker } from "@/lib/card-draft-progress";
import { record, responseMessage } from "@/lib/client/call-utils";
import type { DebugFrame } from "@/lib/client/debug-probe";
import type { ModelStreamEvent, ProbeEvent } from "@/lib/probe-events";
import { recordedToolName, toolNames } from "@/lib/tool-names";

const minimumGap: Partial<Record<ProbeEvent["type"], number>> = {
  "model.start": 130, "model.finish": 140,
  "tool.start": 120, "tool.finish": 160,
  "assistant.delta": 180, "experiences.update": 320, "run.end": 1000,
};
const reasoningStepMs = 36;

type CardUpdate = Extract<ModelStreamEvent["update"], { kind: "card_progress" }>;
type DraftBeat = { key: string; hold: number; update: CardUpdate };

// Recover the visible milestones between the few draft frames in the recording.
function groupDraftBeats(tool: unknown, index: number): DraftBeat[] {
  const fn = record(record(tool)?.function);
  if (typeof fn?.name !== "string" || recordedToolName(fn.name) !== toolNames.editCanvas || typeof fn.arguments !== "string") return [];
  // The recorded JSON can put a category's title after its people. Place the
  // category first so there is already a pocket when the first paper appears.
  const complete = new CardDraftTracker();
  complete.append(fn.arguments);
  const groups = new Map(complete.preview?.filter(({ id, title }) => id || title)
    .map(({ index, id, title, role }) => [index, { id, title, role }]));
  if (!groups.size) return [];

  const tracker = new CardDraftTracker();
  const beats: DraftBeat[] = [];
  for (let offset = 0; offset < fn.arguments.length; offset += 24) {
    const previous = tracker.preview;
    const progress = tracker.append(fn.arguments.slice(offset, offset + 24));
    const paths = tracker.preview;
    if (paths === previous || !paths?.length) continue;
    const path = paths.findLast(({ index }) => groups.has(index));
    if (!path) continue;
    const person = path.people.findLast(({ sourceRef, nickname }) => sourceRef && nickname);
    const key = `${path.index}:${person?.index ?? ""}:${person?.complete ?? ""}`;
    // Let the group arrive, then let each paper appear and finish filing before the next.
    const hold = person ? person.complete ? 640 : 360 : 520;
    const titledPaths = paths.map((path) => ({ ...path, ...groups.get(path.index) }));
    const beat = { key, hold, update: { kind: "card_progress" as const, index, progress, paths: titledPaths } };
    if (beats.at(-1)?.key === key) beats[beats.length - 1] = beat;
    else beats.push(beat);
  }
  return beats;
}

function streamUpdate(frame: DebugFrame | undefined, id: string) {
  const event = frame?.event;
  return event?.type === "model.stream" && event.id === id ? event.update : undefined;
}

export function paceTutorialFrames(frames: readonly DebugFrame[]): DebugFrame[] {
  const toolsByModel = new Map<string, unknown[]>();
  for (const { event } of frames) {
    if (event.type !== "model.finish" || event.error) continue;
    const calls = responseMessage(event.output)?.tool_calls;
    if (Array.isArray(calls)) toolsByModel.set(event.id, calls);
  }

  const paced: DebugFrame[] = [];
  let elapsed = 0;
  let reasoningHold = 0;
  let lastCanvasUpdate: number | undefined;
  const toolReadyAt = new Map<string, number>();

  function append(event: ProbeEvent, gap: number) {
    if (paced.length) elapsed += gap;
    if (event.type === "tool.start") {
      toolReadyAt.set(event.id, elapsed + (recordedToolName(event.name) === toolNames.editCanvas ? 850 : 540));
    }
    if (event.type === "tool.finish") {
      elapsed = Math.max(elapsed, toolReadyAt.get(event.id) ?? 0);
      toolReadyAt.delete(event.id);
    }
    if (event.type === "experiences.update" && event.experiences.revision > 0) {
      if (lastCanvasUpdate !== undefined) elapsed = Math.max(elapsed, lastCanvasUpdate + 900);
      lastCanvasUpdate = elapsed;
    }
    paced.push({ at: elapsed, event });
  }

  for (let index = 0; index < frames.length; index++) {
    const { at, event } = frames[index];
    const previous = frames[index - 1];
    if (event.type === "model.stream" && event.update.kind === "reasoning") {
      let text = event.update.text;
      for (let next = streamUpdate(frames[index + 1], event.id); next?.kind === "reasoning";
        next = streamUpdate(frames[index + 1], event.id)) {
        text += next.text;
        index++;
      }
      const characters = Array.from(text);
      if (!characters.length) continue;
      // Keep the speed constant within each stretch, with a time limit for long notes.
      const duration = Math.min(4200, Math.max(400, characters.length * 0.72));
      const steps = Math.min(characters.length, Math.ceil(duration / reasoningStepMs));
      let start = 0;
      for (let step = 1; step <= steps; step++) {
        const end = Math.round(step * characters.length / steps);
        append({ ...event, update: { kind: "reasoning", text: characters.slice(start, end).join("") } },
          Math.max(reasoningStepMs, reasoningHold));
        reasoningHold = 0;
        start = end;
      }
      reasoningHold = 520;
      continue;
    }

    const canvasHold = previous?.event.type === "experiences.update" && previous.event.experiences.revision > 0 &&
      frames[index - 2]?.event.type !== "run.start" ? 520 : 0;
    let gap = Math.max(reasoningHold, canvasHold, minimumGap[event.type] ?? 32,
      Math.min(2 * (at - (previous?.at ?? 0)), 360));
    reasoningHold = 0;
    if (event.type === "model.stream" && event.update.kind === "card_progress" &&
      (event.update.paths?.length || event.update.progress.operation === "groups")) {
      const beats = groupDraftBeats(toolsByModel.get(event.id)?.[event.update.index], event.update.index);
      if (beats.length) {
        let last = event.update;
        for (let next = streamUpdate(frames[index + 1], event.id); next?.kind === "card_progress" && next.index === last.index;
          next = streamUpdate(frames[index + 1], event.id)) {
          last = next;
          index++;
        }
        for (const { update, hold } of beats) {
          append({ ...event, update }, gap);
          gap = hold;
        }
        append({ ...event, update: { ...last, paths: beats.at(-1)?.update.paths } }, gap);
        continue;
      }
    }
    append(event, gap);
  }
  return paced;
}
