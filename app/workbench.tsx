"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ConversationDetail, ConversationSummary, ProbeError, ProbeEvent } from "@/lib/probe-events";
import type { ProbeReplay } from "@/lib/probe-replay";
import { newExplorationTitle } from "@/lib/experiences";
import { readModelUsage } from "@/lib/model-usage";
import { concreteSelection, configuredSelection, type ModelCatalog, type ModelOptions, type ModelSelection } from "@/lib/model-options";
import { canvasRootId, defaultResearchTitle, emptyCanvas, type PendingQuestions, type QuestionAnswers, type ResearchCanvas } from "@/lib/research-document";
import { HistoryPanel, QuestionsForm, safeLink } from "./research-workspace";
import { CanvasDetail, canvasNodeTitle, IdeaCanvas } from "./idea-canvas";
import { simulationModelUsage, type SimulationChoice, type SimulationView } from "@/lib/simulation";
import { ExperiencePanel, SimulationCanvas } from "./simulation-workspace";
import { clearPendingModel, pendingModel, preferredForModel, preferredModel, rememberModel } from "./model-preferences";
import { SignOut } from "./auth";
import { api, ApiRequestError, isRunTerminal, ProbeRequestError, readProbe } from "./client-api";
import { confirmConversationDeletion, deleteLocalConversation, localConversation, localManifest, localReplay, saveLocalConversation, saveLocalReplay, saveManifest, type HistoryManifest } from "./local-history";
import { replayPlayer, replayTimeline, type PlaybackStatus, type ReplayStep } from "./replay-player";
import { ReplayControls } from "./replay-controls";
import {
  addContinuationDraft, callState, elapsedLabel, modelThought, observeCardProgress, record, responseMessage, resultItems, statusText,
  thinkingText, toolLabel, toolQuery, type AssistantText, type Call, type CanvasDrafts, type ModelCall, type ToolCall,
} from "./call-utils";
import { Icon } from "./icons";
import { AgentStatus, DataBlock } from "./trace-inspector";
import { ExperienceGallery } from "./experience-gallery";
import { ExperienceToolPreview, writtenCanvasQuestions } from "./experience-call";
import { ModelDraftRows, ModelInlineCall, modelDraftActivity } from "./model-call";
import { CallDisclosure, Disclosure } from "./disclosure";
import { WorkspaceSidebar } from "./workspace-sidebar";
import type { ExperienceCollection, ExperienceDraftPath } from "@/lib/experiences";
import {
  confirmsContinuation, emptyQuestionDraft, questionDraftKey, type CanvasAction, type CanvasQuestion, type CanvasSubmission, type QuestionDraft,
} from "@/lib/canvas-interactions";
import { ConversationQuestion } from "./conversation-question";
import { CanvasSubmissionCard } from "./canvas-submission";
import { completedModelCalls, contextTokens, formatCost, formatK, summarizeModelUsage } from "./usage-stats";

const simulationRequestTimeoutMs = 210_000;

type SidebarView = "conversation" | "agent";

type Turn = {
  id: number;
  message: string;
  canvasSubmission?: CanvasSubmission;
  status: "running" | "waiting" | "done" | "stopped" | "error";
  elapsedMs?: number;
  error?: ProbeError;
  waiting?: PendingQuestions;
  entries: (Call | AssistantText)[];
};
type Chat = { turns: Turn[]; conversationId?: string; activeRunId?: string; canvas?: ResearchCanvas; simulation?: SimulationView; experiences?: ExperienceCollection; hasReplay?: boolean;
  titleInfo?: Pick<ConversationSummary, "title" | "revision">;
  draftPaths?: Record<number, ExperienceDraftPath[]>; draftedTitles?: Record<string, string>; canvasDrafts?: CanvasDrafts };
type Action =
  | { type: "submit"; id: number; message: string }
  | { type: "event"; id: number; event: ProbeEvent }
  | { type: "restore"; detail: ConversationDetail }
  | { type: "rename"; conversation: ConversationSummary }
  | { type: "recover"; conversationId?: string }
  | { type: "simulation"; conversationId: string; simulation: SimulationView }
  | { type: "reset" };

