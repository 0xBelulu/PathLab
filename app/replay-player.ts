import type { ProbeReplay, ReplayFrame } from "@/lib/probe-replay";

export type ReplayStep = { at: number; turnId: number; message: string; frame: ReplayFrame };
export type PlaybackStatus = "playing" | "paused" | "finished";

export function replayTimeline({ runs }: ProbeReplay): ReplayStep[] {
  let start = 0;
  let previousEnd: number | undefined;
  return runs.flatMap(({ startedAt, turnIndex, message, frames }) => {
    if (previousEnd !== undefined) start += Math.min(600, Math.max(0, startedAt - previousEnd));
    const steps = frames.map((frame) => ({ at: start + frame.at, turnId: turnIndex + 1, message, frame }));
    const duration = frames.at(-1)?.at ?? 0;
    start += duration;
    previousEnd = startedAt + duration;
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
