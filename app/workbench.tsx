"use client";

import { useEffect, useReducer, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ConversationDetail, ConversationSummary, ProbeError, ProbeEvent } from "@/lib/probe-events";
import { concreteSelection, configuredSelection, type ModelCatalog, type ModelOptions, type ModelSelection, type ReasoningOption } from "@/lib/model-options";
import { canvasRootId, defaultResearchTitle, emptyCanvas, type PendingQuestions, type QuestionAnswers, type ResearchCanvas, type UserQuestion } from "@/lib/research-document";
import { HistoryPanel, QuestionsForm, safeLink } from "./research-workspace";
import { CanvasDetail, canvasNodeTitle, IdeaCanvas } from "./idea-canvas";
import type { SimulationChoice, SimulationTrace, SimulationView } from "@/lib/simulation";
import { ExperiencePanel, SimulationCanvas, SimulationTraces } from "./simulation-workspace";
import { clearPendingModel, pendingModel, preferredForModel, preferredModel, rememberModel } from "./model-preferences";

async function api<T>(path: string, body?: object, method = "GET"): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(data?.error?.message || "请求失败，请稍后重试。");
  }
  return data as T;
}

function useRequest<T>(path: string, method: "POST" | "DELETE" = "POST") {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [result, setResult] = useState<T | null>(null);

  function run(body: object, onSuccess?: () => void) {
    setError("");
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await api<T>(path, body, method));
        onSuccess?.();
      } catch (error) {
        setError(error instanceof Error ? error.message : "请求失败，请稍后重试。");
      }
    });
  }

  return { pending, error, result, run };
}

export function AccessForm() {
  const router = useRouter();
  const { pending, error, run } = useRequest("/api/session");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run({ code: new FormData(event.currentTarget).get("code") }, () => router.refresh());
  }

  return (
    <form className="entry-form panel" method="post" onSubmit={submit}>
      <label htmlFor="code">评委访问码</label>
      <input id="code" name="code" type="password" autoComplete="current-password" required maxLength={128} />
      <button type="submit" disabled={pending}>{pending ? "验证中…" : "进入演示"}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

export function SignOut() {
  const router = useRouter();
  const { pending, error, run } = useRequest("/api/session", "DELETE");

  return (
    <div className="sign-out">
      {error && <span className="error" role="alert">{error}</span>}
      <button className="secondary" type="button" disabled={pending} onClick={() => run({}, () => router.refresh())}>
        {pending ? "退出中…" : "退出登录"}
      </button>
    </div>
  );
}

type ModelCall = {
  kind: "model";
  id: string;
  name: string;
  input: unknown;
  output?: unknown;
  error?: ProbeError;
  durationMs?: number;
  httpStatus?: number;
  finishReason?: string;
  reasoning?: ReasoningOption;
  role?: "main";
  cache?: SimulationTrace["cache"];
};

type ToolCall = Omit<ModelCall, "kind"> & { kind: "tool"; modelId: string; callId: string; questions?: UserQuestion[] };
type Call = ModelCall | ToolCall;
type AssistantText = { kind: "assistant"; id: string; text: string };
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

class ProbeRequestError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

function isRunTerminal(event: ProbeEvent) {
  return event.type === "run.end" || event.type === "run.error" || event.type === "run.waiting" || event.type === "run.stopped";
}

async function readProbe(body: object, signal: AbortSignal, onEvent: (event: ProbeEvent) => void, path = "/api/probe") {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    signal,
    headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    body: JSON.stringify(body),
  });
  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => null);
    throw new ProbeRequestError(data?.error?.code ?? "request_failed", data?.error?.message ?? "请求失败，请稍后重试。");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let settled = false;

  function emit(line: string) {
    if (!line.trim()) return;
    const event = JSON.parse(line) as ProbeEvent;
    if (isRunTerminal(event)) settled = true;
    onEvent(event);
  }

  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) emit(line);
      if (done) break;
    }
    emit(buffer);
    if (!settled) {
      throw new ProbeRequestError("stream_closed", "连接已中断，已收到的记录仍然可见。");
    }
  } finally {
    reader.releaseLock();
  }
}

