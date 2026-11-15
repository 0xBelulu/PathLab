import "server-only";
import { randomUUID } from "node:crypto";
import type { SimulationExperience, SimulationNode, SimulationTrace } from "@/lib/simulation";
import type { ReasoningOption } from "@/lib/model-options";
import { ApiError } from "../http";
import type { llmSettings } from "../llm";
import { limit } from "../rate-limit";
import { search } from "../zhihu";
import { callModel } from "./run";
import type { Conversation } from "./conversations";
import {
  branchContext, branchPrompt, comparisonContext, comparisonKey, comparePrompt, contextStamp,
  parseComparison, parseScene, pathTo, requireNode, touch, type Simulation,
} from "./simulation";

type Settings = ReturnType<typeof llmSettings>;
type SearchOutcome = { experiences: SimulationExperience[]; error?: string };

function noteChanged() {
  return new ApiError(409, "context_changed", "你的情况刚刚更新了。点一下重试，按新条件继续。");
}

function beginTrace(simulation: Simulation, role: SimulationTrace["role"], nodeId: string, label: string, model?: string) {
  const id = randomUUID();
  const start = performance.now();
  simulation.traces = [...simulation.traces, { id, role, nodeId, label, model }].slice(-150);
  touch(simulation);
  return (cache?: SimulationTrace["cache"], error?: unknown) => {
    const detail = error instanceof ApiError ? { code: error.code, message: error.message }
      : error ? { code: "operation_failed", message: "请求未完成，请重试。" } : undefined;
    simulation.traces = simulation.traces.map((trace) => trace.id === id
      ? { ...trace, cache, error: detail, durationMs: Math.round(performance.now() - start) } : trace);
    touch(simulation);
  };
}

function parseStructured<T>(content: string | null, parse: (value: unknown) => T) {
  try {
    const value = content?.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
    return parse(JSON.parse(value ?? ""));
  } catch (error) {
    if (error instanceof ApiError && error.code === "duplicate_choices") {
      throw new ApiError(502, error.code, error.message + " 请重试这一幕。");
    }
    throw new ApiError(502, "invalid_simulation_output", "模型没有生成完整的内容，请重试。");
  }
}

async function generate<T>(simulation: Simulation, role: "branch" | "compare", nodeId: string, label: string,
  settings: Settings, reasoning: ReasoningOption | undefined, system: string, context: string,
  parse: (value: unknown) => T, commit: (result: T) => void) {
  const finish = beginTrace(simulation, role, nodeId, label, settings.model);
  let usage: SimulationTrace["cache"];
  try {
    const { message } = await callModel(settings, [
      { role: "system", content: system }, { role: "user", content: context },
    ], { reasoning, modelCalls: 1 }, (event) => {
      if (event.type === "model.finish") usage = event.cache;
    }, AbortSignal.timeout(settings.profile.runTimeoutMs), "structured");
    commit(parseStructured(message.content, parse));
    finish(usage);
  } catch (error) {
    finish(usage, error);
    throw error;
  }
}

async function searchExperiences(simulation: Simulation, nodeId: string, query: string, session: string, signal?: AbortSignal): Promise<SearchOutcome> {
  const finish = beginTrace(simulation, "search", nodeId, query);
  try {
    limit(`simulation-search:${session}`, 40, 60);
    const results = await search("zhihu", query, 5, { signal });
    const seen = new Set<string>();
    const experiences: SimulationExperience[] = [];
    for (const result of results.items) {
      if (!result.url || !result.title || !result.summary) continue;
      const url = new URL(result.url);
      const key = result.id || url.origin + url.pathname;
      if (seen.has(key)) continue;
      seen.add(key);
      experiences.push({ id: randomUUID(), title: result.title, author: result.author, url: result.url, excerpt: result.summary });
    }
    finish();
    return { experiences };
  } catch (error) {
    finish(undefined, signal?.aborted ? new ApiError(409, "search_cancelled", "推演未完成，已停止检索。") : error);
    return { experiences: [], error: error instanceof ApiError ? error.message : "知乎搜索暂时不可用。" };
  }
}

function saveSearch(simulation: Simulation, nodeId: string, outcome: SearchOutcome) {
  const node = requireNode(simulation, nodeId);
  simulation.nodes.set(nodeId, {
    ...node, experiences: outcome.experiences, search: outcome.error ? "error" : "ready", searchError: outcome.error,
  });
  touch(simulation);
}

export function requireSimulation(conversation: Conversation) {
  if (!conversation.simulation) throw new ApiError(404, "simulation_missing", "找不到这次预演。");
  return conversation.simulation;
}

