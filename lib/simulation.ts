import type { ProbeError } from "./probe-events";
import { readModelUsage, type ModelUsageRecord, type PromptCache } from "./model-usage";

export type SimulationChoice = { id: string; label: string; preview: string; query: string };
export type SimulationComparison = { transferable: string; limit: string; incomplete?: boolean };
export type SimulationExperience = {
  id: string;
  title: string;
  author: string;
  url: string;
  excerpt: string;
  comparison?: SimulationComparison;
};
export type SimulationNode = {
  id: string;
  parentId?: string;
  title: string;
  scene: string;
  choices: SimulationChoice[];
  experiences: SimulationExperience[];
  search: "idle" | "searching" | "ready" | "error";
  searchError?: string;
  warnings?: string[];
};
export type SimulationTrace = {
  id: string;
  role: "branch" | "compare" | "search";
  nodeId: string;
  label: string;
  model?: string;
  durationMs?: number;
  error?: ProbeError;
  cache?: PromptCache;
};
export type SimulationView = { revision: number; profile?: string; nodes: SimulationNode[]; traces: SimulationTrace[]; modelUsage?: ModelUsageRecord[] };

export function simulationModelUsage({ traces, modelUsage }: Pick<SimulationView, "traces" | "modelUsage">): ModelUsageRecord[] {
  return modelUsage ?? traces.filter(({ role }) => role !== "search")
    .map(({ id, cache }) => ({ id, usage: readModelUsage(undefined, cache) }));
}