function reduceTurn(turn: Turn, event: ProbeEvent): Turn {
  switch (event.type) {
    case "run.start":
      return { ...turn, status: "running", waiting: undefined,
        ...(event.canvasSubmission && { canvasSubmission: event.canvasSubmission }) };
    case "run.error":
      return { ...turn, status: "error", elapsedMs: event.elapsedMs, waiting: undefined, error: event.error };
    case "run.end":
      return { ...turn, status: "done", elapsedMs: event.elapsedMs, waiting: undefined };
    case "run.stopped":
      return { ...turn, status: "stopped", elapsedMs: event.elapsedMs, waiting: undefined };
    case "run.waiting":
      return {
        ...turn,
        status: "waiting",
        elapsedMs: event.elapsedMs,
        waiting: { id: event.id, questions: event.questions, nodeId: event.nodeId, canvasQuestionId: event.canvasQuestionId },
        entries: turn.entries.map((entry) => entry.kind === "tool" && entry.id === event.id
          ? { ...entry, questions: event.questions } : entry),
      };
    case "model.start":
    case "tool.start": {
      const call: Call = event.type === "model.start"
        ? { kind: "model", id: event.id, name: event.model, input: event.input, reasoning: event.reasoning, contextBytes: event.contextBytes }
        : { kind: "tool", id: event.id, modelId: event.modelId, callId: event.callId, name: event.name, input: event.input };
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
          if (update.kind === "question_draft") {
            return { ...entry, drafts: { ...entry.drafts, [update.index]: { kind: "question" as const } } };
          }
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

function retainStreamedThought(turn: Turn, previous?: Turn) {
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

function visibleDraftPaths(chat: Chat) {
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

function experienceActivity(entries: Turn["entries"], activeModel?: ModelCall) {
  if (entries.some((entry) => entry.kind === "tool" && entry.name === "search_zhihu" && entry.durationMs === undefined)) {
    return "正在找遇到过类似问题的人";
  }
  if (activeModel?.streamPhase === "answer") return "正在回复你的问题";
  if (activeModel?.drafts || entries.some((entry) => entry.kind === "tool" && entry.name === "edit_experiences" && entry.durationMs === undefined)) {
    return "正在准备画布上的内容";
  }
  if (entries.some((entry) => entry.kind === "tool" && entry.name === "search_zhihu" && resultItems(entry.output)?.length)) {
    return "正在阅读和整理找到的经历";
  }
  return "正在看你的问题";
}

function turnCanvasQuestions(entries: Turn["entries"]) {
  const found = new Map<string, { key: string; canvasId?: string; question: string }>();
  for (const entry of entries) {
    if (entry.kind !== "tool") continue;
    for (const item of writtenCanvasQuestions(entry)) {
      found.set(item.canvasId ?? item.key, item);
    }
  }
  return Array.from(found.values());
}

function reduceChat(chat: Chat, action: Action): Chat {
  if (action.type === "reset") return { turns: [] };
  if (action.type === "recover") return { ...chat, conversationId: action.conversationId };
  if (action.type === "rename") {
    const { id, title, revision } = action.conversation;
    if (chat.conversationId !== id || (chat.titleInfo?.revision ?? -1) > revision) return chat;
    return { ...chat, titleInfo: { title, revision } };
  }
  if (action.type === "simulation") {
    if (chat.conversationId !== action.conversationId || (chat.simulation?.revision ?? -1) > action.simulation.revision) return chat;
    return { ...chat, simulation: action.simulation };
  }
  if (action.type === "restore") {
    const { title, revision } = action.detail;
    return {
      conversationId: action.detail.id,
      titleInfo: chat.conversationId === action.detail.id && chat.titleInfo && chat.titleInfo.revision > revision
        ? chat.titleInfo : { title, revision },
      activeRunId: action.detail.activeRunId,
      hasReplay: action.detail.hasReplay,
      canvas: action.detail.canvas,
      draftedTitles: chat.conversationId === action.detail.id ? chat.draftedTitles : undefined,
      simulation: chat.conversationId === action.detail.id && (chat.simulation?.revision ?? -1) > (action.detail.simulation?.revision ?? -1)
        ? chat.simulation : action.detail.simulation,
      experiences: chat.conversationId === action.detail.id && (chat.experiences?.revision ?? -1) > (action.detail.experiences?.revision ?? -1)
        ? chat.experiences : action.detail.experiences,
      turns: action.detail.turns.map(({ message, events }, index) => {
        const turn = events.reduce<Turn>(reduceTurn, { id: index + 1, message, status: "running", entries: [] });
        return chat.conversationId === action.detail.id ? retainStreamedThought(turn, chat.turns[index]) : turn;
      }),
    };
  }
  if (action.type === "submit") {
    return {
      ...chat,
      turns: [...chat.turns, { id: action.id, message: action.message, status: "running", entries: [] }],
    };
  }

  const { event, id } = action;
  if (event.type === "canvas.update") return { ...chat, canvas: event.canvas };
  if (event.type === "simulation.update") return chat.conversationId
    ? reduceChat(chat, { type: "simulation", conversationId: chat.conversationId, simulation: event.simulation }) : chat;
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
    ...(event.type === "run.start" && { conversationId: event.conversationId, activeRunId: event.runId }),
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

// 导出供 tests 直接重放（agent-resilience.test.mjs）。
export function applyReplayStep(view: ReplayView, { frame, turnId, message }: ReplayStep): ReplayView {
  let { chat } = view;
  if (frame.type === "stop") return { ...view, stopping: true };
  const last = chat.turns.at(-1);
  const hasTurn = last?.id === turnId;
  if (frame.type === "request") {
    const canvasAction = record(frame.body.canvasAction);
    const answering = Boolean(canvasAction || last?.waiting || frame.body.questionId || frame.body.answers);
    if (!hasTurn && !answering) chat = reduceChat(chat, { type: "submit", id: turnId, message });
    return { ...view, chat, streaming: true, answer: answering ? {
      interactionId: typeof canvasAction?.id === "string" ? canvasAction.id : last?.waiting?.canvasQuestionId,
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

function AnsweredQuestions({ call }: { call: ToolCall }) {
  const output = record(call.output);
  const answers = record(output?.answers);
  if (!answers || !call.questions) return null;
  return <dl className="call-content answered-questions">
    {call.questions.map((question) => {
      const answer = answers[question.id];
      const mixed = record(answer);
      const text = mixed ? [...(Array.isArray(mixed.choices) ? mixed.choices : []), mixed.custom].join("、")
        : Array.isArray(answer) ? answer.join("、") : String(answer ?? "暂未回答");
      return <div key={question.id}><dt>{question.question}</dt><dd>{text}</dd></div>;
    })}
    {typeof output?.message === "string" && <div><dt>补充消息</dt><dd>{output.message}</dd></div>}
  </dl>;
}

// 导出供 tests 直接渲染（agent-resilience.test.mjs）。
export function InlineCall({ call, ended, live = false, children, ref }: {
  call: Call; ended: boolean; live?: boolean; children?: ReactNode; ref?: Ref<HTMLDivElement>;
}) {
  if (call.kind === "model") return <ModelInlineCall call={call} ended={ended} live={live} />;
  const canvasTool = call.name === "read_canvas" || call.name === "edit_canvas" || call.name === "rewrite_canvas";
  const experienceTool = call.name === "read_experiences" || call.name === "edit_experiences";
  const continuation = call.name === "offer_continuation";
  const offer = continuation ? record(call.output ?? call.input) : undefined;
  const confirmation = call.name === "ask_user_questions" || call.name === "ask_canvas_question";
  const search = call.name.startsWith("search_");
  const query = toolQuery(call);
  const items = search ? resultItems(call.output) : undefined;
  const icon = canvasTool || experienceTool || call.name.endsWith("_document_block") ? "document"
    : continuation ? "arrow" : confirmation ? "question" : "search";
  const toolData = <>
    <DataBlock label="调用参数" value={call.input} />
    {call.output !== undefined && <DataBlock label="工具返回" value={call.output} />}
    {call.output === undefined && !call.error && <p className="tool-result-note">
      {call.durationMs === undefined ? ended ? "调用已中断，未收到工具结果。" : "正在等待工具结果…" : "工具未返回内容。"}
    </p>}
  </>;
  return (
    <CallDisclosure ref={ref} title={toolLabel(call)} icon={icon} query={query} status={statusText(call, ended)}
      state={children ? "waiting" : callState(call, ended)} after={children ?? (confirmation && <AnsweredQuestions call={call} />)}>
      {query && <p className="preview-query">{query}</p>}
      {call.name === "ask_canvas_question" && typeof record(call.input)?.question === "string" &&
        <p className="preview-query">{String(record(call.input)?.question)}</p>}
      {call.error && <p className="call-error">{!experienceTool && <code>{call.error.code} </code>}{call.error.message}</p>}
      {!!items?.length && <ul className="search-preview">
        {items.map((item, index) => {
          const result = record(item);
          const title = typeof result?.title === "string" ? result.title : "搜索结果";
          const href = safeLink(result?.url);
          return <li key={index}>
            {href ? <a href={href} target="_blank" rel="noreferrer">{title}</a> : <span>{title}</span>}
            {typeof result?.summary === "string" && result.summary && <p>{result.summary}</p>}
          </li>;
        })}
      </ul>}
      {items && !items.length && <p className="tool-result-note">本次搜索没有找到结果。</p>}
      {experienceTool ? <ExperienceToolPreview call={call} ended={ended} />
        : continuation ? <p className="preview-query">{String(offer?.invitation ?? offer?.request ?? "")}</p>
        : search ? call.output === undefined && !call.error && <p className="tool-result-note">{call.durationMs === undefined && !ended ? "正在搜索…" : "未收到搜索结果。"}</p> : toolData}
    </CallDisclosure>
  );
}

function ConversationProcess({ showSummary, hasReply, elapsedMs, children }: {
  showSummary: boolean; hasReply: boolean; elapsedMs?: number; children: ReactNode;
}) {
  const [openOverride, setOpenOverride] = useState<boolean>();
  const label = showSummary ? (elapsedMs === undefined ? "研究过程" : `已工作 ${elapsedLabel(elapsedMs)}`) : undefined;
  return <div className="conversation-process">
    <Disclosure label={label} toggleClassName="conversation-process-toggle" open={openOverride ?? !hasReply} onOpenChange={setOpenOverride}>
      <div className="response-flow conversation-process-entries">{children}</div>
    </Disclosure>
  </div>;
}

// memo 避免工具/思考等事件触发时重解析整段 Markdown；流式正文变化时仍会重渲染。
const AssistantMessage = memo(function AssistantMessage({ text, streaming }: { text: string; streaming?: boolean }) {
  return (
    <div className={streaming ? "assistant-message is-streaming" : "assistant-message"}>
      <Markdown remarkPlugins={[remarkGfm]} disallowedElements={["img"]}
        components={{
          a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
          table: ({ node: _node, ...props }) => <div className="message-table"><table {...props} /></div>,
        }}>
        {text}
      </Markdown>
    </div>
  );
});

const examples = [
  {
    label: "人一定要找到自己热爱的事吗？",
    draft: "有些事我做着很开心，却从没想过要把它变成一件大事。身边总有人说要先找到热爱。我想聊聊，人一定要找到自己热爱的事吗？",
  },
  {
    label: "去外地工作，还是留在伴侣身边？",
    draft: "我拿到了很想要的外地工作，周五前得答复。伴侣刚在现在的城市找到一份喜欢的工作。如果我接下，至少一年只能异地。",
  },
  {
    label: "为什么总会想起没走的那条路？",
    draft: "我挺喜欢现在的生活，但有时还是会想，如果当初留在那座城，会过得怎么样。我想聊聊，为什么总会想起没走的那条路。",
  },
  {
    label: "如果每周多出三个小时，我会怎么用？",
    draft: "假如每周能多出三个小时，我想试着把它们分给独处、见朋友和做一件一直搁着的事。让我动手试几种分法，看看每种安排会留下什么。",
  },
];

function ModelPicker({ models, value, disabled, onChange }: {
  models: ModelOptions[];
  value?: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const current = models.find(({ id }) => id === value);
  const label = current?.name ?? (value ? "原模型已不可用" : "选择模型");

  useEffect(() => {
    if (!open) return;
    const options = menu.current?.querySelectorAll<HTMLButtonElement>("[role=option]");
    const selected = options?.[models.findIndex(({ id }) => id === value)];
    (selected ?? options?.[0])?.focus();
  }, [open, models, value]);

  function choose(id: string) {
    setOpen(false);
    trigger.current?.focus();
    if (id !== value) onChange(id);
  }

  return <div className="model-picker-wrap" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={(event) => {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    trigger.current?.focus();
    setOpen(false);
  }}>
    <button type="button" ref={trigger} className="model-picker" aria-label="选择模型" aria-haspopup="listbox"
      aria-expanded={open} aria-controls="model-picker-menu" disabled={disabled}
      onClick={() => setOpen((currentOpen) => !currentOpen)} onKeyDown={(event) => {
        if (open || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
        event.preventDefault();
        setOpen(true);
      }}>
      <span>{label}</span><Icon name="chevron" size={12} />
    </button>
    <div id="model-picker-menu" ref={menu} className="model-menu" role="listbox" aria-label="选择模型"
      hidden={!open || disabled} onKeyDown={(event) => {
        const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=option]"));
        const at = options.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === "ArrowDown" ? (at + 1) % options.length
          : event.key === "ArrowUp" ? (at - 1 + options.length) % options.length
            : event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : undefined;
        if (next === undefined) return;
        event.preventDefault();
        options[next]?.focus();
      }}>
      {models.map(({ id, name }) => <button key={id} type="button" role="option" aria-selected={id === value}
        tabIndex={-1} onClick={() => choose(id)}>
        <span>{name}</span>
        {id === value && <Icon name="check" size={13} />}
      </button>)}
    </div>
  </div>;
}

function ReasoningPicker({ options, value, disabled, onChange }: {
  options: ModelOptions;
  value: string | null;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [dragRatio, setDragRatio] = useState<number>();
  const [dragging, setDragging] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const pointerOrigin = useRef<{ x: number; y: number } | undefined>(undefined);
  useEffect(() => {
    if (!open) {
      setDragRatio(undefined);
      setDragging(false);
    }
  }, [open]);
  const levels = options.reasoningLevels;
  const selected = levels.findIndex(({ id }) => id === value);
  const defaultIndex = levels.findIndex(({ id }) => id === options.defaultReasoningLevel);
  const index = selected >= 0 ? selected : Math.max(0, defaultIndex);
  const label = selected >= 0 ? levels[selected].label : "档位已不可用";
  const steps = Math.max(1, levels.length - 1);
  const ratio = dragRatio ?? index / steps;
  const previewIndex = Math.round(ratio * steps);
  const previewLevel = levels[Math.min(levels.length - 1, previewIndex)];

  function ratioAt(clientX: number) {
    const rect = slider.current?.getBoundingClientRect();
    if (!rect || rect.width <= 28) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left - 14) / (rect.width - 28)));
  }

  function preview(next: number) {
    setDragRatio(next);
    const level = levels[Math.round(next * steps)];
    if (level && level.id !== value) onChange(level.id);
  }

  function release(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    pointerOrigin.current = undefined;
    setDragging(false);
    setDragRatio(undefined);
  }

  return (
    <div className="reasoning-picker" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (event.key !== "Escape" || !open) return;
      event.stopPropagation();
      trigger.current?.focus();
      setOpen(false);
    }}>
      <button type="button" ref={trigger} className="reasoning-trigger" aria-expanded={open}
        aria-controls="reasoning-popover" disabled={disabled} onClick={() => setOpen((current) => !current)}>
        <span>思考强度</span><strong>{label}</strong><Icon name="chevron" size={12} />
      </button>
      <div id="reasoning-popover" className="reasoning-popover" hidden={!open || disabled}>
        <div className="reasoning-heading">
          <div><span>思考强度</span> <strong key={label} className="reasoning-value">{label}</strong></div>
        </div>
        {levels.length > 1 && <div id="reasoning-slider" ref={slider} className="reasoning-slider" role="slider"
          tabIndex={disabled ? -1 : 0} aria-label="思考强度档位" aria-orientation="horizontal"
          aria-valuemin={0} aria-valuemax={levels.length - 1} aria-valuenow={previewIndex}
          aria-valuetext={previewLevel?.label ?? label} data-dragging={dragging}
          onPointerDown={(event) => {
            if (disabled) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            pointerOrigin.current = { x: event.clientX, y: event.clientY };
            setDragging(false);
            preview(ratioAt(event.clientX));
          }}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const origin = pointerOrigin.current;
            const distance = origin ? Math.hypot(event.clientX - origin.x, event.clientY - origin.y) : 0;
            if (!dragging && distance > 4) {
              setDragging(true);
              preview(ratioAt(event.clientX));
            } else if (dragging) {
              preview(ratioAt(event.clientX));
            }
          }}
          onPointerUp={release} onPointerCancel={release}
          onKeyDown={(event) => {
            const next = event.key === "Home" ? 0 : event.key === "End" ? levels.length - 1
              : event.key === "ArrowRight" || event.key === "ArrowUp" ? Math.min(levels.length - 1, index + 1)
                : event.key === "ArrowLeft" || event.key === "ArrowDown" ? Math.max(0, index - 1) : undefined;
            if (next === undefined) return;
            event.preventDefault();
            const level = levels[next];
            if (level) onChange(level.id);
          }}>
          <div className="reasoning-track" aria-hidden="true">
            <span className="reasoning-track-fill" style={{ width: `${ratio * 100}%` }} />
            {levels.map((level, tick) => tick > 0 && tick < levels.length - 1
              ? <span key={level.id} className="reasoning-tick"
                data-passed={tick / steps <= ratio} style={{ left: `${(tick / steps) * 100}%` }} />
              : null)}
          </div>
          <span className="reasoning-thumb" aria-hidden="true"
            style={{ left: `calc((100% - 28px) * ${ratio})` }} />
        </div>}
      </div>
    </div>
  );
}

function conversationPath(id: string) {
  return `/api/conversations?id=${encodeURIComponent(id)}`;
}

function replaceActiveConversation(id?: string) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("conversation", id);
  else url.searchParams.delete("conversation");
  window.history.replaceState(null, "", url);
}

export function Workbench({ modelCatalog, zhihuReady, accountId, connected, checkingConnection, connectionError, sessionExpired, onReconnect, cacheError, onLogout }: {
  modelCatalog: ModelCatalog; zhihuReady: boolean; accountId: string; connected: boolean;
  checkingConnection: boolean; connectionError: string; sessionExpired: boolean; onReconnect: () => void;
  cacheError: string; onLogout: () => void;
}) {
  const configuredModel = modelCatalog.models.find(({ id }) => id === modelCatalog.defaultId) ?? modelCatalog.models[0];
  const [liveChat, dispatch] = useReducer(reduceChat, { turns: [] });
  const [replayView, setReplayView] = useState<ReplayView>();
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState("");
  const replaySession = useRef<{
    controller: AbortController; player?: ReturnType<typeof replayPlayer>;
    sidebarOpen: boolean; sidebarView: SidebarView;
  } | null>(null);
  const replayToggle = useRef<HTMLButtonElement>(null);
  const replayControl = useRef<HTMLButtonElement>(null);
  const chat = replayView?.chat ?? liveChat;
  const readOnly = Boolean(replayView || replayLoading);
  const [draft, setDraft] = useState("");
  const [letterEntering, setLetterEntering] = useState(false);
  const [exampleIndex, setExampleIndex] = useState(0);
  const [selection, setSelection] = useState(() => configuredModel ? configuredSelection(configuredModel) : undefined);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const browserSelection = useRef<ModelSelection | undefined>(selection);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<ConversationSummary[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [localError, setLocalError] = useState("");
  const [deletionNotice, setDeletionNotice] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [opening, setOpening] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [answerError, setAnswerError] = useState("");
  const [activeInteraction, setActiveInteraction] = useState<string>();
  const [streaming, setStreaming] = useState(false);
  const [answerSubmitting, setAnswerSubmitting] = useState(false);
  const [questionDrafts, setQuestionDrafts] = useState<Record<string, QuestionDraft>>({});
  const [stopping, setStopping] = useState(false);
  const [remoteRunning, setRemoteRunning] = useState(false);
  const [selectedNode, setSelectedNode] = useState<string>();
  const [experienceFocus, setExperienceFocus] = useState<{ nodeId: string; experienceId: string }>();
  const [simulationPending, setSimulationPending] = useState<ReadonlySet<string>>(new Set());
  const [simulationErrors, setSimulationErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const simulationRequests = useRef(new Map<string, AbortController>());
  const deletedConversations = useRef(new Set<string>());
  const queuedDeletions = useRef(new Set<string>());
  const deletionSync = useRef<Promise<void> | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [questionJump, setQuestionJump] = useState(0);
  const [sidebarView, setSidebarView] = useState<SidebarView>("conversation");
  const agentStatusOpen = sidebarView === "agent";
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const agentStatusToggle = useRef<HTMLButtonElement>(null);
  const historyToggle = useRef<HTMLButtonElement>(null);
  const conversationToggle = useRef<HTMLButtonElement>(null);
  const conversationCollapse = useRef<HTMLButtonElement>(null);
  const questionRow = useRef<HTMLDivElement>(null);
  const focusQuestion = useRef(false);
  const historyRequest = useRef(0);
  const detailRequest = useRef(0);
  const viewId = useRef<string | undefined>(undefined);
  const viewRevision = useRef(-1);
  const nextTurn = useRef(0);
  const sending = useRef(false);
  const localRun = useRef<{ controller: AbortController; conversationId?: string; runId?: string; stopRequested?: boolean; experiences: boolean } | null>(null);
  const follow = useRef(true);
  const latest = chat.turns.at(-1);
  const answeredInConversation = useMemo(() => new Set(chat.turns.flatMap(({ canvasSubmission }) =>
    canvasSubmission?.type === "question" ? [canvasSubmission.id] : [])), [chat.turns]);
  const visibleStreaming = replayView ? Boolean(replayView.streaming) : streaming;
  const activeModel = visibleStreaming && latest?.status === "running"
    ? latest.entries.findLast((entry): entry is ModelCall => entry.kind === "model" && entry.durationMs === undefined)
    : undefined;
  const preparingTool = activeModel?.streamPhase === "tool_arguments";
  const liveDrafts = preparingTool || activeModel?.streamPhase === "finishing" ? activeModel?.drafts : undefined;
  const draftActivity = liveDrafts ? modelDraftActivity(liveDrafts) : undefined;
  const isThinking = Boolean(activeModel?.streamedThought && !activeModel.streamPhase);
  const modelActivity = liveDrafts ? modelDraftActivity(liveDrafts)
    : preparingTool ? "正在准备工具调用" : isThinking ? "正在思考" : undefined;
  const pending = visibleStreaming || (!replayView && remoteRunning);
  // 缓存派生草稿路径，侧栏等无关状态变化时不重算；流事件仍会触发（chat 引用变化）。
  const draftPaths = useMemo(() => (pending ? visibleDraftPaths(chat) : undefined), [pending, chat]);
  const simulation = chat.simulation;
  const { modelUsage, lastContext } = useMemo(() => {
    const calls = chat.turns.flatMap(completedModelCalls);
    const latestRequest = calls.findLast((call) => contextTokens(call) !== undefined);
    return {
      modelUsage: summarizeModelUsage(simulation ? [...calls, ...simulationModelUsage(simulation)] : calls),
      lastContext: latestRequest && contextTokens(latestRequest),
    };
  }, [chat.turns, simulation]);
  const experiences = chat.experiences;
  const cardResearch = Boolean(replayView || experiences || (latest && !chat.canvas && !simulation));
  const experience = simulation?.nodes.find(({ id }) => id === experienceFocus?.nodeId)?.experiences
    .find(({ id }) => id === experienceFocus?.experienceId);
  const canStop = replayView ? visibleStreaming : connected && (streaming || remoteRunning || Boolean(liveChat.activeRunId));
  const visibleStopping = replayView ? replayView.stopping : stopping;
  const waiting = latest?.status === "waiting" ? latest.waiting : undefined;
  const inResearch = Boolean(replayView || latest || chat.canvas);
  const legacyResearch = Boolean(chat.canvas && !simulation && !experiences);
  const canvas = chat.canvas ?? emptyCanvas(defaultResearchTitle(chat.turns[0]?.message ?? ""));
  const questionNode = waiting ? waiting.nodeId ?? canvasRootId : undefined;
  const selected = selectedNode && canvasNodeTitle(canvas, selectedNode) ? selectedNode : undefined;
  const model = modelCatalog.models.find(({ id }) => id === selection?.modelId);
  const reasoningOptions = model?.reasoningLevels.length ? model : undefined;
  const reasoningLevel = selection?.reasoningLevel ?? null;
  const invalidReasoning = reasoningLevel !== null && !model?.reasoningLevels.some(({ id }) => id === reasoningLevel);
  const canSend = !readOnly && connected && preferencesReady && Boolean(model) && !invalidReasoning;
  const selectionLocked = readOnly || !preferencesReady || opening || pending;
  const simulationOpening = simulationPending.size > 0;
  const busy = pending || opening || simulationOpening;
  const sendBlockedReason = readOnly ? "" : !connected
    ? checkingConnection ? "正在确认连接和登录状态，确认后即可发送。" : connectionError || "连接尚未确认，请重新连接后发送。"
    : !preferencesReady ? "正在读取模型偏好…"
      : !model ? modelCatalog.error ?? (modelCatalog.models.length ? "请选择一个可用模型后发送。" : "模型尚未配置。")
        : invalidReasoning ? "原来的思考档位已不可用，请选择新的档位。"
          : opening ? "正在打开对话，请稍候。"
            : pending ? "本轮正在处理，完成或停止后可发送下一条消息。"
              : simulationOpening ? "正在处理场景或对比，完成后可发送消息。" : "";
  const composerNotice = readOnly ? "" : sendBlockedReason || connectionError;
  const runState = waiting ? "waiting" : pending || simulationOpening ? "running" : undefined;
  const historyConversationId = liveChat.conversationId ?? localRun.current?.conversationId;
  const historyItem = historyItems.find(({ id }) => id === historyConversationId);
  const titleInfo = liveChat.titleInfo;
  const explorationTitle = titleInfo && (!historyItem || titleInfo.revision >= historyItem.revision)
    ? titleInfo.title : historyItem?.title ?? newExplorationTitle;
  // 渲染期间直接取 Date.now() 会让每次渲染产生不同时间；改为按会话切换缓存一次。
  const liveHistoryStamp = useMemo(() => Date.now(), [historyConversationId]);
  let historyView = historyItems;
  if (historyItem && historyItem.title !== explorationTitle) {
    historyView = historyItems.map((item) => item === historyItem ? { ...item, title: explorationTitle } : item);
  } else if (!historyItem && historyConversationId && liveChat.turns.length > 0 && !deletedConversations.current.has(historyConversationId)) {
    historyView = [{ id: historyConversationId, title: explorationTitle, updatedAt: liveHistoryStamp,
      revision: titleInfo?.revision ?? 0, status: streaming || remoteRunning ? "running"
        : liveChat.turns.at(-1)?.waiting ? "waiting" : "ready" }, ...historyItems];
  }

  useLayoutEffect(() => {
    if (!new URLSearchParams(window.location.search).has("conversation") &&
        window.matchMedia("(prefers-reduced-motion: no-preference)").matches) setLetterEntering(true);
  }, []);

  useEffect(() => {
    const saved = preferredModel();
    if (saved) {
      const resolved = concreteSelection(saved, modelCatalog.models);
      browserSelection.current = resolved;
      setSelection(resolved);
      if (resolved.reasoningLevel !== saved.reasoningLevel) rememberModel(resolved);
    } else if (browserSelection.current) {
      rememberModel(browserSelection.current);
    }
    setPreferencesReady(true);
  }, [modelCatalog]);

  useEffect(() => {
    if (!waiting?.id) return;
    setExperienceFocus(undefined);
    follow.current = true;
    if (!agentStatusOpen) setSidebarOpen(!waiting.canvasQuestionId || !window.matchMedia("(max-width: 850px)").matches);
  }, [waiting?.id]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!sidebarOpen || agentStatusOpen || !container) return;
    const form = questionRow.current;
    if (waiting?.id && form && (follow.current || focusQuestion.current)) {
      const y = container.scrollTop + form.getBoundingClientRect().top - container.getBoundingClientRect().top;
      container.scrollTop = Math.max(0, y - 12);
      if (focusQuestion.current) {
        focusQuestion.current = false;
        form.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true });
      }
    } else if (follow.current) {
      container.scrollTop = container.scrollHeight;
    }
  }, [chat.turns, sidebarOpen, waiting?.id, questionJump]);

  useEffect(() => {
    const id = new URL(window.location.href).searchParams.get("conversation");
    if (id && viewId.current !== id && !sending.current) void openConversation(id, false);
    else {
      setOpening(false);
      if (id && connected && !sending.current) void reconcile(id);
    }
    void refreshHistory();
    return () => { ++detailRequest.current; ++historyRequest.current; };
  }, [connected]);

  useEffect(() => () => {
    const playback = replaySession.current;
    replaySession.current = null;
    playback?.controller.abort();
    playback?.player?.pause();
    const request = localRun.current;
    localRun.current = null;
    request?.controller.abort();
    for (const controller of simulationRequests.current.values()) controller.abort();
    simulationRequests.current.clear();
  }, []);

  useEffect(() => {
    if (connected) return;
    const id = localRun.current?.conversationId;
    cancelCurrentRequests();
    setRemoteRunning(false);
    if (id) {
      viewId.current = id;
      dispatch({ type: "recover", conversationId: id });
      replaceActiveConversation(id);
      setLoadError("当前离线，联网后可同步已保存的进度。仍可新建或删除对话。");
    }
  }, [connected]);

  useEffect(() => {
    if (!connected || !remoteRunning || !liveChat.conversationId) return;
    const id = liveChat.conversationId;
    let ignore = false;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;

    async function update() {
      try {
        const conversation = await downloadConversation(id);
        if (ignore || viewId.current !== id) return;
        failures = 0;
        setLoadError("");
        applyDetail(conversation);
        if (conversation.status === "running") timer = setTimeout(update, 1300);
        else {
          setRemoteRunning(false);
          setStopping(false);
          void refreshHistory();
        }
      } catch (error) {
        if (!ignore && viewId.current === id) {
          if (error instanceof ApiRequestError && [401, 403, 404].includes(error.status)) {
            setLoadError(error.message);
            setRemoteRunning(false);
            setStopping(false);
            if (error.status === 404) {
              viewId.current = undefined;
              dispatch({ type: "recover" });
              replaceActiveConversation();
              dispatch({ type: "event", id: nextTurn.current, event: { type: "run.error", error: {
                code: "request_unconfirmed", message: "消息尚未确认送达，请重试。",
              } } });
            }
          } else {
            failures++;
            if (failures >= 3) {
              setRemoteRunning(false);
              setStopping(false);
              setLoadError("同步进度失败，运行状态暂未确认。可以重新同步或删除对话。");
            } else {
              setLoadError("连接中断，正在找回已保存的进度…");
              timer = setTimeout(update, 2500);
            }
          }
        }
      }
    }

    timer = setTimeout(update, 1300);
    return () => { ignore = true; clearTimeout(timer); };
  }, [connected, remoteRunning, liveChat.conversationId]);

  useEffect(() => {
    function refreshOnFocus() {
      void refreshHistory();
      const id = viewId.current;
      if (id && !sending.current && !simulationRequests.current.size) void reconcile(id);
    }
    if (connected) window.addEventListener("focus", refreshOnFocus);
    return () => window.removeEventListener("focus", refreshOnFocus);
  }, [connected]);

  function accountApi<T>(path: string, body?: object, method?: string, options?: { signal?: AbortSignal; timeoutMs?: number }) {
    return api<T>(path, body, method, accountId, options);
  }

  async function openReplay() {
    const id = liveChat.conversationId;
    if (!id || !liveChat.hasReplay || busy || sending.current || replaySession.current) return;
    const attempt = { controller: new AbortController(), sidebarOpen, sidebarView,
      player: undefined as ReturnType<typeof replayPlayer> | undefined };
    const revision = viewRevision.current;
    replaySession.current = attempt;
    setReplayLoading(true);
    setReplayError("");
    const current = () => replaySession.current === attempt && viewId.current === id && !deletedConversations.current.has(id);
    try {
      let replay: ProbeReplay | undefined;
      let downloaded = false;
      if (connected) {
        try {
          replay = await accountApi<ProbeReplay>(conversationPath(id) + "&replay=1", undefined, "GET",
            { signal: attempt.controller.signal });
          downloaded = true;
        } catch (error) {
          if (!current()) return;
          if (error instanceof ApiRequestError && [401, 403, 404].includes(error.status)) throw error;
          replay = await localReplay(accountId, id).catch(() => undefined);
          if (!replay) throw error;
        }
      } else {
        replay = await localReplay(accountId, id).catch(() => undefined);
        if (!replay) throw new Error("这段回放尚未保存到本机，联网后可查看。");
      }
      if (!current()) return;
      if (replay.version !== 1 || !replay.runs.length) throw new Error("这条探索暂无可播放的录制。");
      if (downloaded) void saveLocalReplay(accountId, id, revision, replay).catch(() => {});
      attempt.player = replayPlayer(replayTimeline(replay), (steps, reset) => {
        if (!current()) return;
        if (reset) {
          follow.current = true;
          focusQuestion.current = false;
        }
        setReplayView((view) => view && steps.reduce(applyReplayStep, reset
          ? { chat: { turns: [] }, pass: view.pass + 1, status: view.status, seekSnapshot: true }
          : view.seekSnapshot ? { ...view, seekSnapshot: false } : view));
      }, (status) => {
        if (current()) setReplayView((view) => view && { ...view, status });
      });
      setHistoryOpen(false);
      setSidebarView("conversation");
      setSidebarOpen(!window.matchMedia("(max-width: 850px)").matches);
      follow.current = true;
      focusQuestion.current = false;
      setReplayView({ chat: { turns: [] }, pass: 1, status: "playing" });
      attempt.player.play();
      window.requestAnimationFrame(() => { if (current()) replayControl.current?.focus(); });
    } catch (error) {
      if (!current()) return;
      exitReplay(false);
      setReplayError(error instanceof Error ? error.message : "无法打开任务回放，请重试。");
    } finally {
      if (replaySession.current === attempt || !replaySession.current) setReplayLoading(false);
    }
  }

  function exitReplay(focus = true) {
    const attempt = replaySession.current;
    replaySession.current = null;
    attempt?.controller.abort();
    attempt?.player?.pause();
    setReplayView(undefined);
    setReplayLoading(false);
    setReplayError("");
    if (!attempt) return;
    setSidebarOpen(attempt.sidebarOpen);
    setSidebarView(attempt.sidebarView);
    if (focus) window.requestAnimationFrame(() => replayToggle.current?.focus());
  }

  async function downloadConversation(id: string) {
    const { conversation } = await accountApi<{ conversation: ConversationDetail }>(conversationPath(id));
    if (deletedConversations.current.has(id)) throw new ApiRequestError(404, "conversation_missing", "这条对话已删除。");
    await saveLocalConversation(accountId, conversation)
      .catch(() => setLocalError("无法保存到本机，联网后仍可查看。"));
    return conversation;
  }

  async function reconcile(id: string) {
    if (!connected) return;
    const attempt = detailRequest.current;
    try {
      const conversation = await downloadConversation(id);
      if (attempt === detailRequest.current && viewId.current === id && !sending.current && !simulationRequests.current.size) {
        setLoadError("");
        applyDetail(conversation);
      }
    } catch (error) {
      if (attempt !== detailRequest.current || viewId.current !== id || sending.current || simulationRequests.current.size) return;
      if (error instanceof ApiRequestError && error.status === 404) {
        startOver(false);
        setLoadError("这条探索记录已删除。");
      } else {
        setRemoteRunning(false);
        setStopping(false);
        setLoadError(error instanceof Error ? error.message : "同步失败，请重试。");
      }
    }
  }

  function applyDetail(conversation: ConversationDetail) {
    if (deletedConversations.current.has(conversation.id) || viewId.current !== conversation.id || conversation.revision < viewRevision.current) return;
    viewRevision.current = conversation.revision;
    dispatch({ type: "restore", detail: conversation });
    nextTurn.current = conversation.turns.length;
    setRemoteRunning(connected && conversation.status === "running");
  }

  function restore(conversation: ConversationDetail) {
    viewId.current = conversation.id;
    viewRevision.current = -1;
    applyDetail(conversation);
    const saved = pendingModel(conversation.id) ?? conversation.modelSelection ?? browserSelection.current;
    setSelection(saved && concreteSelection(saved, modelCatalog.models));
    setStopping(false);
    setSelectedNode(undefined);
    setExperienceFocus(undefined);
    setSimulationErrors(new Map());
    setSidebarOpen(true);
    setDraft("");
    setAnswerError("");
    setActiveInteraction(undefined);
    setSidebarView("conversation");
    follow.current = true;
    replaceActiveConversation(conversation.id);
  }

  async function refreshHistory() {
    const request = ++historyRequest.current;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const cached = await localManifest(accountId).catch(() => undefined);
      for (const id of cached?.removed ?? []) deletedConversations.current.add(id);
      if (cached && request === historyRequest.current) setHistoryItems(cached.conversations.filter(({ id }) => !deletedConversations.current.has(id)));
      if (!connected) return;
      await flushDeletions();
      const data = await accountApi<HistoryManifest>("/api/conversations");
      const manifest = await saveManifest(accountId, data).catch(() => {
        setLocalError("无法保存到本机，联网后仍可查看。");
        return data;
      });
      if (request === historyRequest.current) setHistoryItems(manifest.conversations.filter(({ id }) => !deletedConversations.current.has(id)));
    } catch (error) {
      if (request === historyRequest.current) {
        setHistoryError("同步失败，正在显示本机已保存的历史。");
      }
    } finally {
      if (request === historyRequest.current) setHistoryLoading(false);
    }
  }

  function closeHistory() {
    setHistoryOpen(false);
    historyToggle.current?.focus();
  }

  async function openConversation(id: string, fromHistory = true) {
    if (deletedConversations.current.has(id)) return;
    startOver(false);
    viewId.current = id;
    viewRevision.current = -1;
    const attempt = ++detailRequest.current;
    setOpening(true);
    setHistoryError("");
    let hasLocal = false;
    try {
      const local = await localConversation(accountId, id).catch(() => undefined);
      if (attempt !== detailRequest.current) return;
      if (local) {
        hasLocal = true;
        setLoadError("");
        restore(local);
        if (fromHistory) closeHistory();
      }
      if (!connected) {
        if (!local) throw new Error("这条探索记录尚未保存到本机，联网后可打开。");
        return;
      }
      const conversation = await downloadConversation(id);
      if (attempt !== detailRequest.current) return;
      setLoadError("");
      if (hasLocal) applyDetail(conversation);
      else restore(conversation);
      if (fromHistory) closeHistory();
    } catch (error) {
      if (attempt !== detailRequest.current) return;
      if (hasLocal && error instanceof ApiRequestError && error.status === 404) startOver(false);
      const message = hasLocal && !(error instanceof ApiRequestError && error.status === 404)
        ? "同步失败，正在显示本机已保存的历史。"
        : error instanceof Error ? error.message : "无法打开这条探索记录。";
      if (fromHistory && !hasLocal) setHistoryError(message);
      else setLoadError(message);
    } finally {
      if (attempt === detailRequest.current) setOpening(false);
    }
  }

  async function renameConversation(id: string, newTitle: string) {
    const { conversation } = await accountApi<{ conversation: ConversationSummary }>("/api/conversations", { id, title: newTitle }, "PATCH");
    dispatch({ type: "rename", conversation });
    setHistoryItems((items) => items.map((item) => item.id === id ? conversation : item)
      .sort((a, b) => b.updatedAt - a.updatedAt));
    await Promise.all([reconcile(id), refreshHistory()]);
  }

  async function deleteConversation(id: string) {
    deletedConversations.current.add(id);
    queuedDeletions.current.add(id);
    ++historyRequest.current;
    clearPendingModel(id);
    setHistoryItems((items) => items.filter((item) => item.id !== id));
    if (chat.conversationId === id || viewId.current === id || localRun.current?.conversationId === id) startOver(false);
    setDeletionNotice(connected ? "已从本机移除，正在同步删除。" : "已从本机移除，联网后同步删除。");
    void deleteLocalConversation(accountId, id).catch(() => {
      setLocalError("删除请求暂存在当前页面，本机存储恢复后可保存。请保持页面打开至同步完成。");
    }).then(() => flushDeletions()).then(() => refreshHistory());
  }

  function flushDeletions() {
    if (!connected) return Promise.resolve();
    if (deletionSync.current) return deletionSync.current;
    const sync = async () => {
      const cached = await localManifest(accountId).catch(() => undefined);
      for (const id of cached?.pendingDeletes ?? []) queuedDeletions.current.add(id);
      for (const id of queuedDeletions.current) {
        try {
          await accountApi("/api/conversations", { id }, "DELETE");
        } catch (error) {
          if (!(error instanceof ApiRequestError) || error.status !== 404) {
            setDeletionNotice("已从本机移除，服务端删除尚未确认，联网后会继续同步。");
            continue;
          }
        }
        queuedDeletions.current.delete(id);
        setLocalError((previous) => previous.startsWith("删除请求暂存在") ? "" : previous);
        await confirmConversationDeletion(accountId, id).catch(() => setLocalError("本机删除状态尚未保存，联网后会重新核对。"));
      }
      if (!queuedDeletions.current.size) setDeletionNotice("");
    };
    const task = sync().finally(() => { deletionSync.current = null; });
    deletionSync.current = task;
    return task;
  }

  function cancelCurrentRequests() {
    const request = localRun.current;
    localRun.current = null;
    request?.controller.abort();
    for (const controller of simulationRequests.current.values()) controller.abort();
    simulationRequests.current.clear();
    sending.current = false;
    setStreaming(false);
    setAnswerSubmitting(false);
    setStopping(false);
    setSimulationPending(new Set());
  }

  async function streamTurn(id: number, payload: { conversationId?: string } & Record<string, unknown>, answering: boolean) {
    const viewAttempt = detailRequest.current;
    const request: NonNullable<typeof localRun.current> = {
      controller: new AbortController(), experiences: payload.mode === "experiences" || Boolean(chat.experiences),
    };
    localRun.current = request;
    sending.current = true;
    setStreaming(true);
    setAnswerSubmitting(answering);
    let started = false;
    let turnId = id;
    let recovering = false;
    const operationId = crypto.randomUUID();
    const target = payload.conversationId ?? operationId;
    const openOnError = !request.experiences || payload.mode === "experiences";
    request.conversationId = target;
    try {
      await readProbe({ ...payload, operationId, streamDetails: true }, request.controller.signal, (update) => {
        if (localRun.current !== request || deletedConversations.current.has(target)) return;
        if (update.type === "run.start") {
          if (update.message) {
            turnId = ++nextTurn.current;
            dispatch({ type: "submit", id: turnId, message: update.message });
          }
          setAnswerSubmitting(false);
          started = true;
          request.conversationId = update.conversationId;
          request.runId = update.runId;
          viewId.current = update.conversationId;
          if ((!answering || update.message) && selection) clearPendingModel(update.conversationId, selection);
          replaceActiveConversation(update.conversationId);
        }
        if (update.type === "run.error" && openOnError) setSidebarOpen(true);
        dispatch({ type: "event", id: turnId, event: update });
      }, "/api/probe", accountId);
    } catch (error) {
      if (localRun.current !== request) return;
      const message = error instanceof ProbeRequestError ? error.message : "读取调用结果失败，请检查连接。";
      recovering = !request.stopRequested && (started || !(error instanceof ProbeRequestError) || error.code.startsWith("stream_") || error.code === "operation_duplicate");
      if (request.stopRequested && (started || !answering)) dispatch({ type: "event", id: turnId, event: { type: "run.stopped" } });
      if (recovering) {
        viewId.current = target;
        replaceActiveConversation(target);
        dispatch({ type: "recover", conversationId: target });
        setRemoteRunning(true);
        setLoadError("连接中断，正在找回已保存的进度…");
      } else if (!request.stopRequested && answering) setAnswerError(message);
      else if (!request.stopRequested) {
        if (openOnError) setSidebarOpen(true);
        dispatch({ type: "event", id, event: { type: "run.error", error: {
          code: "request_unconfirmed", message,
        } } });
      }
    } finally {
      if (localRun.current !== request) return;
      localRun.current = null;
      sending.current = false;
      setStreaming(false);
      setAnswerSubmitting(false);
      setStopping(false);
      if (!recovering && (started || !payload.conversationId || request.stopRequested)) {
        if (!started && !payload.conversationId) {
          void downloadConversation(target).then((detail) => {
            if (viewAttempt === detailRequest.current && viewId.current === undefined && nextTurn.current === id && !sending.current) restore(detail);
          }).catch(() => {});
        } else {
          void reconcile(target);
        }
      }
      void refreshHistory();
    }
  }

  async function stopRun() {
    if (stopping || replaySession.current) return;
    const attempt = detailRequest.current;
    const request = localRun.current;
    const conversationId = request?.conversationId ?? chat.conversationId;
    if (!conversationId) return;
    setStopping(true);
    setLoadError("");
    try {
      const runId = request?.runId ?? chat.activeRunId ?? (await downloadConversation(conversationId)).activeRunId;
      if (!runId) {
        setStopping(false);
        return;
      }
      await accountApi("/api/probe", { conversationId, runId }, "DELETE");
      if (attempt !== detailRequest.current) return;
      if (request && localRun.current === request) {
        request.stopRequested = true;
        // Keep the experiences stream open through its terminal frame and recording commit.
        if (!request.experiences) request.controller.abort();
      } else if (viewId.current === conversationId) {
        setStopping(false);
        void reconcile(conversationId);
      }
    } catch (error) {
      if (attempt !== detailRequest.current || (request && request !== localRun.current)) return;
      setStopping(false);
      setLoadError(error instanceof Error ? error.message : "停止失败，请重试。");
    }
  }

  async function startTurn(message: string, nodeId?: string) {
    if (!message || !model || !canSend || replaySession.current || sending.current || simulationRequests.current.size || remoteRunning || opening) return;
    if (waiting) {
      answerQuestions({}, message);
      return;
    }
    const id = ++nextTurn.current;
    follow.current = true;
    setLoadError("");
    setSidebarOpen(Boolean(chat.conversationId) || !window.matchMedia("(max-width: 850px)").matches);
    dispatch({ type: "submit", id, message });
    await streamTurn(id, {
      message, conversationId: chat.conversationId, modelId: model.id, reasoningLevel: reasoningLevel ?? undefined, nodeId,
      ...(!chat.conversationId && { mode: "experiences" }),
    }, false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || !canSend || busy) return;
    setDraft("");
    const continuation = !waiting && experiences?.continuations?.findLast(({ response }) => response === undefined);
    if (continuation && confirmsContinuation(message)) {
      submitCanvasAction({ type: "continue_exploration", id: continuation.id, version: continuation.version });
      return;
    }
    void startTurn(message, simulation || cardResearch ? undefined : selected);
  }

  function focusExperience(focus: { nodeId: string; experienceId: string }) {
    setExperienceFocus(focus);
    setSidebarOpen(true);
    setSidebarView("conversation");
    void simulationRequest(focus.experienceId, "compare", focus);
  }

  async function simulationRequest(key: string, action: "expand" | "search" | "compare", fields: object) {
    const id = chat.conversationId;
    if (!id || !connected || pending || opening || sending.current || simulationRequests.current.size
      || (action !== "search" && !canSend)) return;
    const requestKey = id + "/" + key;
    if (simulationRequests.current.has(requestKey)) return;
    const controller = new AbortController();
    simulationRequests.current.set(requestKey, controller);
    setSimulationPending((old) => new Set(old).add(key));
    setSimulationErrors((old) => { const next = new Map(old); next.delete(key); return next; });
    const payload = { conversationId: id, operationId: crypto.randomUUID(),
      modelId: model?.id, reasoningLevel: reasoningLevel ?? undefined, ...fields };
    try {
      if (action === "compare") {
        const result = await accountApi<{ simulation: SimulationView }>("/api/probe/compare", payload, "POST", { signal: controller.signal, timeoutMs: simulationRequestTimeoutMs });
        if (simulationRequests.current.get(requestKey) !== controller) return;
        dispatch({ type: "simulation", conversationId: id, simulation: result.simulation });
      } else {
        await readProbe({ ...payload, action }, controller.signal, (event) => {
          if (simulationRequests.current.get(requestKey) !== controller) return;
          if (event.type === "simulation.update") {
            dispatch({ type: "simulation", conversationId: id, simulation: event.simulation });
          }
          if (event.type === "run.error") throw new ProbeRequestError(event.error.code, event.error.message);
        }, "/api/probe/expand", accountId, { connect: 20_000, idle: 75_000, total: simulationRequestTimeoutMs });
      }
    } catch (error) {
      if (simulationRequests.current.get(requestKey) !== controller) return;
      setSimulationErrors((old) => new Map(old).set(key, error instanceof Error ? error.message : "请求未完成，请重试。"));
    } finally {
      if (simulationRequests.current.get(requestKey) !== controller) return;
      simulationRequests.current.delete(requestKey);
      setSimulationPending((old) => { const next = new Set(old); next.delete(key); return next; });
      void reconcile(id);
      void refreshHistory();
    }
  }

  function expandScene(nodeId: string, choice: SimulationChoice) {
    void simulationRequest(choice.id, "expand", { nodeId, choiceId: choice.id });
  }

  function selectNode(id: string) {
    setSelectedNode(id);
    if (id === questionNode) showQuestion();
    else setSidebarOpen(false);
  }

  function showQuestion() {
    if (!waiting) return;
    setSidebarView("conversation");
    if (!waiting.canvasQuestionId) {
      focusQuestion.current = true;
      setSidebarOpen(true);
    } else if (window.matchMedia("(max-width: 850px)").matches) {
      setSidebarOpen(false);
    }
    setQuestionJump((count) => count + 1);
  }

  function collapseSidebar() {
    if (!inResearch) {
      setSidebarView("conversation");
      setSidebarOpen(false);
      agentStatusToggle.current?.focus();
      return;
    }
    setSidebarOpen(false);
    window.requestAnimationFrame(() => conversationToggle.current?.focus());
  }

  function answerQuestions(answers: QuestionAnswers, message?: string) {
    if (replaySession.current || !connected || !chat.conversationId || !latest || !waiting || sending.current || opening || simulationOpening) return;
    setAnswerError("");
    setActiveInteraction(waiting.canvasQuestionId);
    follow.current = true;
    void streamTurn(latest.id, { conversationId: chat.conversationId, questionId: waiting.id, answers, ...(message && { message }) }, true);
  }

  function submitCanvasAction(action: CanvasAction) {
    const resuming = action.type === "answer" && waiting?.canvasQuestionId === action.id;
    if (replaySession.current || !chat.conversationId || !latest || !connected || busy || sending.current ||
      (waiting ? !resuming : !canSend)) return;
    setActiveInteraction(action.id);
    setAnswerError("");
    follow.current = true;
    setSidebarView("conversation");
    setSidebarOpen(true);
    void streamTurn(latest.id, { conversationId: chat.conversationId, canvasAction: action,
      modelId: model?.id, reasoningLevel: reasoningLevel ?? undefined }, true);
  }

  function questionDraftFor(question: CanvasQuestion) {
    return questionDrafts[questionDraftKey(question)] ?? emptyQuestionDraft;
  }

  function updateQuestionDraft(question: CanvasQuestion, next: QuestionDraft) {
    setQuestionDrafts((previous) => {
      const key = questionDraftKey(question);
      const entries = Object.entries(previous).filter(([existing]) => existing !== key);
      entries.push([key, next]);
      // 草稿只增不减会随长会话累积，仅保留最近的草稿。
      return Object.fromEntries(entries.slice(-50));
    });
  }

  function startOver(focus = true) {
    exitReplay(false);
    cancelCurrentRequests();
    ++detailRequest.current;
    viewId.current = undefined;
    viewRevision.current = -1;
    setOpening(false);
    dispatch({ type: "reset" });
    replaceActiveConversation();
    setSelection(browserSelection.current);
    setRemoteRunning(false);
    setStopping(false);
    setSelectedNode(undefined);
    setExperienceFocus(undefined);
    setSimulationErrors(new Map());
    setSidebarOpen(false);
    setLoadError("");
    setAnswerError("");
    setQuestionDrafts({});
    setActiveInteraction(undefined);
    setSidebarView("conversation");
    setDraft("");
    setLetterEntering(false);
    nextTurn.current = 0;
    follow.current = true;
    if (focus) inputRef.current?.focus();
  }

  function changeSelection(next: ModelSelection) {
    if (selectionLocked || sending.current) return;
    setSelection(next);
    browserSelection.current = next;
    rememberModel(next, chat.conversationId);
  }

  function openAgentStatus() {
    setLetterEntering(false);
    setSidebarView("agent");
    setSidebarOpen(true);
  }

  const replay = replaySession.current?.player;
  return (
    <div className={inResearch ? `workbench canvas-workbench${cardResearch ? " experience-workbench" : ""}` : "workbench"} onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      if (historyOpen) closeHistory();
      else if (sidebarOpen) collapseSidebar();
      else if (readOnly) exitReplay();
      else setSelectedNode(undefined);
    }}>
      <header className="workbench-header">
        <div className="workspace-nav">
          <a className="wordmark" href="/" aria-label="PathLab 首页">PathLab<span>.</span></a>
          <span className="wordmark-cn">路径实验室</span>
          <span className="header-divider" aria-hidden="true" />
          <button className="toolbar-button history-toggle" type="button" ref={historyToggle}
            aria-expanded={historyOpen} aria-controls="research-history" aria-label="探索记录" title="探索记录" onClick={() => {
              if (historyOpen) closeHistory();
              else {
                setHistoryOpen(true);
                void refreshHistory();
              }
            }}>
            <Icon name="history" /> <span>探索记录</span>
          </button>
        </div>
        <div className="top-actions">
          {!replayView && runState && <span className="run-indicator" role="status" aria-live="polite" data-state={runState}>
            <span className="run-dot" aria-hidden="true" />
            <span className="run-text">{waiting ? "等待你的回答" : modelActivity ?? (
              cardResearch ? "正在探索" : simulationOpening && !pending ? "正在展开一条路" : "正在研究"
            )}</span>
          </span>}
          {(inResearch || loadError) && <button className="toolbar-button new-chat" type="button" onClick={() => startOver()}
            aria-label="新建探索" title="新建探索">
            <Icon name="new" /> <span>新建探索</span>
          </button>}
          <button className="toolbar-button agent-status-toggle" type="button" ref={agentStatusToggle} aria-expanded={agentStatusOpen}
            aria-controls="agent-status-panel" aria-label="Agent 状态" title="Agent 状态"
            onClick={() => {
              setLetterEntering(false);
              if (agentStatusOpen) setSidebarView("conversation");
              else openAgentStatus();
            }}>
            <Icon name="trace" /> <span>Agent 状态</span>
          </button>
          {!connected && <span className="offline-label" role="status">{checkingConnection ? "正在连接" : sessionExpired ? "登录已失效" : "连接未确认"}</span>}
          <SignOut onLogout={() => { exitReplay(false); onLogout(); }} />
        </div>
        <span className="workbench-progress" data-active={busy && !replayView} aria-hidden="true" />
      </header>
      <div className="workbench-layout">
        {historyOpen && <button type="button" className="drawer-scrim" aria-label="关闭探索记录" onClick={closeHistory} />}
        <main className="workbench-main" aria-busy={cardResearch ? opening : busy}>
          {cardResearch && <div className="experience-pane">
            <ExperienceGallery key={replayView ? "replay-" + replayView.pass : chat.conversationId ?? "new"}
              collection={experiences ?? { query: chat.turns[0]?.message ?? "", revision: 0, groups: [], items: [], order: [] }}
              title={replayView ? chat.titleInfo?.title ?? newExplorationTitle : explorationTitle}
              draftPaths={draftPaths}
              draftFallbacks={chat.canvasDrafts?.kinds}
              draftedTitles={chat.draftedTitles}
              snapshot={replayView?.seekSnapshot} paused={replayView?.status === "paused"}
              activity={pending && latest?.status === "running"
                ? draftActivity ?? experienceActivity(latest.entries, activeModel) : undefined}
              failed={latest?.status === "error" || latest?.status === "stopped"}
              waitingQuestion={waiting?.canvasQuestionId} questionJump={questionJump}
              canInteract={!readOnly && !busy && (waiting?.canvasQuestionId ? connected : canSend)}
              activeInteraction={replayView ? replayView.answer?.interactionId : activeInteraction}
              interactionError={replayView ? "" : answerError} submitting={replayView ? Boolean(replayView.answer) : answerSubmitting}
              questionDraft={questionDraftFor} onQuestionDraft={updateQuestionDraft}
              onSubmit={submitCanvasAction} onSkip={() => answerQuestions({})} />
            {(liveChat.hasReplay || replayView) && <ReplayControls
              session={replayView && replay ? { player: replay, status: replayView.status } : undefined}
              entryRef={replayToggle} playButtonRef={replayControl} loading={replayLoading} disabled={busy}
              error={replayError} onOpen={() => { void openReplay(); }} onExit={() => exitReplay()} />}
          </div>}
          {simulation && <SimulationCanvas key={chat.conversationId} simulation={simulation} waiting={Boolean(waiting)}
            enabled={canSend && !busy} pending={simulationPending} errors={simulationErrors}
            onExpand={expandScene} onSearch={(nodeId) => { void simulationRequest(nodeId, "search", { nodeId }); }}
            onExperience={focusExperience} />}
          {inResearch && !simulation && !cardResearch && <IdeaCanvas key={chat.conversationId ?? "new"} canvas={canvas}
            selected={selected} questionNode={questionNode} running={pending} onSelect={selectNode} />}
          {inResearch && !simulation && !cardResearch && selected && !sidebarOpen && <CanvasDetail canvas={canvas} selected={selected}
            busy={pending || Boolean(waiting) || !canSend || opening || !chat.conversationId}
            onClose={() => setSelectedNode(undefined)} onSelect={selectNode}
            onFollow={(id, title) => { void startTurn(`沿「${title}」继续研究。`, id); }} />}
          {inResearch && <aside className="conversation-rail" aria-label="已收起的侧栏"
            data-collapsed={sidebarOpen ? "true" : undefined}
            inert={sidebarOpen} aria-hidden={sidebarOpen || undefined}>
            <button type="button" ref={conversationToggle} aria-controls="research-conversation" aria-expanded={false}
              aria-label={waiting ? "展开侧栏，有待回答的问题" : "展开侧栏"} onClick={() => {
                if (waiting && !waiting.canvasQuestionId) showQuestion();
                else {
                  setSidebarOpen(true);
                  window.requestAnimationFrame(() => conversationCollapse.current?.focus());
                }
              }}>
              <span className="conversation-rail-chevron"><Icon name="chevron" size={15} /></span>
              <span>{agentStatusOpen ? "Agent 状态" : cardResearch ? "探索对话" : simulation ? "主对话" : "研究对话"}</span>
              {waiting && <span className="conversation-rail-waiting">待回答</span>}
            </button>
          </aside>}
          <WorkspaceSidebar isSidebar={inResearch || agentStatusOpen} hidden={inResearch && !sidebarOpen}>
          {(inResearch || agentStatusOpen) && <header className="panel-heading workspace-sidebar-heading">
            <div>
              <h2 id="workspace-sidebar-heading">{agentStatusOpen ? "Agent 状态" : cardResearch ? "探索对话" : experience ? "相似经历" : legacyResearch ? "研究对话" : "主对话"}</h2>
              {agentStatusOpen && <p className="panel-meta">{cardResearch ? "探索 Agent" : legacyResearch ? "研究 Agent" : "主对话 Agent"}</p>}
            </div>
            <div className="workspace-sidebar-actions">
              {!agentStatusOpen && experience && <button type="button" className="text-button" onClick={() => setExperienceFocus(undefined)}>返回主对话</button>}
              <button type="button" className="icon-button sidebar-collapse" ref={conversationCollapse}
                aria-label={inResearch ? "收起侧栏" : "关闭 Agent 状态"} aria-expanded
                aria-controls={agentStatusOpen ? "agent-status-panel" : "research-conversation"}
                onClick={collapseSidebar}><Icon name="chevron" size={17} /></button>
            </div>
          </header>}
          <section className={inResearch ? "conversation canvas-conversation" : "conversation is-empty"}
            id="research-conversation" aria-label="研究对话" hidden={agentStatusOpen}>
          {experience && experienceFocus ? <ExperiencePanel experience={experience}
            pending={simulationPending.has(experience.id)} error={simulationErrors.get(experience.id)}
            onRetry={() => { void simulationRequest(experience.id, "compare", experienceFocus); }} /> : <>
          <div className="conversation-scroll" ref={scrollRef} onScroll={(event) => {
            const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
            follow.current = scrollHeight - scrollTop - clientHeight < 72;
          }}>
            <div className="conversation-content">
              {chat.turns.map((turn, turnIndex) => {
                const turnNumber = replayView ? turn.id : turnIndex + 1;
                const last = turn.entries.at(-1);
                const reply = turn.status === "done" && last?.kind === "assistant" ? last : undefined;
                const process = reply ? turn.entries.slice(0, -1) : turn.entries;
                const canvasQuestions = turnCanvasQuestions(process);
                const ended = turn.status !== "running" && turn.status !== "waiting";
                const showSummary = ended && process.some((entry) => entry.kind !== "model" || entry.error || modelThought(entry));
                const entries = process.map((entry, index) => {
                  if (entry.kind === "assistant") return <AssistantMessage key={`${entry.id}-${index}`} text={entry.text}
                    streaming={turn === latest && entry.id === activeModel?.id && (!activeModel.streamPhase || activeModel.streamPhase === "answer")} />;
                  const question = entry.kind === "tool" && turn.waiting?.id === entry.id ? turn.waiting : undefined;
                  return (
                    <InlineCall key={entry.id} call={entry} ended={ended}
                      live={visibleStreaming && turn === latest && turn.status === "running"} ref={question ? questionRow : undefined}>
                      {question?.canvasQuestionId && <button type="button" className="secondary canvas-question-link" onClick={showQuestion}>前往画布回答</button>}
                      {question && !question.canvasQuestionId && <QuestionsForm pending={question} error={answerError}
                        submitting={replayView ? Boolean(replayView.answer) : answerSubmitting} disabled={readOnly || !connected || busy} onAnswer={answerQuestions} />}
                    </InlineCall>
                  );
                });
                return (
                  <section className="turn" key={turn.id} aria-label={`第 ${turnNumber} 轮对话`} aria-busy={turn.status === "running"}>
                    <span className="turn-index" aria-hidden="true">{String(turnNumber).padStart(2, "0")}</span>
                    {turn.canvasSubmission ? <CanvasSubmissionCard submission={turn.canvasSubmission} />
                      : <p className="user-message">{turn.message}</p>}
                    <div className="response-flow">
                      {entries.length > 0 && <ConversationProcess showSummary={showSummary} hasReply={reply !== undefined} elapsedMs={turn.elapsedMs}>
                        {entries}
                      </ConversationProcess>}
                      {reply && <AssistantMessage text={reply.text} />}
                      {cardResearch && <ModelDraftRows drafts={turn === latest ? liveDrafts : undefined} />}
                      {canvasQuestions.map(({ key, canvasId, question }) => {
                        const prompt = canvasId ? experiences?.questions?.find((item) => item.id === canvasId) : undefined;
                        if (!prompt) return <p key={key} className="assistant-message canvas-question-message">{question}</p>;
                        const submittedHere = !replayView && answerSubmitting && activeInteraction === prompt.id;
                        return <ConversationQuestion key={key} question={prompt}
                          answeredInConversation={answeredInConversation.has(prompt.id)}
                          draft={questionDraftFor(prompt)} onDraftChange={(next) => updateQuestionDraft(prompt, next)}
                          submitting={submittedHere}
                          disabled={readOnly || !connected || busy}
                          error={!replayView && activeInteraction === prompt.id ? answerError : ""}
                          onSubmit={submitCanvasAction} />;
                      })}
                      {turn.status === "running" && !(turn === latest && (liveDrafts || isThinking)) && (
                        pending || simulationOpening ? <p className="working" role="status"><span />
                          {turn === latest && preparingTool ? "正在准备工具调用" : "正在处理"}</p>
                          : <p className="muted" role="status">进度暂未确认，已保存的内容仍可查看。</p>
                      )}
                      {turn.status === "stopped" && <p className="muted" role="status">本轮已停止，以上回复未完成。已保存的消息和答案会带入下一轮。</p>}
                      {turn.error && <p className="call-error" role="alert">{turn.error.message}</p>}
                      {turn.status === "error" && turn.error?.code !== "request_unconfirmed" && <p className="muted">本轮回复未完成。已保存的消息和答案会带入下一轮。</p>}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
          <section className="compose-area" aria-label="发送消息">
            {opening && !inResearch && <p className="load-notice muted" role="status">正在打开探索记录…</p>}
            {!readOnly && loadError && <p className="load-notice call-error" role="alert">{loadError}</p>}
            {!readOnly && loadError && chat.conversationId && !busy && <button className="secondary" type="button" disabled={!connected}
              onClick={() => { void reconcile(chat.conversationId!); }}>重新同步进度</button>}
            {!inResearch && !opening && <div className="empty-intro">
              <h1>最近，有什么事想弄明白？</h1>
              <p className="empty-sub">写下一个问题，看看别人是怎么走过来的。</p>
            </div>}
            {(inResearch || !opening) && <div className={inResearch ? undefined : "home-letter"}
              data-letter-entering={!inResearch && letterEntering ? "true" : undefined}
              onFocusCapture={letterEntering ? () => setLetterEntering(false) : undefined}
              onPointerDownCapture={letterEntering ? () => setLetterEntering(false) : undefined}>
              {!inResearch && <div className="home-envelope" aria-hidden="true">
                <div className="home-envelope-flap" />
                <div className="home-envelope-pocket" />
              </div>}
              <form className={modelCatalog.models.length ? "composer with-model" : "composer"} onSubmit={submit}
                onAnimationEnd={letterEntering ? (event) => {
                  if (event.target === event.currentTarget) setLetterEntering(false);
                } : undefined}>
                <label className="visually-hidden" htmlFor="idea-message">你的消息</label>
                <textarea id="idea-message" ref={inputRef} value={replayView ? "" : draft} maxLength={2000} rows={2} required disabled={opening || readOnly}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                  placeholder={inResearch ? cardResearch ? "补充一个条件，或说说想往哪儿探索…" : "继续聊，或者补充你刚想起的情况…" : "写下你正在想的事…"} />
                {modelCatalog.models.length > 0 && <div className="composer-options" data-preferences-ready={preferencesReady}>
                  <ModelPicker models={modelCatalog.models} value={selection?.modelId} disabled={selectionLocked}
                    onChange={(id) => {
                      const next = modelCatalog.models.find((model) => model.id === id);
                      if (next) changeSelection(preferredForModel(next));
                    }} />
                  {reasoningOptions && <ReasoningPicker key={reasoningOptions.id} options={reasoningOptions}
                    value={reasoningLevel} disabled={selectionLocked}
                    onChange={(level) => changeSelection({ modelId: reasoningOptions.id, reasoningLevel: level })} />}
                  {model && !reasoningOptions && invalidReasoning && <button className="secondary" type="button" disabled={selectionLocked}
                    onClick={() => changeSelection(configuredSelection(model))}>使用当前配置</button>}
                </div>}
                {canStop ? <button className="send-button stop-button" type="button" onClick={() => { void stopRun(); }}
                  disabled={visibleStopping || readOnly} aria-label={visibleStopping ? "正在停止" : "停止本轮"} title={visibleStopping ? "正在停止" : "停止本轮"}>
                  <Icon name="stop" size={18} />
                </button> : <button className="primary send-button" type="submit" disabled={busy || !canSend || !draft.trim()} aria-label="发送消息"
                  aria-describedby={sendBlockedReason ? "message-send-status" : undefined} title={sendBlockedReason || (!draft.trim() ? "请输入消息" : "发送消息")}>
                  <Icon name="send" size={19} />
                </button>}
              </form>
            </div>}
            {!readOnly && !(!inResearch && opening) && <div className="composer-hint">
              <span className="keyboard-hint">Enter 发送 · Shift + Enter 换行</span>
              {inResearch && <button className="composer-usage" type="button" aria-controls="agent-status-panel"
                title="模型费用与最近有用量的请求上下文" onClick={() => {
                  openAgentStatus();
                  window.requestAnimationFrame(() => conversationCollapse.current?.focus());
                }}>
                <span>{modelUsage.cost === undefined ? "费用 —" : `${modelUsage.missingCost ? "已计 " : ""}${formatCost(modelUsage.cost)}`}</span>
                <span>上下文 {formatK(lastContext)}</span>
              </button>}
              {!readOnly && draft.length > 1600 && <span className="count">{draft.length} / 2000</span>}
            </div>}
            {composerNotice && <div className="composer-status">
              <p id="message-send-status" role="status">{composerNotice}</p>
              {(!connected || connectionError) && (sessionExpired
                ? <button className="secondary" type="button" onClick={onLogout}>重新登录</button>
                : <button className="secondary" type="button" disabled={checkingConnection} onClick={onReconnect}>{checkingConnection ? "正在连接…" : "重新连接"}</button>)}
            </div>}
            {!inResearch && !opening && <>
              <div className="example-bar">
                <button className="example-button" type="button"
                  onClick={() => { setDraft(examples[exampleIndex].draft); inputRef.current?.focus(); }}>
                  <span className="example-label">试试一个例子</span>
                  <span className="example-text" aria-live="polite">{examples[exampleIndex].label}</span>
                  <Icon name="arrow" size={14} />
                </button>
                <button className="example-shuffle" type="button" aria-label="换一个例子"
                  onClick={() => {
                    const next = (exampleIndex + 1) % examples.length;
                    setDraft((current) => current === examples[exampleIndex].draft ? examples[next].draft : current);
                    setExampleIndex(next);
                  }}>换一换</button>
              </div>
            </>}
            {!readOnly && preferencesReady && (!model || invalidReasoning || !zhihuReady) && <p className="muted setup-hint">
              {!model ? modelCatalog.error ?? (modelCatalog.models.length ? "原来的模型已不可用，请手动选择。" : "模型尚未配置。请在服务端填写模型配置。")
                : invalidReasoning ? "原来的思考档位已不可用，请确认新的配置。" : "搜索尚未配置。请在服务端填写知乎凭证。"}
            </p>}
            {!readOnly && model && Boolean(modelCatalog.warnings?.length) && <p className="muted setup-hint">{modelCatalog.warnings?.join(" ")}</p>}
          </section>
          </>}
          </section>
          <section className="agent-status-panel" id="agent-status-panel" aria-labelledby="workspace-sidebar-heading" hidden={!agentStatusOpen}>
            <AgentStatus key={replayView ? "replay-" + replayView.pass : chat.conversationId} turns={chat.turns}
              modelUsage={modelUsage} onShowQuestion={waiting ? showQuestion : undefined} />
          </section>
          </WorkspaceSidebar>
        </main>
        {historyOpen && <HistoryPanel items={historyView} activeId={historyConversationId} loading={historyLoading} error={historyError}
          disabled={false} readOnly={!connected} notice={[deletionNotice || (!connected ? "当前显示本机历史。可删除本机记录，联网后同步删除。" : ""), localError || cacheError].filter(Boolean).join(" ")}
          onClose={closeHistory} onOpen={(id) => { void openConversation(id); }}
          onRename={renameConversation} onDelete={deleteConversation} />}
      </div>
    </div>
  );
}
