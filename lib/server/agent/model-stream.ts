import type { CardDraftProgress, ModelStreamEvent } from "@/lib/probe-events";
import { CardDraftTracker } from "@/lib/card-draft-progress";
import type { ExperienceDraftPath } from "@/lib/experiences";
import type { ChatStreamDelta } from "../llm-stream";

export type PublishModelStream = (event: ModelStreamEvent) => void;

export function modelStream(id: string, publish: PublishModelStream, experienceMode: boolean) {
  const tools = new Map<number, { tracker: CardDraftTracker; offset: number; published?: ExperienceDraftPath[] }>();
  const questions = new Set<number>();
  const continuations = new Set<number>();
  const pendingTools = new Map<number, CardDraftProgress>();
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
    for (const [index, progress] of pendingTools) {
      const tool = tools.get(index)!;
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
    if (delta.kind !== "tool" || !experienceMode) return;
    if (delta.name === "offer_continuation" && !continuations.has(delta.index)) {
      continuations.add(delta.index);
      send({ kind: "continuation_draft", index: delta.index });
    }
    if (delta.name === "ask_canvas_question" && !questions.has(delta.index)) {
      questions.add(delta.index);
      send({ kind: "question_draft", index: delta.index });
    }
    if (delta.name !== "edit_experiences") return;
    let tool = tools.get(delta.index);
    if (!tool) {
      tool = { tracker: new CardDraftTracker(), offset: 0 };
      tools.set(delta.index, tool);
    } else if (tool.offset === delta.arguments.length) return;
    pendingTools.set(delta.index, tool.tracker.append(delta.arguments.slice(tool.offset)));
    tool.offset = delta.arguments.length;
    scheduleFlush();
  }

  return { receive, flush };
}
