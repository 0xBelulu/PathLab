import { toolNames } from "@/lib/tool-names";
import type { Experience, ExperienceCanvasEntry, ExperienceCollection, ExperienceDraftPath } from "@/lib/experiences";
import type { ProbeEvent } from "@/lib/probe-events";

export type DebugFrame<Event extends ProbeEvent = ProbeEvent> = { at: number; event: Event };

export type DebugSession = {
  controller: AbortController;
  turnId: number;
  conversationId: string;
  runId: string;
  start: ProbeEvent;
  initial: ProbeEvent;
  frames: DebugFrame[];
};

const debugValues = new Set(["1", "probe", "send", ""]);
const debugTitle = "调试：两座城市之间";

export function debugEnabled() {
  if (typeof window === "undefined") return false;
  const value = new URLSearchParams(window.location.search).get("debug");
  return value !== null && debugValues.has(value);
}

export function isDebugConversation(id?: string | null): id is string {
  return typeof id === "string" && id.startsWith("debug-");
}

function randomId(prefix: string) {
  const value = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return prefix + value;
}

function modelOutput(model: string, message: Record<string, unknown>, usage: Record<string, number>) {
  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  return {
    id: "debug-completion-" + model, object: "chat.completion", model, created: Math.floor(Date.now() / 1000),
    choices: [{ index: 0, finish_reason: toolCalls.length ? "tool_calls" : "stop", message }],
    usage: { total_tokens: usage.prompt_tokens + usage.completion_tokens, ...usage },
  };
}

function toolCall(id: string, name: string, argumentsValue: unknown) {
  return { id, type: "function", function: { name, arguments: JSON.stringify(argumentsValue) } };
}

