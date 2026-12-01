import { recordedToolName, toolNames } from "@/lib/tool-names";
import type { ConversationDetail, ConversationSummary, ProbeError, ProbeEvent, TurnVersions } from "@/lib/probe-events";
import type { CanvasSubmission } from "@/lib/canvas-interactions";
import type { ExperienceCollection, ExperienceDraftPath } from "@/lib/experiences";
import { readModelUsage } from "@/lib/model-usage";
import { isRunTerminal } from "@/lib/client/client-api";
import { writtenCanvasQuestions } from "@/lib/client/canvas-questions";
import type { PlaybackStatus, ReplayStep } from "@/lib/client/replay-player";
import {
  addContinuationDraft, record, observeCardProgress, responseMessage, resultItems, thinkingText,
  type AssistantText, type Call, type CanvasDrafts, type ModelCall,
} from "@/lib/client/call-utils";

export type Turn = {
  id: number;
  message: string;
  canvasSubmission?: CanvasSubmission;
  revertible?: boolean;
  versions?: TurnVersions;
  status: "running" | "done" | "stopped" | "error";
  elapsedMs?: number;
  error?: ProbeError;
  entries: (Call | AssistantText)[];
};

export type Chat = { turns: Turn[]; conversationId?: string; activeRunId?: string; resumableRunId?: string;
  experiences?: ExperienceCollection; hasReplay?: boolean;
  revertedAtRevision?: number;
  branchId?: string;
  otherBranches?: ConversationDetail["otherBranches"];
  titleInfo?: Pick<ConversationSummary, "title" | "revision">;
  draftPaths?: Record<number, ExperienceDraftPath[]>; draftedTitles?: Record<string, string>; canvasDrafts?: CanvasDrafts };

export type Action =
  | { type: "submit"; id: number; message: string }
  | { type: "submit-fork"; id: number; message: string; branchId: string }
  | { type: "event"; id: number; event: ProbeEvent }
  | { type: "restore"; detail: ConversationDetail }
  | { type: "rename"; conversation: ConversationSummary }
  | { type: "recover"; conversationId?: string }
  | { type: "reset" };

export function reduceTurn(turn: Turn, event: ProbeEvent): Turn {
  switch (event.type) {
    case "run.start":
      if (event.resume) {
        if (event.resume.handoff) return { ...turn, status: "running", error: undefined, elapsedMs: undefined };
        const { discardedModelId } = event.resume;
        const entries = turn.entries.filter((entry) => entry.kind !== "assistant" || entry.id !== discardedModelId)
          .map((entry) => entry.kind !== "assistant" && (entry.id === discardedModelId || entry.durationMs === undefined)
            ? { ...entry, interrupted: true } : entry);
        return { ...turn, status: "running", error: undefined, elapsedMs: undefined, entries };
      }
      return { ...turn, status: "running",
        ...(event.canvasSubmission && { canvasSubmission: event.canvasSubmission }) };
    case "run.error":
      return { ...turn, status: "error", elapsedMs: event.elapsedMs, error: event.error };
    case "run.end":
      return { ...turn, status: "done", elapsedMs: event.elapsedMs };
    case "run.stopped":
      return { ...turn, status: "stopped", elapsedMs: event.elapsedMs };
    case "model.start":
    case "tool.start": {
      const call: Call = event.type === "model.start"
        ? { kind: "model", id: event.id, name: event.model, input: event.input, reasoning: event.reasoning, contextBytes: event.contextBytes,
            historyLength: event.historyLength }
        : { kind: "tool", id: event.id, modelId: event.modelId, callId: event.callId, name: recordedToolName(event.name), input: event.input };
      return { ...turn, entries: [...turn.entries, call] };
    }
    case "model.finish":
    case "tool.finish": {
      const kind = event.type === "model.finish" ? "model" : "tool";
      return {
        ...turn,
        entries: turn.entries.map((entry) => entry.kind === kind && entry.id === event.id
          ? { ...entry, durationMs: event.durationMs, output: event.output, error: event.error,
              ...(event.type === "model.finish" && { httpStatus: event.httpStatus, finishReason: event.finishReason, cache: event.cache,
                usage: readModelUsage(event.output, event.cache), cost: event.cost ?? undefined,
                streamPhase: undefined, drafts: undefined,
                streamedThought: entry.kind === "model" && !thinkingText(responseMessage(event.output)) ? entry.streamedThought : undefined }) }
          : entry),
      };
    }
    case "model.stream": {
      const { update } = event;
      return {
        ...turn,
        entries: turn.entries.map((entry) => {
          if (entry.kind !== "model" || entry.id !== event.id || entry.durationMs !== undefined) return entry;
          if (update.kind === "reasoning") return { ...entry, streamedThought: (entry.streamedThought ?? "") + update.text };
          if (update.kind === "phase") return { ...entry, streamPhase: update.phase };
          if (update.kind === "continuation_draft") {
            return { ...entry, drafts: { ...entry.drafts, [update.index]: { kind: "continuation" as const } } };
          }
          const draft = { kind: "cards" as const, progress: update.progress };
          return { ...entry, drafts: { ...entry.drafts, [update.index]: draft } };
        }),
      };
    }
    case "assistant.delta": {
      const last = turn.entries.at(-1);
      if (last?.kind === "assistant" && last.id === event.id) {
        return { ...turn, entries: [...turn.entries.slice(0, -1), { ...last, text: last.text + event.text }] };
      }
      return { ...turn, entries: [...turn.entries, { kind: "assistant", id: event.id, text: event.text }] };
    }
    default:
      return turn;
  }
}

