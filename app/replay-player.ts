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
  deliver: (step: ReplayStep) => void,
  onStatus: (status: PlaybackStatus) => void,
  clock = browserClock,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let next = 0;
  let position = 0;
  let anchor = 0;
  let playing = false;

  function tick() {
    const elapsed = clock.now() - anchor;
    while (next < steps.length && steps[next].at <= elapsed) deliver(steps[next++]);
    if (next === steps.length) {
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
    position = clock.now() - anchor;
    playing = false;
    onStatus("paused");
  }

  return {
    play, pause,
    restart() {
      clock.clear(timer);
      playing = false;
      next = 0;
      position = 0;
      play();
    },
  };
}
