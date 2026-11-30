import { recordedToolName, toolNames } from "@/lib/tool-names";
import type { ProbeReplay, ReplayFrame } from "@/lib/probe-replay";
import { CardDraftTracker } from "@/lib/card-draft-progress";
import { record, responseMessage } from "@/lib/client/call-utils";

export type ReplayStep = { at: number; turnId: number; message: string; frame: ReplayFrame };
export type PlaybackStatus = "playing" | "paused" | "finished";

// Older tapes recorded the prefix length and the final raw arguments. Use those same prefixes at their original times.
function restoreDraftPaths(frames: ReplayFrame[]): ReplayFrame[] {
  const calls = new Map<string, { chars: string[]; offset: number; tracker: CardDraftTracker }>();
  const key = (id: string, index: number) => `${id}:${index}`;
  const candidates = new Set<string>();
  const nativePreviews = new Set<string>();
  for (const frame of frames) {
    if (frame.type !== "event") continue;
    const { event } = frame;
    if (event.type === "model.stream" && event.update.kind === "card_progress") {
      const id = key(event.id, event.update.index);
      const paths = event.update.paths;
      candidates.add(id);
      if (paths && (!paths.length || paths.some(({ people }) => people.some(({ complete }) => complete !== undefined)))) {
        nativePreviews.add(id);
      }
    }
  }
  for (const frame of frames) {
    if (frame.type !== "event" || frame.event.type !== "model.finish" || frame.event.error) continue;
    const { event } = frame;
    const tools = responseMessage(event.output)?.tool_calls;
    if (!Array.isArray(tools)) continue;
    tools.forEach((tool, index) => {
      const id = key(event.id, index);
      const fn = record(record(tool)?.function);
      if (candidates.has(id) && !nativePreviews.has(id) && typeof fn?.name === "string" &&
          recordedToolName(fn.name) === toolNames.editCanvas && typeof fn.arguments === "string") {
        calls.set(id, { chars: Array.from(fn.arguments), offset: 0, tracker: new CardDraftTracker() });
      }
    });
  }
  if (!calls.size) return frames;
  return frames.map((frame) => {
    if (frame.type !== "event" || frame.event.type !== "model.stream") return frame;
    const { event } = frame;
    const { update } = event;
    if (update.kind !== "card_progress") return frame;
    const call = calls.get(key(event.id, update.index));
    const end = update.progress.argumentChars;
    if (!call || end <= call.offset || end > call.chars.length) return frame;
    const previous = call.tracker.preview;
    call.tracker.append(call.chars.slice(call.offset, end).join(""));
    call.offset = end;
    const paths = call.tracker.preview;
    return !paths || (paths === previous && !update.paths) ? frame : { ...frame, event: { ...event, update: { ...update, paths } } };
  });
}

export function replayTimeline({ runs }: ProbeReplay): ReplayStep[] {
  let start = 0;
  let previousEnd: number | undefined;
  let previousHandoff: string | undefined;
  return runs.flatMap(({ startedAt, turnIndex, message, frames }) => {
    const request = frames[0];
    const followsHandoff = previousHandoff !== undefined && request?.type === "request" &&
      record(request.body.resume)?.runId === previousHandoff;
    if (previousEnd !== undefined && !followsHandoff) start += Math.min(600, Math.max(0, startedAt - previousEnd));
    const steps = restoreDraftPaths(frames).map((frame) => ({ at: start + frame.at, turnId: turnIndex + 1, message, frame }));
    const last = frames.at(-1);
    const duration = last?.at ?? 0;
    start += duration;
    previousEnd = startedAt + duration;
    previousHandoff = last?.type === "event" && last.event.type === "run.handoff" ? last.event.runId : undefined;
    return steps;
  });
}

const browserClock = {
  now: () => performance.now(),
  set: (callback: () => void, delay: number) => setTimeout(callback, delay),
  clear: (timer: ReturnType<typeof setTimeout> | undefined) => clearTimeout(timer),
};

export function replayPlayer(
  steps: ReplayStep[],
  deliver: (frames: readonly ReplayStep[], reset: boolean) => void,
  onStatus: (status: PlaybackStatus) => void,
  clock = browserClock,
) {
  const duration = steps.at(-1)?.at ?? 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let next = 0;
  let position = 0;
  let anchor = 0;
  let playing = false;

  function elapsed() {
    return Math.min(duration, playing ? clock.now() - anchor : position);
  }

  function advance(at: number, reset = false) {
    const first = next;
    while (next < steps.length && steps[next].at <= at) next++;
    if (reset || next > first) deliver(steps.slice(first, next), reset);
  }

  function tick() {
    advance(elapsed());
    if (next === steps.length) {
      position = duration;
      playing = false;
      onStatus("finished");
    } else {
      timer = clock.set(tick, Math.max(1, steps[next].at - (clock.now() - anchor)));
    }
  }

  function play() {
    if (playing || next === steps.length) return;
    anchor = clock.now() - position;
    playing = true;
    onStatus("playing");
    timer = clock.set(tick, 0);
  }

  function pause() {
    if (!playing) return;
    clock.clear(timer);
    position = elapsed();
    playing = false;
    advance(position);
    onStatus(next === steps.length ? "finished" : "paused");
  }

  function seek(at: number, resume = playing) {
    clock.clear(timer);
    playing = false;
    position = Math.min(duration, Math.max(0, at));
    next = 0;
    advance(position, true);
    if (next === steps.length) onStatus("finished");
    else if (resume) play();
    else onStatus("paused");
  }

  return { duration, elapsed, play, pause, seek, restart: () => seek(0, true) };
}