export function retainStreamedThought(turn: Turn, previous?: Turn) {
  const thoughts = new Map<string, string>();
  for (const entry of previous?.entries ?? []) {
    if (entry.kind === "model" && entry.streamedThought) thoughts.set(entry.id, entry.streamedThought);
  }
  if (!thoughts.size) return turn;
  return {
    ...turn,
    entries: turn.entries.map((entry) => entry.kind === "model" && thoughts.has(entry.id) && !thinkingText(responseMessage(entry.output))
      ? { ...entry, streamedThought: thoughts.get(entry.id) } : entry),
  };
}

export function visibleDraftPaths(chat: Chat) {
  if (!chat.draftPaths) return;
  const refs = new Set<string>();
  for (const { entries } of chat.turns) {
    for (const entry of entries) {
      if (entry.kind !== "tool" || record(entry.output)?.scope !== "zhihu") continue;
      for (const item of resultItems(entry.output) ?? []) {
        const ref = record(item)?.ref;
        if (typeof ref === "string") refs.add(ref);
      }
    }
  }
  return Object.values(chat.draftPaths).flat().map((path) => ({ ...path,
    people: path.people.filter(({ sourceRef }) => sourceRef && refs.has(sourceRef)),
  }));
}

export function experienceActivity(entries: Turn["entries"], activeModel?: ModelCall) {
  if (entries.some((entry) => entry.kind === "tool" && entry.name === toolNames.searchWeb && !entry.interrupted && entry.durationMs === undefined)) {
    return "正在全网查证公开信息";
  }
  if (entries.some((entry) => entry.kind === "tool" && entry.name === toolNames.searchZhihu && !entry.interrupted && entry.durationMs === undefined)) {
    return "正在找遇到过类似问题的人";
  }
  if (activeModel?.streamPhase === "answer") return "正在回复你的问题";
  if (activeModel?.drafts || entries.some((entry) => entry.kind === "tool" && entry.name === toolNames.editCanvas && !entry.interrupted && entry.durationMs === undefined)) {
    return "正在准备画布上的内容";
  }
  if (entries.some((entry) => entry.kind === "tool" && entry.name === toolNames.searchZhihu && resultItems(entry.output)?.length)) {
    return "正在阅读和整理找到的经历";
  }
  return "正在看你的问题";
}

export function turnCanvasQuestions(entries: Turn["entries"]) {
  const found = new Map<string, { key: string; canvasId?: string; question: string }>();
  for (const entry of entries) {
    if (entry.kind !== "tool") continue;
    for (const item of writtenCanvasQuestions(entry)) {
      found.set(item.canvasId ?? item.key, item);
    }
  }
  return Array.from(found.values());
}

