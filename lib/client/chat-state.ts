import { recordedToolName, toolNames } from "@/lib/tool-names";
import type { ConversationDetail, ConversationSummary, ProbeEvent, TurnVersions } from "@/lib/probe-events";
import type { CanvasSubmission } from "@/lib/canvas-interactions";
import type { ExperienceCollection, ExperienceDraftPath } from "@/lib/experiences";
import type { MessageQuote } from "@/lib/message-quotes";
import { reduceAgentTurn, retainStreamedThought, type AgentTurn } from "@/lib/client/agent-turn";
import { isRunTerminal } from "@/lib/client/client-api";
import { writtenCanvasQuestions } from "@/lib/client/canvas-questions";
import type { PlaybackStatus, ReplayStep } from "@/lib/client/replay-player";
import {
  addContinuationDraft, record, observeCardProgress, resultItems, type CanvasDrafts, type ModelCall,
} from "@/lib/client/call-utils";

export type Turn = AgentTurn & {
  canvasSubmission?: CanvasSubmission;
  quotes?: MessageQuote[];
  revertible?: boolean;
  versions?: TurnVersions;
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
  if (event.type === "run.handoff" || event.type === "experiences.update") return turn;
  if (event.type === "run.start" && !event.resume && (event.canvasSubmission || event.quotes)) {
    turn = { ...turn, canvasSubmission: event.canvasSubmission, quotes: event.quotes };
  }
  if (event.type === "tool.start") {
    const name = recordedToolName(event.name);
    return reduceAgentTurn(turn, name === event.name ? event : { ...event, name });
  }
  if (event.type === "model.stream") {
    const { update } = event;
    if (update.kind === "card_progress" || update.kind === "continuation_draft") {
      const draft = update.kind === "card_progress" ? { kind: "cards" as const, progress: update.progress }
        : { kind: "continuation" as const };
      return { ...turn, entries: turn.entries.map((entry) =>
        entry.kind === "model" && entry.id === event.id && entry.durationMs === undefined
          ? { ...entry, drafts: { ...entry.drafts, [update.index]: draft } } : entry) };
    }
  }
  return reduceAgentTurn(turn, event);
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