type IconName = "trace" | "new" | "send" | "stop" | "close" | "search" | "chevron" | "copy" | "arrow" | "thinking" | "history" | "document" | "question";

function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, string> = {
    trace: "M3 4h18v16H3z M15 4v16 M18 8h.01 M18 12h.01",
    new: "M12 5v14 M5 12h14",
    send: "m6 11 6-6 6 6 M12 5v14",
    stop: "M6 6h12v12H6z",
    close: "m6 6 12 12 M18 6 6 18",
    search: "M19 19l-4-4 M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z",
    thinking: "M9 18h6m-5 3h4M8 15a6 6 0 1 1 8 0l-1 2H9l-1-2Z",
    chevron: "m9 5 7 7-7 7",
    copy: "M8 8h12v12H8z M16 4H4v12",
    arrow: "M5 12h13 M13 7l5 5-5 5",
    history: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2",
    document: "M6 3h8l4 4v14H6z m8 0v5h4 M9 12h6m-6 4h6",
    question: "M4 4h16v12H9l-5 4z m5-12a3 3 0 1 1 4 3m-1 2h.01",
  };
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} fill={name === "stop" ? "currentColor" : undefined} />
    </svg>
  );
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function toolLabel(call: ToolCall) {
  if (call.name === "ask_user_questions") return "确认问题";
  if (call.name === "start_simulation") return "开始预演";
  if (call.name === "update_context") return "更新预演笔记";
  if (call.name === "read_path") return "读取一条路径";
  if (call.name === "read_canvas") return "读取导图";
  if (call.name === "edit_canvas") return "编辑导图";
  if (call.name === "rewrite_canvas") return "重写导图";
  if (call.name === "upsert_document_block") return "更新文档";
  if (call.name === "remove_document_block") return "移除文档区块";
  const scope = record(call.input)?.scope ?? record(call.output)?.scope;
  if (scope === "web" || /(?:web|global)/i.test(call.name)) return "全网搜索";
  if (scope === "zhihu" || /zhihu/i.test(call.name)) return "知乎站内搜索";
  return call.name;
}

function toolQuery(call: ToolCall) {
  const input = record(call.input);
  return typeof input?.query === "string" ? input.query : "";
}

function resultItems(output: unknown): unknown[] | undefined {
  const items = record(output)?.items;
  return Array.isArray(items) ? items : undefined;
}

function formatDuration(ms: number) {
  return ms < 1_000 ? `${ms} ms` : `${(ms / 1_000).toFixed(1)} s`;
}

function statusText(call: Call, ended: boolean) {
  if (call.error) return call.error.code.includes("timeout") ? "超时" : "失败";
  if (call.kind === "tool" && call.questions && !ended && call.durationMs === undefined) return "等待回答";
  if (call.durationMs === undefined) return ended ? "中断" : "进行中";
  const warnings = call.kind === "tool" && record(call.output)?.warnings;
  if (Array.isArray(warnings) && warnings.length) return "完成 · 有提示";
  const items = call.kind === "tool" ? resultItems(call.output) : undefined;
  return items ? `${items.length} 条结果` : "完成";
}

function Status({ call, ended }: { call: Call; ended: boolean }) {
  const blocked = call.error || (ended && call.durationMs === undefined);
  return (
    <span className={blocked ? "call-status failed" : "call-status"}>
      <span>{statusText(call, ended)}</span>
      {call.durationMs !== undefined && <span className="duration">{formatDuration(call.durationMs)}</span>}
    </span>
  );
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

function DataBlock({ label, value }: { label: string; value: unknown }) {
  const [copyState, setCopyState] = useState("");
  const content = typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? "");
  return (
    <div className="data-block">
      <div className="data-label">
        <span>{label}</span>
        <button type="button" className="icon-button" aria-label={`复制${label}`} onClick={async () => {
          try {
            await navigator.clipboard.writeText(content);
            setCopyState("已复制");
          } catch {
            setCopyState("无法复制");
          }
        }}>
          {copyState || <Icon name="copy" size={15} />}
        </button>
      </div>
      <pre>{content}</pre>
    </div>
  );
}