export function reduceChat(chat: Chat, action: Action): Chat {
  if (action.type === "reset") return { turns: [] };
  if (action.type === "recover") return { ...chat, conversationId: action.conversationId };
  if (action.type === "rename") {
    const { id, title, revision } = action.conversation;
    if (chat.conversationId !== id || (chat.titleInfo?.revision ?? -1) > revision) return chat;
    return { ...chat, titleInfo: { title, revision } };
  }
  if (action.type === "restore") {
    const { title, revision, revertedAtRevision, branchId, turnVersions, otherBranches } = action.detail;
    const sameConversation = chat.conversationId === action.detail.id;
    if (sameConversation && (chat.titleInfo?.revision ?? -1) > revision) return chat;
    const sameHistory = sameConversation && (chat.branchId ?? "original") === (branchId ?? "original")
      && chat.revertedAtRevision === revertedAtRevision;
    const revertible = new Set(action.detail.revertibleTurns);
    return {
      conversationId: action.detail.id,
      titleInfo: sameHistory && chat.titleInfo && chat.titleInfo.revision > revision
        ? chat.titleInfo : { title, revision },
      revertedAtRevision,
      branchId,
      otherBranches,
      activeRunId: action.detail.activeRunId,
      resumableRunId: action.detail.resumableRunId,
      hasReplay: action.detail.hasReplay,
      draftedTitles: sameHistory ? chat.draftedTitles : undefined,
      experiences: sameHistory && (chat.experiences?.revision ?? -1) > (action.detail.experiences?.revision ?? -1)
        ? chat.experiences : action.detail.experiences,
      turns: action.detail.turns.map(({ message, events }, index) => {
        let turn = events.reduce<Turn>(reduceTurn, { id: index + 1, message, status: "running", entries: [],
          revertible: revertible.has(index), versions: turnVersions?.[index] });
        const last = events.at(-1);
        if (last?.type === "run.handoff") turn = { ...turn, status: "stopped", elapsedMs: last.elapsedMs };
        return sameHistory ? retainStreamedThought(turn, chat.turns[index]) : turn;
      }),
    };
  }
  if (action.type === "submit-fork") {
    const prefix = chat.turns.slice(0, action.id - 1);
    return {
      conversationId: chat.conversationId, branchId: action.branchId,
      turns: [...prefix, { id: action.id, message: action.message, status: "running", entries: [] }],
    };
  }
  if (action.type === "submit") {
    return {
      ...chat,
      resumableRunId: undefined,
      turns: [...chat.turns, { id: action.id, message: action.message, status: "running", entries: [] }],
    };
  }

  const { event, id } = action;
  if (event.type === "run.handoff") return chat;
  if (event.type === "experiences.update") {
    if ((chat.experiences?.revision ?? -1) > event.experiences.revision) return chat;
    const draftTitles = new Set(Object.values(chat.draftPaths ?? {}).flat().filter(({ id }) => id === undefined).map(({ title }) => title));
    let draftedTitles = chat.draftedTitles;
    for (const { id, title } of event.experiences.groups) {
      if (draftTitles.has(title) && !chat.experiences?.groups.some((group) => group.id === id)) {
        draftedTitles = { ...draftedTitles, [id]: title };
      }
    }
    const titleInfo = event.conversation && event.conversation.revision >= (chat.titleInfo?.revision ?? -1)
      ? event.conversation : chat.titleInfo;
    // 画布快照推进说明占位对应的内容已经落盘，真实卡片会接替占位。
    const staleDrafts = chat.canvasDrafts ? chat.canvasDrafts.revision !== event.experiences.revision : false;
    return { ...chat, experiences: event.experiences, draftedTitles, titleInfo, ...(staleDrafts && { canvasDrafts: undefined }) };
  }

  const revision = chat.experiences?.revision ?? 0;
  const canvasDrafts = event.type === "model.stream" && event.update.kind === "card_progress"
    ? observeCardProgress(chat.canvasDrafts, event.update.progress, revision)
    : event.type === "model.stream" && event.update.kind === "continuation_draft"
      ? addContinuationDraft(chat.canvasDrafts, revision) : chat.canvasDrafts;

  return {
    ...chat,
    ...(event.type === "run.start" && { conversationId: event.conversationId, activeRunId: event.runId, resumableRunId: undefined }),
    ...(isRunTerminal(event) && { activeRunId: undefined, canvasDrafts: undefined }),
    ...(canvasDrafts !== chat.canvasDrafts && { canvasDrafts }),
    ...((event.type === "model.start" || (event.type === "model.finish" && event.error) || isRunTerminal(event)) && { draftPaths: undefined }),
    ...(event.type === "model.stream" && event.update.kind === "card_progress" && event.update.paths && {
      draftPaths: { ...chat.draftPaths, [event.update.index]: event.update.paths },
    }),
    turns: chat.turns.map((turn) => turn.id === id ? reduceTurn(turn, event) : turn),
  };
}

export type ReplayView = {
  chat: Chat;
  pass: number;
  status: PlaybackStatus;
  seekSnapshot?: boolean;
  streaming?: boolean;
  stopping?: boolean;
  answer?: { interactionId?: string };
};

export function applyReplayStep(view: ReplayView, { frame, turnId, message }: ReplayStep): ReplayView {
  let { chat } = view;
  if (frame.type === "stop") return { ...view, stopping: true };
  const last = chat.turns.at(-1);
  const hasTurn = last?.id === turnId;
  if (frame.type === "request") {
    const canvasAction = record(frame.body.canvasAction);
    const answering = Boolean(canvasAction);
    if (!hasTurn && !answering) chat = reduceChat(chat, { type: "submit", id: turnId, message });
    return { ...view, chat, streaming: true, answer: answering ? {
      interactionId: typeof canvasAction?.id === "string" ? canvasAction.id : undefined,
    } : undefined };
  }
  const { event } = frame;
  if (event.type === "run.start" && !hasTurn) chat = reduceChat(chat, { type: "submit", id: turnId, message: event.message ?? message });
  const terminal = isRunTerminal(event);
  return {
    ...view, chat: reduceChat(chat, { type: "event", id: turnId, event }),
    ...(event.type === "run.start" && { answer: undefined }),
    ...(terminal && { streaming: false, stopping: false, answer: undefined }),
  };
}