export function expandChoice(conversation: Conversation, parentId: string, choiceId: string,
  settings: Settings, reasoning: ReasoningOption | undefined) {
  const simulation = requireSimulation(conversation);
  const parent = requireNode(simulation, parentId);
  const choice = parent.choices.find(({ id }) => id === choiceId);
  if (!choice) throw new ApiError(404, "choice_missing", "找不到这个选择，请回到当前一幕。");
  const active = simulation.expansions.get(choiceId);
  if (active) return active;
  if (simulation.nodes.has(choiceId)) return { scene: Promise.resolve(), done: Promise.resolve() };
  limit(`simulation-expand:${conversation.session}`, 30, 60);
  const path = pathTo(simulation, parent.id);
  const stamp = contextStamp(simulation, path, "branch");
  const context = branchContext(simulation, path, choice);
  const searchController = new AbortController();
  const searchJob = searchExperiences(simulation, choice.id, choice.query, conversation.session, searchController.signal);
  const scene = generate(simulation, "branch", choice.id, choice.label,
    settings, reasoning, branchPrompt, context, (value) => parseScene(value, choice.id, parent.id), (node) => {
      if (stamp !== contextStamp(simulation, path, "branch")) throw noteChanged();
      simulation.nodes.set(node.id, node);
      touch(simulation);
    }).catch((error: unknown) => {
      searchController.abort();
      if (simulation.expansions.get(choice.id)?.scene === scene) simulation.expansions.delete(choice.id);
      throw error;
    });
  const done = Promise.allSettled([scene, searchJob]).then(([generated, found]) => {
    if (generated.status === "fulfilled" && found.status === "fulfilled") saveSearch(simulation, choice.id, found.value);
  }).finally(() => {
    if (simulation.expansions.get(choice.id)?.scene === scene) simulation.expansions.delete(choice.id);
    conversation.updatedAt = Date.now();
  });
  const job = { scene, done };
  simulation.expansions.set(choice.id, job);
  conversation.updatedAt = Date.now();
  return job;
}

export function retrySearch(conversation: Conversation, nodeId: string) {
  const simulation = requireSimulation(conversation);
  const node = requireNode(simulation, nodeId);
  const active = simulation.searches.get(nodeId);
  if (active) return active;
  const expanding = simulation.expansions.get(nodeId);
  if (expanding) return expanding.done;
  if (!node.parentId || node.search !== "error") return Promise.resolve();
  const choice = requireNode(simulation, node.parentId).choices.find(({ id }) => id === nodeId);
  if (!choice) throw new ApiError(404, "choice_missing", "找不到这一幕的检索词。");
  simulation.nodes.set(nodeId, { ...node, search: "searching", searchError: undefined });
  touch(simulation);
  const job = searchExperiences(simulation, nodeId, choice.query, conversation.session)
    .then((outcome) => saveSearch(simulation, nodeId, outcome))
    .finally(() => {
      simulation.searches.delete(nodeId);
      conversation.updatedAt = Date.now();
    });
  simulation.searches.set(nodeId, job);
  return job;
}

export function compareExperience(conversation: Conversation, nodeId: string, experienceId: string,
  settings: Settings, reasoning: ReasoningOption | undefined) {
  const simulation = requireSimulation(conversation);
  const node = requireNode(simulation, nodeId);
  const experience = node.experiences.find(({ id }) => id === experienceId);
  if (!experience) throw new ApiError(404, "experience_missing", "找不到这条相似经历。");
  const key = comparisonKey(nodeId, experienceId);
  const path = pathTo(simulation, nodeId);
  const stamp = contextStamp(simulation, path, "compare");
  if (simulation.comparisons.get(key)?.stamp === stamp) return Promise.resolve();
  const jobKey = key + "/" + stamp;
  const active = simulation.comparing.get(jobKey);
  if (active) return active;
  limit(`simulation-compare:${conversation.session}`, 30, 60);
  const job = generate(simulation, "compare", nodeId, experience.title,
    settings, reasoning, comparePrompt, comparisonContext(simulation, path, experience), parseComparison, (result) => {
      if (stamp !== contextStamp(simulation, path, "compare")) throw noteChanged();
      simulation.comparisons.set(key, { stamp, result });
      touch(simulation);
    }).finally(() => {
    simulation.comparing.delete(jobKey);
    conversation.updatedAt = Date.now();
  });
  simulation.comparing.set(jobKey, job);
  return job;
}
