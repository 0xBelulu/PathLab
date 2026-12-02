import { archivedContinuationTool, recordedToolName, toolNames } from "@/lib/tool-names";
import type { CardDraftProgress, ModelStreamEvent } from "@/lib/probe-events";
import { CardDraftTracker } from "@/lib/card-draft-progress";
import type { ExperienceDraftPath } from "@/lib/experiences";
import type { ChatStreamDelta } from "../llm-stream";

export type PublishModelStream = (event: ModelStreamEvent) => void;

export function modelStream(id: string, publish: PublishModelStream, archived = false, trackCanvasDrafts = true) {
  const tools = new Map<number, { tracker: CardDraftTracker; offset: number; latest: string; started: boolean; published?: ExperienceDraftPath[] }>();
  const continuations = new Set<number>();
  const pendingTools = new Set<number>();
  let pendingReasoning = "";
  let seenReasoning = false;
  let phase: "answer" | "tool_arguments" | "finishing" | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function send(update: ModelStreamEvent["update"]) {
    publish({ type: "model.stream", id, update });
  }

  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (pendingReasoning) {
      send({ kind: "reasoning", text: pendingReasoning });
      pendingReasoning = "";
    }
    for (const index of pendingTools) {
      const tool = tools.get(index)!;
      if (tool.started && tool.latest.length <= tool.offset) continue;
      // 仅在 100ms 批量刷新窗口增量解析卡草稿，避免逐 token 全量扫描拖垮 10ms CPU 预算。
      const progress = tool.tracker.append(tool.latest.slice(tool.offset));
      tool.offset = tool.latest.length;
      tool.started = true;
      const paths = tool.tracker.preview;
      send({ kind: "card_progress", index, progress, ...(paths !== tool.published && { paths }) });
      tool.published = paths;
    }
    pendingTools.clear();
  }

  function scheduleFlush() {
    timer ??= setTimeout(flush, 100);
  }

  function receive(delta: ChatStreamDelta) {
    if (delta.kind === "reasoning") {
      if (!seenReasoning) {
        seenReasoning = true;
        send({ kind: "reasoning", text: delta.text });
      } else {
        pendingReasoning += delta.text;
        scheduleFlush();
      }
      return;
    }

    const nextPhase = delta.kind === "tool" ? "tool_arguments" : delta.kind;
    if (phase !== nextPhase) {
      flush();
      phase = nextPhase;
      send({ kind: "phase", phase });
    }
    if (!trackCanvasDrafts || delta.kind !== "tool" || !delta.name) return;
    if (archived && delta.name === archivedContinuationTool && !continuations.has(delta.index)) {
      continuations.add(delta.index);
      send({ kind: "continuation_draft", index: delta.index });
    }
    if ((archived ? recordedToolName(delta.name) : delta.name) !== toolNames.editCanvas) return;
    let tool = tools.get(delta.index);
    if (!tool) {
      tool = { tracker: new CardDraftTracker(), offset: 0, latest: delta.arguments, started: false };
      tools.set(delta.index, tool);
    } else if (tool.latest.length === delta.arguments.length) return;
    else tool.latest = delta.arguments;
    pendingTools.add(delta.index);
    scheduleFlush();
  }

  return { receive, flush };
}
