import { randomUUID } from "node:crypto";
import { readModelUsage, type ModelUsageRecord } from "@/lib/model-usage";
import { simulationModelUsage, type SimulationComparison, type SimulationExperience, type SimulationNode, type SimulationTrace } from "@/lib/simulation";
import type { ReasoningOption } from "@/lib/model-options";
import { ApiError, asRecord } from "../http";
import type { llmSettings } from "../llm";
import { limit } from "../rate-limit";
import { search } from "../zhihu";
import { callModel } from "./run";
import type { Conversation, ModelMessage } from "./conversations";
import { parseModelJson } from "./model-json";
import {
  branchContext, branchPrompt, comparisonContext, comparisonKey, comparePrompt, contextStamp,
  parseComparison, parseScene, pathTo, requireNode, touch, type Simulation,
} from "./simulation";

type Settings = ReturnType<typeof llmSettings>;
type SearchOutcome = { experiences: SimulationExperience[]; error?: string };

function noteChanged() {
  return new ApiError(409, "context_changed", "你的情况刚刚更新了，需要按新条件重新生成。");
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

function parseStructured<T>(content: string | null, parse: (value: unknown, allowPartial: boolean) => T, allowPartial: boolean) {
  try {
    return parse(parseModelJson(content ?? ""), allowPartial);
  } catch (error) {
    if (error instanceof ApiError) throw new ApiError(502, error.code, error.message);
    throw new ApiError(502, "invalid_simulation_output", "回复中的 JSON 无法解析，请返回完整的 JSON 对象。");
  }
}

async function generate<T>(simulation: Simulation, owner: string, role: "branch" | "compare", nodeId: string, label: string,
  settings: Settings, reasoning: ReasoningOption | undefined, system: string, context: () => string,
  parse: (value: unknown, allowPartial: boolean) => T, commit: (result: T) => void, checkActive?: () => Promise<void>) {
  const signal = AbortSignal.timeout(settings.profile.simulationJobTimeoutMs);
  let previous: ModelMessage | undefined;
  let correction = "";
  const modelUsage = simulation.modelUsage ??= simulationModelUsage(simulation);
  for (let attempt = 0; attempt < 2; attempt++) {
    const finish = beginTrace(simulation, role, nodeId, label, settings.model);
    let cache: SimulationTrace["cache"];
    let usage: ModelUsageRecord | undefined;
    let partial = "";
    try {
      await checkActive?.();
      const messages: ModelMessage[] = [{ role: "system", content: system }, { role: "user", content: context() }];
      if (previous) messages.push(previous);
      if (correction) messages.push({ role: "user", content: correction });
      const { message } = await callModel(settings, messages, { reasoning, modelCalls: 1 }, (event) => {
        if (event.type === "model.start") usage = { id: event.id };
        if (event.type === "model.finish") {
          cache = event.cache;
          usage = { id: event.id, usage: readModelUsage(event.output, cache), cost: event.cost ?? undefined };
        }
        if (event.type === "assistant.delta") partial += event.text;
      }, signal, "structured", { owner });
      previous = message;
      const result = parseStructured(message.content, parse, attempt > 0);
      await checkActive?.();
      commit(result);
      finish(cache);
      return;
    } catch (error) {
      finish(cache, error);
      const recoverable = error instanceof ApiError && ["invalid_simulation_output", "invalid_choices", "invalid_input",
        "invalid_comparison", "context_changed", "llm_length", "upstream_response", "upstream_error",
        "upstream_unreachable", "upstream_timeout"].includes(error.code);
      if (attempt > 0 || !recoverable || signal.aborted) throw error;
      if (!previous && partial) previous = { role: "assistant", content: partial };
      correction = `上一次生成未完成。${error.message}\n请根据上面的最新背景修正回复，保留已有效的内容，补齐缺失字段，只返回完整的 JSON 对象。`;
    } finally {
      if (usage) modelUsage.push(usage);
    }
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
  settings: Settings, reasoning: ReasoningOption | undefined, checkActive?: () => Promise<void>) {
  const simulation = requireSimulation(conversation);
  const parent = requireNode(simulation, parentId);
  const choice = parent.choices.find(({ id }) => id === choiceId);
  if (!choice) throw new ApiError(404, "choice_missing", "找不到这个选择，请回到当前一幕。");
  const active = simulation.expansions.get(choiceId);
  if (active) return active;
  if (simulation.nodes.has(choiceId)) return { scene: Promise.resolve(), done: Promise.resolve() };
  limit(`simulation-expand:${conversation.session}`, 30, 60);
  const path = pathTo(simulation, parent.id);
  let stamp = "";
  const context = () => {
    stamp = contextStamp(simulation, path, "branch");
    return branchContext(simulation, path, choice);
  };
  const searchController = new AbortController();
  const searchJob = searchExperiences(simulation, choice.id, choice.query, conversation.session, searchController.signal);
  const scene = generate(simulation, conversation.session, "branch", choice.id, choice.label,
    settings, reasoning, branchPrompt, context, (value) => parseScene(value, choice.id, parent.id), (node) => {
      if (stamp !== contextStamp(simulation, path, "branch")) throw noteChanged();
      simulation.nodes.set(node.id, node);
      touch(simulation);
    }, checkActive).catch((error: unknown) => {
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
  settings: Settings, reasoning: ReasoningOption | undefined, checkActive?: () => Promise<void>) {
  const simulation = requireSimulation(conversation);
  const node = requireNode(simulation, nodeId);
  const experience = node.experiences.find(({ id }) => id === experienceId);
  if (!experience) throw new ApiError(404, "experience_missing", "找不到这条相似经历。");
  const key = comparisonKey(nodeId, experienceId);
  const path = pathTo(simulation, nodeId);
  let stamp = contextStamp(simulation, path, "compare");
  const stored = simulation.comparisons.get(key);
  if (stored?.stamp === stamp && !stored.result.incomplete) return Promise.resolve();
  const jobKey = key + "/" + stamp;
  const active = simulation.comparing.get(jobKey);
  if (active) return active;
  limit(`simulation-compare:${conversation.session}`, 30, 60);
  let partial: SimulationComparison | undefined = stored?.stamp === stamp ? stored.result : undefined;
  const job = generate(simulation, conversation.session, "compare", nodeId, experience.title,
    settings, reasoning, comparePrompt, () => {
      const current = contextStamp(simulation, path, "compare");
      if (stamp !== current) partial = undefined;
      stamp = current;
      const context = comparisonContext(simulation, path, experience);
      return partial ? context + "\n\n已生成的对比，可保留有效内容并补全\n" + JSON.stringify(partial) : context;
    }, (value, allowPartial) => {
      const data = asRecord(value);
      const transferable = typeof data?.transferable === "string" ? data.transferable.trim() : "";
      const limit = typeof data?.limit === "string" ? data.limit.trim() : "";
      partial = parseComparison({
        transferable: transferable || partial?.transferable,
        limit: limit || partial?.limit,
      }, true);
      return parseComparison(partial, allowPartial);
    }, (result) => {
      if (stamp !== contextStamp(simulation, path, "compare")) throw noteChanged();
      simulation.comparisons.set(key, { stamp, result });
      touch(simulation);
    }, checkActive).catch(async (error: unknown) => {
      await checkActive?.();
      if (!partial || stamp !== contextStamp(simulation, path, "compare")) throw error;
      simulation.comparisons.set(key, { stamp, result: partial });
      touch(simulation);
    }).finally(() => {
      simulation.comparing.delete(jobKey);
      conversation.updatedAt = Date.now();
    });
  simulation.comparing.set(jobKey, job);
  return job;
}
