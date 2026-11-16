"use client";

import { useEffect, useReducer, useRef, useState, type FormEvent } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ConversationDetail, ConversationSummary, ProbeError, ProbeEvent } from "@/lib/probe-events";
import { concreteSelection, configuredSelection, type ModelCatalog, type ModelOptions, type ModelSelection } from "@/lib/model-options";
import { canvasRootId, defaultResearchTitle, emptyCanvas, type PendingQuestions, type QuestionAnswers, type ResearchCanvas, type UserQuestion } from "@/lib/research-document";
import { HistoryPanel, QuestionsForm, safeLink } from "./research-workspace";
import { CanvasDetail, canvasNodeTitle, IdeaCanvas } from "./idea-canvas";
import type { SimulationChoice, SimulationView } from "@/lib/simulation";
import { ExperiencePanel, SimulationCanvas } from "./simulation-workspace";
import { clearPendingModel, pendingModel, preferredForModel, preferredModel, rememberModel } from "./model-preferences";
import { SignOut } from "./auth";
import { api, isRunTerminal, ProbeRequestError, readProbe } from "./client-api";
import {
  callState, elapsedLabel, record, responseMessage, resultItems, statusText, thinkingText, toolLabel, toolQuery,
  type AssistantText, type Call, type ToolCall,
} from "./call-utils";
import { Icon } from "./icons";
import { Inspector, type TraceTarget } from "./trace-inspector";

type Turn = {
  id: number;
  message: string;
  status: "running" | "waiting" | "done" | "stopped" | "error";
  elapsedMs?: number;
  error?: ProbeError;
  waiting?: PendingQuestions;
  entries: (Call | AssistantText)[];
};
type Chat = { turns: Turn[]; conversationId?: string; activeRunId?: string; canvas?: ResearchCanvas; simulation?: SimulationView };
type Action =
  | { type: "submit"; id: number; message: string }
  | { type: "event"; id: number; event: ProbeEvent }
  | { type: "restore"; detail: ConversationDetail }
  | { type: "simulation"; conversationId: string; simulation: SimulationView }
  | { type: "reset" };

function reduceTurn(turn: Turn, event: ProbeEvent): Turn {
  switch (event.type) {
    case "run.start":
      return { ...turn, status: "running", waiting: undefined };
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
        waiting: { id: event.id, questions: event.questions, nodeId: event.nodeId },
        entries: turn.entries.map((entry) => entry.kind === "tool" && entry.id === event.id
          ? { ...entry, questions: event.questions } : entry),
      };
    case "model.start":
    case "tool.start": {
      const call: Call = event.type === "model.start"
        ? { kind: "model", id: event.id, name: event.model, input: event.input, reasoning: event.reasoning, role: event.role }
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
              ...(event.type === "model.finish" && { httpStatus: event.httpStatus, finishReason: event.finishReason, cache: event.cache }) }
          : entry),
      };
    }
    case "assistant.delta": {
      const last = turn.entries.at(-1);
      if (last?.kind === "assistant" && last.id === event.id) {
        return { ...turn, entries: [...turn.entries.slice(0, -1), { ...last, text: last.text + event.text }] };
      }
      return { ...turn, entries: [...turn.entries, { kind: "assistant", id: event.id, text: event.text }] };
    }
    case "canvas.update":
    case "simulation.update":
      return turn;
  }
}