const roles: Record<string, string> = {
  system: "系统提示词",
  developer: "开发者消息",
  user: "用户消息",
  assistant: "模型消息",
  tool: "工具结果",
};

function ModelInput({ input }: { input: unknown }) {
  const body = record(input);
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  return (
    <>
      {messages.map((message, index) => {
        const entry = record(message);
        const role = typeof entry?.role === "string" ? entry.role : "";
        const onlyContent = entry && Object.keys(entry).every((key) => key === "role" || key === "content");
        return <DataBlock key={index} label={`${roles[role] ?? (role || "消息")} · ${index + 1}`}
          value={onlyContent ? entry?.content : message} />;
      })}
      {body?.tools !== undefined && <DataBlock label="工具定义" value={body.tools} />}
      <details className="raw-request">
        <summary><span className="expand-icon"><Icon name="chevron" size={13} /></span>请求原始 JSON</summary>
        <DataBlock label="实际请求正文" value={input} />
      </details>
    </>
  );
}

function responseMessage(output: unknown) {
  const choices = record(output)?.choices;
  const first = Array.isArray(choices) ? record(choices[0]) : undefined;
  return record(first?.message);
}

function thinkingText(message: ReturnType<typeof responseMessage>) {
  const text = message?.reasoning_content;
  return typeof text === "string" && text.trim() ? text : undefined;
}

