import type { ProbeEvent } from "./probe-events";

export type ReplayFrame =
  | { type: "request"; at: number; body: Record<string, unknown> }
  | { type: "event"; at: number; event: ProbeEvent }
  | { type: "stop"; at: number; runId: string };

export type RecordedProbe = {
  runId: string;
  startedAt: number;
  turnIndex: number;
  message: string;
  frames: ReplayFrame[];
};

export type ProbeReplay = { version: 1; runs: RecordedProbe[] };