function reduceChat(chat: Chat, action: Action): Chat {
  if (action.type === "reset") return { turns: [] };
  if (action.type === "simulation") {
    if (chat.conversationId !== action.conversationId || (chat.simulation?.revision ?? -1) > action.simulation.revision) return chat;
    return { ...chat, simulation: action.simulation };
  }
  if (action.type === "restore") {
    return {
      conversationId: action.detail.id,
      activeRunId: action.detail.activeRunId,
      canvas: action.detail.canvas,
      simulation: chat.conversationId === action.detail.id && (chat.simulation?.revision ?? -1) > (action.detail.simulation?.revision ?? -1)
        ? chat.simulation : action.detail.simulation,
      turns: action.detail.turns.map(({ message, events }, index) => events.reduce<Turn>(reduceTurn, {
        id: index + 1, message, status: "running", entries: [],
      })),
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

  return {
    ...chat,
    ...(event.type === "run.start" && { conversationId: event.conversationId, activeRunId: event.runId }),
    ...(isRunTerminal(event) && { activeRunId: undefined }),
    turns: chat.turns.map((turn) => turn.id === id ? reduceTurn(turn, event) : turn),
  };
}

function AnsweredQuestions({ call }: { call: ToolCall }) {
  const answers = record(record(call.output)?.answers);
  if (!answers || !call.questions) return null;
  return <dl className="answered-questions">
    {call.questions.map((question) => {
      const answer = answers[question.id];
      const mixed = record(answer);
      const text = mixed ? [...(Array.isArray(mixed.choices) ? mixed.choices : []), mixed.custom].join("、")
        : Array.isArray(answer) ? answer.join("、") : String(answer ?? "");
      return <div key={question.id}><dt>{question.question}</dt><dd>{text}</dd></div>;
    })}
  </dl>;
}

function InlineCall({ call, ended, onInspect }: { call: Call; ended: boolean; onInspect: () => void }) {
  const thought = call.kind === "model" ? thinkingText(responseMessage(call.output)) : undefined;
  const canvasTool = call.name === "read_canvas" || call.name === "edit_canvas" || call.name === "rewrite_canvas";
  const query = call.kind === "tool" ? toolQuery(call) : "";
  const items = call.kind === "tool" ? resultItems(call.output) : undefined;
  const status = call.kind === "model" && thought && call.durationMs !== undefined && !call.error
    ? `耗时 ${elapsedLabel(call.durationMs)}`
    : statusText(call, ended);
  const icon = call.kind === "model" ? "thinking" : canvasTool || call.name.endsWith("_document_block") ? "document"
    : call.name === "ask_user_questions" ? "question" : "search";
  return (
    <details className="inline-tool" data-state={callState(call, ended)}>
      <summary>
        <span className="tool-icon"><Icon name={icon} size={14} /></span>
        <span className="inline-call-name">{call.kind === "tool" ? toolLabel(call) : thought ? "思考" : "模型响应"}</span>
        {query && <span className="tool-query" title={query}>{query}</span>}
        <span className="inline-call-status">{status}</span>
        <span className="expand-icon"><Icon name="chevron" size={12} /></span>
      </summary>
      <div className={thought ? "thinking-preview" : "tool-preview"}>
        {query && <p className="preview-query">{query}</p>}
        {thought && <p>{thought}</p>}
        {call.error && <p className="call-error">{call.error.message}</p>}
        {Boolean(items?.length) && <ul className="search-preview">
          {items?.map((item, index) => {
            const result = record(item);
            const title = typeof result?.title === "string" ? result.title : "搜索结果";
            const href = safeLink(result?.url);
            return <li key={index}>
              {href ? <a href={href} target="_blank" rel="noreferrer">{title}</a> : <span>{title}</span>}
              {typeof result?.summary === "string" && result.summary && <p>{result.summary}</p>}
            </li>;
          })}
        </ul>}
        <button type="button" className="text-button" onClick={onInspect}>查看调用详情 <Icon name="arrow" size={13} /></button>
      </div>
    </details>
  );
}

function AssistantMessage({ text, streaming }: { text: string; streaming?: boolean }) {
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
}

const example = "我拿到了很想要的外地工作，周五前得答复。伴侣刚在现在的城市找到一份喜欢的工作。如果我接下，至少一年只能异地。";

function ReasoningPicker({ options, value, disabled, onChange }: {
  options: ModelOptions;
  value: string | null;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const levels = options.reasoningLevels;
  const selected = levels.findIndex(({ id }) => id === value);
  const defaultIndex = levels.findIndex(({ id }) => id === options.defaultReasoningLevel);
  const index = selected >= 0 ? selected : Math.max(0, defaultIndex);
  const label = selected >= 0 ? levels[selected].label : "档位已不可用";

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
          <div><span>思考强度</span> <strong>{label}</strong></div>
        </div>
        <p className="reasoning-model" title={options.name}>{options.name}</p>
        {levels.length > 1 && <input id="reasoning-slider" type="range" aria-label="思考强度档位"
          aria-valuetext={selected < 0 ? label : levels[index].label}
          className="reasoning-slider" min={0} max={levels.length - 1} step={1} value={index}
          onChange={(event) => {
            const level = levels[event.currentTarget.valueAsNumber];
            if (level) onChange(level.id);
          }} />}
        <div className="reasoning-levels">
          {levels.map((level) => <button key={level.id} type="button" aria-pressed={value === level.id}
            onClick={() => onChange(level.id)}>{level.label}</button>)}
        </div>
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

export function Workbench({ modelCatalog, zhihuReady }: {
  modelCatalog: ModelCatalog; zhihuReady: boolean;
}) {
  const configuredModel = modelCatalog.models.find(({ id }) => id === modelCatalog.defaultId);
  const [chat, dispatch] = useReducer(reduceChat, { turns: [] });
  const [draft, setDraft] = useState("");
  const [selection, setSelection] = useState(() => configuredModel ? configuredSelection(configuredModel) : undefined);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const browserSelection = useRef<ModelSelection | undefined>(selection);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<ConversationSummary[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [opening, setOpening] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [answerError, setAnswerError] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [remoteRunning, setRemoteRunning] = useState(false);
  const [selectedNode, setSelectedNode] = useState<string>();
  const [experienceFocus, setExperienceFocus] = useState<{ nodeId: string; experienceId: string }>();
  const [simulationPending, setSimulationPending] = useState<ReadonlySet<string>>(new Set());
  const [simulationErrors, setSimulationErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const simulationRequests = useRef(new Set<string>());
  const [conversationOpen, setConversationOpen] = useState(false);
  const [questionJump, setQuestionJump] = useState(0);
  const [traceOpen, setTraceOpen] = useState(false);
  const [selectedTurn, setSelectedTurn] = useState<number | null>(null);
  const [target, setTarget] = useState<TraceTarget | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const traceToggle = useRef<HTMLButtonElement>(null);
  const historyToggle = useRef<HTMLButtonElement>(null);
  const conversationToggle = useRef<HTMLButtonElement>(null);
  const conversationCollapse = useRef<HTMLButtonElement>(null);
  const questionRow = useRef<HTMLDivElement>(null);
  const focusQuestion = useRef(false);
  const historyRequest = useRef(0);
  const nextTurn = useRef(0);
  const sending = useRef(false);
  const localRun = useRef<{ controller: AbortController; conversationId?: string; runId?: string } | null>(null);
  const follow = useRef(true);
  const latest = chat.turns.at(-1);
  const pending = streaming || remoteRunning;
  const simulation = chat.simulation;
  const selectedScene = simulation?.nodes.find(({ id }) => id === selectedNode);
  const activeSimulationCalls = Boolean(simulation?.traces.some(({ durationMs }) => durationMs === undefined));
  const experience = simulation?.nodes.find(({ id }) => id === experienceFocus?.nodeId)?.experiences
    .find(({ id }) => id === experienceFocus?.experienceId);
  const canStop = streaming || (remoteRunning && Boolean(chat.activeRunId));
  const waiting = latest?.status === "waiting" ? latest.waiting : undefined;
  const inResearch = Boolean(latest || chat.canvas);
  const canvas = chat.canvas ?? emptyCanvas(defaultResearchTitle(chat.turns[0]?.message ?? ""));
  const questionNode = waiting ? waiting.nodeId ?? canvasRootId : undefined;
  const selected = selectedNode && canvasNodeTitle(canvas, selectedNode) ? selectedNode : undefined;
  const model = modelCatalog.models.find(({ id }) => id === selection?.modelId);
  const reasoningOptions = model?.reasoningLevels.length ? model : undefined;
  const reasoningLevel = selection?.reasoningLevel ?? null;
  const invalidReasoning = reasoningLevel !== null && !model?.reasoningLevels.some(({ id }) => id === reasoningLevel);
  const canSend = preferencesReady && Boolean(model) && !invalidReasoning;
  const selectionLocked = !preferencesReady || opening || pending;
  const simulationOpening = simulationPending.size > 0;
  const busy = pending || opening || simulationOpening;
  const runState = waiting ? "waiting" : pending || simulationOpening ? "running" : undefined;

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
  }, []);

  useEffect(() => {
    if (!waiting?.id) return;
    setExperienceFocus(undefined);
    follow.current = true;
    setConversationOpen(true);
    setTraceOpen(false);
  }, [waiting?.id]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!conversationOpen || !container) return;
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
  }, [chat.turns, conversationOpen, waiting?.id, questionJump]);

  useEffect(() => {
    const id = new URL(window.location.href).searchParams.get("conversation");
    if (!id) return;
    let ignore = false;
    setOpening(true);
    api<{ conversation: ConversationDetail }>(conversationPath(id))
      .then(({ conversation }) => {
        if (!ignore) restore(conversation);
      })
      .catch((error: Error) => {
        if (!ignore) setLoadError(error.message);
      })
      .finally(() => { if (!ignore) setOpening(false); });
    return () => { ignore = true; };
  }, []);

  useEffect(() => {
    if (!remoteRunning || !chat.conversationId) return;
    const path = conversationPath(chat.conversationId);
    let ignore = false;
    let timer: ReturnType<typeof setTimeout>;

    async function update() {
      try {
        const { conversation } = await api<{ conversation: ConversationDetail }>(path);
        if (ignore) return;
        dispatch({ type: "restore", detail: conversation });
        nextTurn.current = conversation.turns.length;
        if (conversation.status === "running") timer = setTimeout(update, 1300);
        else {
          setRemoteRunning(false);
          setStopping(false);
          void refreshHistory();
        }
      } catch (error) {
        if (!ignore) {
          setLoadError(error instanceof Error ? error.message : "无法读取研究进度，请重新打开这段研究。");
          setRemoteRunning(false);
          setStopping(false);
        }
      }
    }

    timer = setTimeout(update, 1300);
    return () => { ignore = true; clearTimeout(timer); };
  }, [remoteRunning, chat.conversationId]);

  useEffect(() => {
    const id = chat.conversationId;
    if (!id || !activeSimulationCalls) return;
    const timer = window.setInterval(() => {
      void refreshSimulation(id).catch(() => {});
    }, 1600);
    return () => window.clearInterval(timer);
  }, [chat.conversationId, activeSimulationCalls]);

  async function refreshSimulation(id: string) {
    const { conversation } = await api<{ conversation: ConversationDetail }>(conversationPath(id));
    if (conversation.simulation) dispatch({ type: "simulation", conversationId: id, simulation: conversation.simulation });
  }

  function restore(conversation: ConversationDetail) {
    dispatch({ type: "restore", detail: conversation });
    const saved = pendingModel(conversation.id) ?? conversation.modelSelection ?? browserSelection.current;
    setSelection(saved && concreteSelection(saved, modelCatalog.models));
    nextTurn.current = conversation.turns.length;
    setRemoteRunning(conversation.status === "running");
    setStopping(false);
    setSelectedNode(undefined);
    setExperienceFocus(undefined);
    setSimulationErrors(new Map());
    setConversationOpen(true);
    setDraft("");
    setAnswerError("");
    setSelectedTurn(null);
    setTarget(null);
    setTraceOpen(false);
    follow.current = true;
    replaceActiveConversation(conversation.id);
  }

  async function refreshHistory() {
    const request = ++historyRequest.current;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const data = await api<{ conversations: ConversationSummary[] }>("/api/conversations");
      if (request === historyRequest.current) setHistoryItems(data.conversations);
    } catch (error) {
      if (request === historyRequest.current) {
        setHistoryError(error instanceof Error ? error.message : "无法读取研究历史。");
      }
    } finally {
      if (request === historyRequest.current) setHistoryLoading(false);
    }
  }

  function closeHistory() {
    setHistoryOpen(false);
    historyToggle.current?.focus();
  }

  async function openConversation(id: string) {
    if (sending.current || opening) return;
    setOpening(true);
    setHistoryError("");
    try {
      const { conversation } = await api<{ conversation: ConversationDetail }>(conversationPath(id));
      setLoadError("");
      restore(conversation);
      closeHistory();
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "无法打开这段研究。");
    } finally {
      setOpening(false);
    }
  }

  async function renameConversation(id: string, newTitle: string) {
    const { conversation } = await api<{ conversation: ConversationSummary }>("/api/conversations", { id, title: newTitle }, "PATCH");
    setHistoryItems((items) => items.map((item) => item.id === id ? conversation : item)
      .sort((a, b) => b.updatedAt - a.updatedAt));
  }

  async function deleteConversation(id: string) {
    await api("/api/conversations", { id }, "DELETE");
    clearPendingModel(id);
    setHistoryItems((items) => items.filter((item) => item.id !== id));
    if (chat.conversationId === id) startOver(false);
  }

  async function streamTurn(id: number, payload: object, answering: boolean) {
    const request: NonNullable<typeof localRun.current> = { controller: new AbortController() };
    localRun.current = request;
    sending.current = true;
    setStreaming(true);
    let started = false;
    try {
      await readProbe(payload, request.controller.signal, (update) => {
        if (update.type === "run.start") {
          started = true;
          request.conversationId = update.conversationId;
          request.runId = update.runId;
          if (!answering && selection) clearPendingModel(update.conversationId, selection);
          replaceActiveConversation(update.conversationId);
        }
        if (update.type === "run.error") setConversationOpen(true);
        dispatch({ type: "event", id, event: update });
      });
    } catch (error) {
      const message = error instanceof ProbeRequestError ? error.message : "读取调用结果失败，请检查连接。";
      if (request.controller.signal.aborted) {
        if (!answering || started) dispatch({ type: "event", id, event: { type: "run.stopped" } });
      } else if (answering && !started) setAnswerError(message);
      else {
        setConversationOpen(true);
        dispatch({ type: "event", id, event: { type: "run.error", error: {
          code: error instanceof ProbeRequestError ? error.code : "stream_error", message,
        } } });
      }
    } finally {
      localRun.current = null;
      sending.current = false;
      setStreaming(false);
      setStopping(false);
      void refreshHistory();
    }
  }

  async function stopRun() {
    if (stopping) return;
    const request = localRun.current;
    const conversationId = request ? request.conversationId : chat.conversationId;
    const runId = request ? request.runId : chat.activeRunId;
    if (!conversationId || !runId) {
      request?.controller.abort();
      return;
    }
    setStopping(true);
    setLoadError("");
    try {
      await api("/api/probe", { conversationId, runId }, "DELETE");
      // Keep reading (or polling) until the server has finished stopping the turn.
    } catch (error) {
      if (request && request !== localRun.current) return;
      setStopping(false);
      setLoadError(error instanceof Error ? error.message : "停止失败，请重试。");
    }
  }

  async function startTurn(message: string, nodeId?: string) {
    if (!message || !model || !canSend || sending.current || remoteRunning || waiting || opening) return;
    const id = ++nextTurn.current;
    follow.current = true;
    setLoadError("");
    setConversationOpen(true);
    dispatch({ type: "submit", id, message });
    await streamTurn(id, {
      message, conversationId: chat.conversationId, modelId: model.id, reasoningLevel: reasoningLevel ?? undefined, nodeId,
      ...(!chat.conversationId && { mode: "simulation" }),
    }, false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || !canSend || pending || waiting || opening) return;
    setDraft("");
    void startTurn(message, simulation ? selectedScene?.id : selected);
  }

  function focusScene(id: string) {
    setSelectedNode(id);
    setExperienceFocus(undefined);
    setConversationOpen(true);
  }

  function focusExperience(focus: { nodeId: string; experienceId: string }) {
    setSelectedNode(focus.nodeId);
    setExperienceFocus(focus);
    setConversationOpen(true);
    void simulationRequest(focus.experienceId, "compare", focus);
  }

  async function simulationRequest(key: string, action: "expand" | "search" | "compare", fields: object) {
    const id = chat.conversationId;
    if (!id || (action !== "search" && !canSend)) return;
    const requestKey = id + "/" + key;
    if (simulationRequests.current.has(requestKey)) return;
    simulationRequests.current.add(requestKey);
    setSimulationPending((old) => new Set(old).add(key));
    setSimulationErrors((old) => { const next = new Map(old); next.delete(key); return next; });
    const payload = { conversationId: id, modelId: model?.id, reasoningLevel: reasoningLevel ?? undefined, ...fields };
    try {
      if (action === "compare") {
        const result = await api<{ simulation: SimulationView }>("/api/probe/compare", payload, "POST");
        dispatch({ type: "simulation", conversationId: id, simulation: result.simulation });
      } else {
        await readProbe({ ...payload, action }, new AbortController().signal, (event) => {
          if (event.type === "simulation.update") {
            dispatch({ type: "simulation", conversationId: id, simulation: event.simulation });
          }
          if (event.type === "run.error") throw new ProbeRequestError(event.error.code, event.error.message);
        }, "/api/probe/expand");
      }
    } catch (error) {
      setSimulationErrors((old) => new Map(old).set(key, error instanceof Error ? error.message : "请求未完成，请重试。"));
      void refreshSimulation(id).catch(() => {});
    } finally {
      simulationRequests.current.delete(requestKey);
      setSimulationPending((old) => { const next = new Set(old); next.delete(key); return next; });
    }
  }

  function expandScene(nodeId: string, choice: SimulationChoice) {
    void simulationRequest(choice.id, "expand", { nodeId, choiceId: choice.id });
  }

  function selectNode(id: string) {
    setSelectedNode(id);
    if (id === questionNode) showQuestion();
    else setConversationOpen(false);
  }

  function showQuestion() {
    if (!waiting) return;
    focusQuestion.current = true;
    setConversationOpen(true);
    setTraceOpen(false);
    setQuestionJump((count) => count + 1);
  }

  function closeConversation() {
    setConversationOpen(false);
    window.requestAnimationFrame(() => conversationToggle.current?.focus());
  }

  function answerQuestions(answers: QuestionAnswers) {
    if (!chat.conversationId || !latest || !waiting || sending.current || opening) return;
    setAnswerError("");
    follow.current = true;
    void streamTurn(latest.id, { conversationId: chat.conversationId, questionId: waiting.id, answers }, true);
  }

  function inspect(turnId: number, callId: string) {
    setSelectedTurn(turnId);
    setTarget({ turnId, callId });
    setTraceOpen(true);
  }

  function closeTrace() {
    setTraceOpen(false);
    traceToggle.current?.focus();
  }

  function startOver(focus = true) {
    dispatch({ type: "reset" });
    replaceActiveConversation();
    setSelection(browserSelection.current);
    setRemoteRunning(false);
    setStopping(false);
    setSelectedNode(undefined);
    setExperienceFocus(undefined);
    setSimulationErrors(new Map());
    setConversationOpen(false);
    setLoadError("");
    setAnswerError("");
    setTraceOpen(false);
    setSelectedTurn(null);
    setTarget(null);
    setDraft("");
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

  return (
    <div className={inResearch ? "workbench canvas-workbench" : "workbench"} onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      if (historyOpen) closeHistory();
      else if (traceOpen) closeTrace();
      else if (conversationOpen) closeConversation();
      else setSelectedNode(undefined);
    }}>
      <header className="workbench-header">
        <div className="workspace-nav">
          <a className="wordmark" href="/" aria-label="PathLab 首页">PathLab<span>.</span></a>
          <span className="wordmark-cn">路径实验室</span>
          <span className="header-divider" aria-hidden="true" />
          <button className="toolbar-button history-toggle" type="button" ref={historyToggle}
            aria-expanded={historyOpen} aria-controls="research-history" aria-label="研究历史" title="研究历史" onClick={() => {
              if (historyOpen) closeHistory();
              else {
                setTraceOpen(false);
                setHistoryOpen(true);
                void refreshHistory();
              }
            }}>
            <Icon name="history" /> <span>研究历史</span>
          </button>
        </div>
        <div className="top-actions">
          {runState && <span className="run-indicator" role="status" aria-live="polite" data-state={runState}>
            <span className="run-dot" aria-hidden="true" />
            <span className="run-text">{waiting ? "等待你的回答" : simulationOpening && !pending ? "正在展开一条路" : "正在推演"}</span>
          </span>}
          {(inResearch || loadError) && <button className="toolbar-button new-chat" type="button" onClick={() => startOver()}
            disabled={streaming || opening} aria-label="新建研究" title="新建研究">
            <Icon name="new" /> <span>新建研究</span>
          </button>}
          <button className="toolbar-button trace-toggle" type="button" ref={traceToggle} aria-expanded={traceOpen}
            aria-controls="trace-panel" aria-label="调用轨迹" title="调用轨迹" onClick={() => {
              setHistoryOpen(false);
              setTraceOpen(!traceOpen);
            }}>
            <Icon name="trace" /> <span>调用轨迹</span>
          </button>
          <SignOut />
        </div>
        <span className="workbench-progress" data-active={busy} aria-hidden="true" />
      </header>
      <div className={traceOpen ? "workbench-layout inspector-open" : "workbench-layout"} aria-busy={busy}>
        {traceOpen && <button type="button" className="drawer-scrim" aria-label="关闭调用轨迹" onClick={closeTrace} />}
        {historyOpen && <button type="button" className="drawer-scrim" aria-label="关闭研究历史" onClick={closeHistory} />}
        <main className="workbench-main">
          {simulation && <SimulationCanvas key={chat.conversationId} simulation={simulation} waiting={Boolean(waiting)}
            selected={selectedScene?.id} enabled={canSend && !opening} pending={simulationPending} errors={simulationErrors}
            onFocus={focusScene} onExpand={expandScene} onSearch={(nodeId) => { void simulationRequest(nodeId, "search", { nodeId }); }}
            onExperience={focusExperience} />}
          {inResearch && !simulation && <IdeaCanvas key={chat.conversationId ?? "new"} canvas={canvas}
            selected={selected} questionNode={questionNode} running={pending} onSelect={selectNode} />}
          {inResearch && !simulation && selected && !conversationOpen && <CanvasDetail canvas={canvas} selected={selected}
            busy={pending || Boolean(waiting) || !canSend || opening || !chat.conversationId}
            onClose={() => setSelectedNode(undefined)} onSelect={selectNode}
            onFollow={(id, title) => { void startTurn(`沿「${title}」继续研究。`, id); }} />}
          {inResearch && !conversationOpen && <aside className="conversation-rail" aria-label="已收起的研究对话">
            <button type="button" ref={conversationToggle} aria-controls="research-conversation" aria-expanded={false}
              aria-label={waiting ? "展开研究对话，有待回答的问题" : "展开研究对话"} onClick={() => {
                if (waiting) showQuestion();
                else {
                  setConversationOpen(true);
                  setTraceOpen(false);
                  window.requestAnimationFrame(() => conversationCollapse.current?.focus());
                }
              }}>
              <span className="conversation-rail-chevron"><Icon name="chevron" size={15} /></span>
              <span>{simulation ? "主对话" : "研究对话"}</span>
              {waiting && <span className="conversation-rail-waiting">待回答</span>}
            </button>
          </aside>}
          <section className={inResearch ? "conversation canvas-conversation" : "conversation is-empty"}
            id="research-conversation" aria-label="研究对话" hidden={inResearch && !conversationOpen}>
          {inResearch && <div className="panel-heading conversation-header"><h2>{experience ? "相似经历" : simulation ? "主对话" : "研究对话"}</h2>
            <div className="path-sidebar-actions">
              {experience && <button type="button" className="text-button" onClick={() => setExperienceFocus(undefined)}>返回主对话</button>}
              <button type="button" className="icon-button" ref={conversationCollapse} aria-label="收起侧栏"
                aria-controls="research-conversation" aria-expanded onClick={closeConversation}><Icon name="chevron" size={17} /></button>
            </div>
          </div>}
          {experience && experienceFocus ? <ExperiencePanel experience={experience}
            pending={simulationPending.has(experience.id)} error={simulationErrors.get(experience.id)}
            onRetry={() => { void simulationRequest(experience.id, "compare", experienceFocus); }} /> : <>
          <div className="conversation-scroll" ref={scrollRef} onScroll={(event) => {
            const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
            follow.current = scrollHeight - scrollTop - clientHeight < 72;
          }}>
            <div className="conversation-content">
              {chat.turns.map((turn, turnIndex) => {
                const last = turn.entries.at(-1);
                const reply = turn.status === "done" && last?.kind === "assistant" ? last : undefined;
                const process = reply ? turn.entries.slice(0, -1) : turn.entries;
                const ended = turn.status !== "running" && turn.status !== "waiting";
                const entries = process.map((entry, index) => {
                  if (entry.kind === "assistant") return <AssistantMessage key={`${entry.id}-${index}`} text={entry.text}
                    streaming={turn.status === "running" && index === process.length - 1} />;
                  const question = entry.kind === "tool" && turn.waiting?.id === entry.id ? turn.waiting : undefined;
                  return (
                    <div className="conversation-call" key={entry.id}>
                      {question ? <div ref={questionRow} className="conversation-question">
                        <QuestionsForm pending={question} error={answerError}
                          submitting={streaming || opening} onAnswer={answerQuestions} />
                      </div> : <>
                        <InlineCall call={entry} ended={ended} onInspect={() => inspect(turn.id, entry.id)} />
                        {entry.kind === "tool" && entry.name === "ask_user_questions" && <AnsweredQuestions call={entry} />}
                      </>}
                    </div>
                  );
                });
                return (
                  <section className="turn" key={turn.id} aria-label={`第 ${turnIndex + 1} 轮对话`} aria-busy={turn.status === "running"}>
                    <span className="turn-index" aria-hidden="true">{String(turnIndex + 1).padStart(2, "0")}</span>
                    <p className="user-message">{turn.message}</p>
                    <div className="response-flow">
                      {ended && entries.length > 0 ? <details className="conversation-process" open>
                        <summary>
                          {turn.elapsedMs === undefined ? "研究过程" : `已工作 ${elapsedLabel(turn.elapsedMs)}`}
                          <span className="expand-icon"><Icon name="chevron" size={13} /></span>
                        </summary>
                        <div className="response-flow">{entries}</div>
                      </details> : entries}
                      {reply && <AssistantMessage text={reply.text} />}
                      {turn.status === "running" && <p className="working" role="status"><span />正在处理</p>}
                      {turn.status === "stopped" && <p className="muted" role="status">已停止本轮研究</p>}
                      {turn.error && <p className="call-error" role="alert">{turn.error.message}</p>}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
          <section className="compose-area" aria-label="发送消息">
            {opening && !inResearch && <p className="load-notice muted" role="status">正在打开研究…</p>}
            {loadError && <p className="load-notice call-error" role="alert">{loadError}</p>}
            {!inResearch && !opening && <div className="empty-intro">
              <p className="kicker">A small experiment before you decide</p>
              <h1>你正站在哪个岔路口？</h1>
              <p className="empty-sub">说清楚你正在犹豫的事。我们先问清关键条件，再把几条路各走一遍。</p>
            </div>}
            {selectedScene && selectedScene.id !== "root" && <p className="path-focus">当前这一幕 · {selectedScene.title}{" "}
              <button type="button" className="text-button" onClick={() => setSelectedNode(undefined)}>回到全局</button>
            </p>}
            {!waiting && !(!inResearch && opening) && <form className={modelCatalog.models.length ? "composer with-model" : "composer"} onSubmit={submit}>
              <label className="visually-hidden" htmlFor="idea-message">你的消息</label>
              <textarea id="idea-message" ref={inputRef} value={draft} maxLength={2000} rows={2} required disabled={opening}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder={inResearch ? "继续聊，或者补充你刚想起的情况…" : "写下一个正在犹豫的决定…"} />
              {modelCatalog.models.length > 0 && <div className="composer-options" data-preferences-ready={preferencesReady}>
                <select className="model-picker" aria-label="选择模型" value={selection?.modelId ?? ""} disabled={selectionLocked} onChange={(event) => {
                  const next = modelCatalog.models.find(({ id }) => id === event.target.value);
                  if (next) changeSelection(preferredForModel(next));
                }}>
                  {!model && <option value={selection?.modelId ?? ""} disabled>{selection ? "原模型已不可用" : "选择模型"}</option>}
                  {modelCatalog.models.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
                {reasoningOptions && <ReasoningPicker key={reasoningOptions.id} options={reasoningOptions}
                  value={reasoningLevel} disabled={selectionLocked}
                  onChange={(level) => changeSelection({ modelId: reasoningOptions.id, reasoningLevel: level })} />}
                {model && !reasoningOptions && invalidReasoning && <button className="secondary" type="button" disabled={selectionLocked}
                  onClick={() => changeSelection(configuredSelection(model))}>使用当前配置</button>}
              </div>}
              {canStop ? <button className="send-button stop-button" type="button" onClick={() => { void stopRun(); }}
                disabled={stopping} aria-label={stopping ? "正在停止" : "停止本轮"} title={stopping ? "正在停止" : "停止本轮"}>
                <Icon name="stop" size={18} />
              </button> : <button className="send-button" type="submit" disabled={opening || pending || !canSend || !draft.trim()} aria-label="发送消息">
                <Icon name="send" size={19} />
              </button>}
            </form>}
            {!waiting && !(!inResearch && opening) && <div className="composer-hint">
              <span className="keyboard-hint">Enter 发送 · Shift + Enter 换行</span>
              {draft.length > 1600 && <span className="count">{draft.length} / 2000</span>}
            </div>}
            {!inResearch && !opening && <>
              <button className="example-button" type="button" onClick={() => { setDraft(example); inputRef.current?.focus(); }}>
                <span className="example-label">试试一个例子</span>
                <span className="example-text">去外地工作，还是留在爱的人身边</span>
                <Icon name="arrow" size={14} />
              </button>
              <p className="empty-note">先问清条件 · 同时预演三条路 · 带上知乎里的相似经历</p>
            </>}
            {preferencesReady && (!model || invalidReasoning || !zhihuReady) && <p className="muted setup-hint">
              {!model ? modelCatalog.error ?? (modelCatalog.models.length ? "原来的模型已不可用，请手动选择。" : "模型尚未配置。请在服务端填写模型配置。")
                : invalidReasoning ? "原来的思考档位已不可用，请确认新的配置。" : "搜索尚未配置。请在服务端填写知乎凭证。"}
            </p>}
          </section>
          </>}
          </section>
        </main>
        {traceOpen && <Inspector turns={chat.turns} selectedTurn={selectedTurn} target={target} onInspect={inspect}
          onSelect={(id) => { setSelectedTurn(id); setTarget(null); }} onClose={closeTrace}
          onShowQuestion={waiting ? showQuestion : undefined} traces={simulation?.traces ?? []} />}
        {historyOpen && <HistoryPanel items={historyItems} activeId={chat.conversationId} loading={historyLoading} error={historyError}
          disabled={streaming || opening} onClose={closeHistory} onOpen={(id) => { void openConversation(id); }}
          onRename={renameConversation} onDelete={deleteConversation} />}
      </div>
    </div>
  );
}