function elapsedLabel(ms: number) {
  if (ms < 1_000) return "不到 1 秒";
  const seconds = Math.round(ms / 1_000);
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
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
    <details className="inline-tool">
      <summary>
        <Icon name={icon} size={15} />
        <span className="inline-call-name">{call.kind === "tool" ? toolLabel(call) : thought ? "思考" : "模型响应"}</span>
        {query && <span className="tool-query" title={query}>{query}</span>}
        <span className={call.error ? "inline-call-status call-error" : "inline-call-status"}>{status}</span>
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

function AssistantMessage({ text }: { text: string }) {
  return (
    <div className="assistant-message">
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

function ModelOutput({ call }: { call: ModelCall }) {
  const message = responseMessage(call.output);
  const thinking = thinkingText(message);
  return (
    <>
      {thinking && <DataBlock label="思考内容" value={thinking} />}
      {!thinking && message && call.reasoning && call.reasoning.id !== "off" &&
        <p className="trace-wait">本次模型响应没有返回思考内容。</p>}
      {typeof message?.content === "string" && message.content &&
        <DataBlock label="回复文本" value={message.content} />}
      {message?.tool_calls !== undefined && <DataBlock label="发出的工具调用" value={message.tool_calls} />}
      <details className="raw-request">
        <summary><span className="expand-icon"><Icon name="chevron" size={13} /></span>响应原始 JSON</summary>
        <DataBlock label="实际响应正文" value={call.output} />
      </details>
    </>
  );
}

type TraceTarget = { turnId: number; callId: string };

function Inspector({ open, turns, selectedTurn, target, onSelect, onInspect, onClose, onShowQuestion, traces }: {
  open: boolean;
  turns: Turn[];
  selectedTurn: number | null;
  target: TraceTarget | null;
  onSelect: (id: number | null) => void;
  onInspect: (turnId: number, callId: string) => void;
  onClose: () => void;
  onShowQuestion?: () => void;
  traces: SimulationTrace[];
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const turn = turns.find((item) => item.id === selectedTurn) ?? turns.at(-1);
  const calls = turn?.entries.filter((entry): entry is Call => entry.kind !== "assistant") ?? [];
  const modelCount = calls.filter((call) => call.kind === "model").length;

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !open) return;
    if (!target) {
      container.scrollTop = 0;
      return;
    }
    const element = Array.from(container.querySelectorAll<HTMLDetailsElement>("[data-call-id]"))
      .find((item) => item.dataset.callId === target.callId);
    if (element) {
      element.open = true;
      container.scrollTop += element.getBoundingClientRect().top - container.getBoundingClientRect().top - 12;
      element.querySelector("summary")?.focus({ preventScroll: true });
    }
  }, [open, target, turn?.id]);

  return (
    <aside className="inspector" id="trace-panel" aria-label="调用轨迹" hidden={!open}>
      <div className="inspector-header">
        <div>
          <h2>调用轨迹</h2>
          {turn && <p>{modelCount} 次模型请求 · {calls.length - modelCount} 次工具调用</p>}
        </div>
        <button type="button" className="icon-button" aria-label="关闭调用轨迹" onClick={onClose}><Icon name="close" size={19} /></button>
      </div>
      {onShowQuestion && <button type="button" className="secondary trace-question" onClick={onShowQuestion}>
        查看待答问题 <Icon name="arrow" size={14} />
      </button>}
      {turn && turns.length > 1 && (
        <label className="turn-selector">
          <span className="visually-hidden">查看对话轮次</span>
          <select value={selectedTurn ?? "latest"} onChange={(event) => onSelect(event.target.value === "latest" ? null : Number(event.target.value))}>
            <option value="latest">最新一轮</option>
            {turns.map((item, index) => <option key={item.id} value={item.id}>第 {index + 1} 轮 · {item.message.slice(0, 40)}</option>)}
          </select>
        </label>
      )}
      <div className="inspector-scroll" ref={scrollRef}>
        <SimulationTraces traces={traces} />
        {!calls.length && <p className="inspector-empty">{turn?.status === "running" ? "正在等待模型请求…" : "发送一条消息后，这里会显示模型和工具调用。"}</p>}
        {turn && calls.map((call, index) => (
          <details className={target?.callId === call.id ? "trace-call selected" : "trace-call"}
            key={`${turn?.id}-${call.kind}-${call.id}`} data-call-id={call.id}
            open={target?.callId === call.id ? true : undefined}>
            <summary>
              <span className="expand-icon"><Icon name="chevron" size={13} /></span>
              <span className="trace-name">
                <strong>{call.kind === "model" ? call.role === "main" ? "主 Agent" : "模型请求" : toolLabel(call)}</strong>
                <span>{call.kind === "model" ? call.name : toolQuery(call)}</span>
              </span>
              <span className="trace-index">{String(index + 1).padStart(2, "0")}</span>
              <Status call={call} ended={turn.status !== "running" && turn.status !== "waiting"} />
            </summary>
            <div className="trace-body">
              <h3>输入</h3>
              {call.kind === "model" && call.cache && <p className="trace-wait">缓存命中 {call.cache.hit ?? "—"} · 未命中 {call.cache.miss ?? "—"}</p>}
              {call.kind === "model" && call.reasoning && <p className="trace-wait">思考强度 · {call.reasoning.label}</p>}
              {call.kind === "model" ? <ModelInput input={call.input} /> : (
                <>
                  <div className="tool-origin">
                    <code title={call.callId}>{call.callId}</code>
                    <button type="button" className="text-button" onClick={() => onInspect(turn.id, call.modelId)}>
                      查看发起请求 <Icon name="arrow" size={14} />
                    </button>
                  </div>
                  <DataBlock label="调用参数" value={call.input} />
                </>
              )}
              <h3>{call.kind === "model" ? "响应" : "结果"}</h3>
              {call.kind === "model" && (call.httpStatus !== undefined || call.finishReason) &&
                <p className="trace-wait">
                  {call.httpStatus !== undefined && `HTTP ${call.httpStatus}`}
                  {call.httpStatus !== undefined && call.finishReason && " · "}
                  {call.finishReason && <>结束原因 <code>{call.finishReason}</code></>}
                </p>}
              {call.output !== undefined && (call.kind === "model"
                ? <ModelOutput call={call} /> : <DataBlock label="工具返回" value={call.output} />)}
              {call.error && <p className="call-error"><code>{call.error.code}</code> {call.error.message}</p>}
              {call.durationMs === undefined && <p className="trace-wait">{statusText(call, turn.status !== "running" && turn.status !== "waiting")}</p>}
            </div>
          </details>
        ))}
        {turn?.error && <p className="call-error trace-error"><code>{turn.error.code}</code> {turn.error.message}</p>}
      </div>
    </aside>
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
          <a className="wordmark" href="/">PathLab<span>.</span></a>
          <button className="toolbar-button history-toggle" type="button" ref={historyToggle}
            aria-expanded={historyOpen} aria-controls="research-history" aria-label="研究历史" onClick={() => {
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
          {(inResearch || loadError) && <button className="toolbar-button new-chat" type="button" onClick={() => startOver()}
            disabled={streaming || opening} aria-label="新建研究">
            <Icon name="new" /> <span>新建研究</span>
          </button>}
          <button className="toolbar-button trace-toggle" type="button" ref={traceToggle} aria-expanded={traceOpen}
            aria-controls="trace-panel" aria-label="调用轨迹" onClick={() => {
              setHistoryOpen(false);
              setTraceOpen(!traceOpen);
            }}>
            <Icon name="trace" /> <span>调用轨迹</span>
          </button>
          <SignOut />
        </div>
      </header>
      <div className={traceOpen ? "workbench-layout inspector-open" : "workbench-layout"}>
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
              {chat.turns.map((turn) => {
                const last = turn.entries.at(-1);
                const reply = turn.status === "done" && last?.kind === "assistant" ? last : undefined;
                const process = reply ? turn.entries.slice(0, -1) : turn.entries;
                const ended = turn.status !== "running" && turn.status !== "waiting";
                const entries = process.map((entry, index) => {
                  if (entry.kind === "assistant") return <AssistantMessage key={`${entry.id}-${index}`} text={entry.text} />;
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
                  <section className="turn" key={turn.id} aria-label="一轮对话">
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
            {!inResearch && !opening && <h1>你正站在哪个岔路口？</h1>}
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
            {!inResearch && !opening && <button className="example-button" type="button" onClick={() => { setDraft(example); inputRef.current?.focus(); }}>
              <span>试试一个例子</span> 去外地工作，还是留在爱的人身边 <Icon name="arrow" size={14} />
            </button>}
            {preferencesReady && (!model || invalidReasoning || !zhihuReady) && <p className="muted setup-hint">
              {!model ? modelCatalog.error ?? (modelCatalog.models.length ? "原来的模型已不可用，请手动选择。" : "模型尚未配置。请在服务端填写模型配置。")
                : invalidReasoning ? "原来的思考档位已不可用，请确认新的配置。" : "搜索尚未配置。请在服务端填写知乎凭证。"}
            </p>}
          </section>
          </>}
          </section>
        </main>
        <Inspector open={traceOpen} turns={chat.turns} selectedTurn={selectedTurn} target={target} onInspect={inspect}
          onSelect={(id) => { setSelectedTurn(id); setTarget(null); }} onClose={closeTrace}
          onShowQuestion={waiting ? showQuestion : undefined} traces={simulation?.traces ?? []} />
        {historyOpen && <HistoryPanel items={historyItems} activeId={chat.conversationId} loading={historyLoading} error={historyError}
          disabled={streaming || opening} onClose={closeHistory} onOpen={(id) => { void openConversation(id); }}
          onRename={renameConversation} onDelete={deleteConversation} />}
      </div>
    </div>
  );
}