export function createDebugSession(message: string, modelName: string, turnId: number): DebugSession {
  const conversationId = randomId("debug-");
  const runId = randomId("debug-run-");
  const modelOne = randomId("debug-model-");
  const modelTwo = randomId("debug-model-");
  const modelThree = randomId("debug-model-");
  const query = message.slice(0, 40);
  const searchQuery = query || "异地工作 见面 安排";
  const groupId = "debug-group-two-cities";
  const groupTitle = "接了外地工作，两城生活";
  const pathRef = `path:${groupId}` as const;
  const groupPath = [pathRef] as ExperienceCanvasEntry[];

  const sources = [
    {
      ref: "debug-source-calendar",
      title: "去外地工作后，我们怎样轮流见面",
      author: "小北",
      url: "https://www.zhihu.com/question/000000/answer/000001",
      excerpt: "决定去外地之后，我们先把各自能挪动的周末写进同一张日历。有时是我过去，有时是他过来，实在忙就把见面换到下一次。",
    },
    {
      ref: "debug-source-stay",
      title: "留在原来的城市，我们重新排了生活",
      author: "林禾",
      url: "https://www.zhihu.com/question/000000/answer/000002",
      excerpt: "没有走的人也会反复想，如果当初一起去了会怎样。后来我们把每个月的开销和见面次数摊开来算，才慢慢有了底。",
    },
  ];
  const source = sources[0];
  const person: Experience = {
    id: "debug-person-calendar",
    groupId,
    personRef: "debug-opening-calendar",
    title: "去另一座城之后，我们把见面写进了日历",
    nickname: "阿舟",
    personLabel: "接了外地工作的人",
    gender: "female",
    tags: ["两城生活", "轮流见面"],
    identity: "工作五年后，从原来的城市转到另一座城",
    summary: "她接受了外地的工作，和伴侣用一张共享日历安排见面，也把不确定的部分留出了余地。",
    relevance: "同样需要在职业机会和相处时间之间做取舍。",
    sections: [
      { heading: "当时的决定", text: "收到外地 offer 时，最先想到的不是搬家，而是以后多久能见一次面。两个人把能接受的频率写下来，才继续往下谈。" },
      { heading: "后来怎么安排", text: "他们把每个月的周末提前排进日历，遇到临时加班就换到下一次。重要的不是每次都按计划，而是知道下一次见面在哪里。" },
    ],
    source,
  };
  const emptyCollection: ExperienceCollection = { query: message, revision: 0, groups: [], items: [], order: [] };
  const collection: ExperienceCollection = {
    query: message, revision: 1, groups: [{ id: groupId, title: groupTitle }], items: [person], order: groupPath,
  };
  const conversation = (revision: number) => ({
    id: conversationId, title: debugTitle, updatedAt: Date.now(), revision, status: "running" as const,
  });
  const draftPaths: ExperienceDraftPath[] = [{
    index: 0, title: groupTitle, people: [{
      index: 0, sourceRef: source.ref, nickname: person.nickname, personLabel: person.personLabel, gender: person.gender,
    }],
  }];

  const start: ProbeEvent = { type: "run.start", conversationId, runId };
  const initial: ProbeEvent = { type: "experiences.update", experiences: emptyCollection, conversation: conversation(0) };
  const frames: DebugFrame[] = [
    { at: 220, event: { type: "model.start", id: modelOne, model: modelName, historyLength: 1,
      input: { messages: [{ role: "user", content: message }] } } },
    { at: 320, event: { type: "model.stream", id: modelOne,
      update: { kind: "reasoning", text: "先找真实经历过异地工作的人，看看他们怎么安排见面。" } } },
    { at: 620, event: { type: "model.finish", id: modelOne, durationMs: 400, httpStatus: 200, finishReason: "tool_calls",
      output: modelOutput(modelName, {
        role: "assistant", content: "",
        tool_calls: [toolCall("debug-call-search", toolNames.searchZhihu, { query: searchQuery, scope: "zhihu" })],
      }, { prompt_tokens: 420, completion_tokens: 64, prompt_cache_hit_tokens: 120, prompt_cache_miss_tokens: 300 }) } },
    { at: 680, event: { type: "tool.start", id: "debug-tool-search", modelId: modelOne, callId: "debug-call-search",
      name: toolNames.searchZhihu, input: { query: searchQuery, scope: "zhihu" } } },
    { at: 1320, event: { type: "tool.finish", id: "debug-tool-search", durationMs: 640, output: {
      scope: "zhihu", hasMore: false,
      items: sources.map((item, index) => ({
        id: `debug-search-${index + 1}`, ref: item.ref, title: item.title, summary: item.excerpt, url: item.url, author: item.author,
      })),
    } } },
    { at: 1400, event: { type: "model.start", id: modelTwo, model: modelName, historyLength: 2,
      input: { messages: [{ role: "user", content: message }, { role: "tool", content: "2 条搜索结果" }] } } },
    { at: 1520, event: { type: "model.stream", id: modelTwo,
      update: { kind: "card_progress", index: 0, progress: { argumentChars: 72, groups: 1, people: 0, operation: "groups" } } } },
    { at: 1700, event: { type: "model.stream", id: modelTwo,
      update: { kind: "card_progress", index: 0, progress: {
        argumentChars: 210, groups: 1, people: 1, group: 0, person: 0, field: "identity",
      }, paths: draftPaths } } },
    { at: 1950, event: { type: "model.stream", id: modelTwo,
      update: { kind: "card_progress", index: 0, progress: {
        argumentChars: 380, groups: 1, people: 1, group: 0, person: 0, section: 1, field: "sections",
      }, paths: [{ ...draftPaths[0], people: [{ ...draftPaths[0].people[0], complete: true }] }] } } },
    { at: 2150, event: { type: "model.finish", id: modelTwo, durationMs: 750, httpStatus: 200, finishReason: "tool_calls",
      output: modelOutput(modelName, {
        role: "assistant", content: "我先整理这位分享者的经历。",
        tool_calls: [toolCall("debug-call-edit", toolNames.editCanvas, {
          title: debugTitle,
          groups: [{ title: groupTitle, people: [{
            sourceRef: source.ref, title: person.title, nickname: person.nickname, personLabel: person.personLabel,
            gender: person.gender, tags: person.tags, identity: person.identity, summary: person.summary,
            relevance: person.relevance, sections: person.sections,
          }] }],
        })],
      }, { prompt_tokens: 760, completion_tokens: 220, prompt_cache_hit_tokens: 240, prompt_cache_miss_tokens: 520 }) } },
    { at: 2200, event: { type: "tool.start", id: "debug-tool-edit", modelId: modelTwo, callId: "debug-call-edit",
      name: toolNames.editCanvas, input: { title: debugTitle, groups: [{ title: groupTitle }] } } },
    { at: 2550, event: { type: "tool.finish", id: "debug-tool-edit", durationMs: 350, output: {
      revision: 1,
      changes: [
        { kind: "title", operation: "add", status: "success", label: debugTitle },
        { kind: "group", operation: "add", status: "success", id: groupId, label: groupTitle },
        { operation: "add", status: "success", id: person.id, label: person.nickname, fields: ["summary", "sections", "source"] },
      ],
    } } },
    { at: 2600, event: { type: "experiences.update", experiences: collection, conversation: conversation(1) } },
    { at: 2900, event: { type: "model.start", id: modelThree, model: modelName, historyLength: 3,
      input: { messages: [{ role: "user", content: message }, { role: "tool", content: "画布已更新" }] } } },
    { at: 2950, event: { type: "model.stream", id: modelThree, update: { kind: "phase", phase: "answer" } } },
    { at: 3000, event: { type: "assistant.delta", id: modelThree, text: "我先找到一位" } },
    { at: 3200, event: { type: "assistant.delta", id: modelThree, text: "真的走过两城生活的人。" } },
    { at: 3420, event: { type: "assistant.delta", id: modelThree, text: "点开卡片，能看到她当时怎么安排见面；" } },
    { at: 3650, event: { type: "assistant.delta", id: modelThree, text: "如果你愿意，也可以把你的条件留在画布上。" } },
    { at: 3860, event: { type: "model.finish", id: modelThree, durationMs: 960, httpStatus: 200, finishReason: "stop",
      output: modelOutput(modelName, {
        role: "assistant", content: "我先找到一位真的走过两城生活的人。点开卡片，能看到她当时怎么安排见面；如果你愿意，也可以把你的条件留在画布上。",
      }, { prompt_tokens: 980, completion_tokens: 180, prompt_cache_hit_tokens: 320, prompt_cache_miss_tokens: 660 }) } },
    { at: 4020, event: { type: "run.end", elapsedMs: 4020 } },
  ];

  return { controller: new AbortController(), turnId, conversationId, runId, start, initial, frames };
}

export function playDebugProbe<Event extends ProbeEvent>(
  frames: readonly DebugFrame<Event>[], signal: AbortSignal, onEvent: (event: Event) => void,
  { keepFrameSpacing = false } = {},
): Promise<"finished" | "aborted"> {
  const now = () => typeof performance === "undefined" ? Date.now() : performance.now();
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve("aborted");
      return;
    }
    const startedAt = now();
    let index = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      resolve("aborted");
    };
    signal.addEventListener("abort", abort, { once: true });
    const step = () => {
      if (signal.aborted) return;
      if (index >= frames.length) {
        cleanup();
        resolve("finished");
        return;
      }
      const frame = frames[index];
      const clock = keepFrameSpacing ? frames[index - 1]?.at ?? 0 : now() - startedAt;
      const wait = Math.max(0, frame.at - clock);
      timer = setTimeout(() => {
        if (signal.aborted) return;
        onEvent(frame.event);
        index += 1;
        step();
      }, wait);
    };
    step();
  });
}
