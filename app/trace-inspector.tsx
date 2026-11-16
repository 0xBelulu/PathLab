"use client";

import { useEffect, useRef, useState } from "react";
import type { ProbeError } from "@/lib/probe-events";
import type { SimulationTrace } from "@/lib/simulation";
import { callState, formatDuration, record, responseMessage, statusText, thinkingText, toolLabel, toolQuery, type AssistantText, type Call } from "./call-utils";
import { Icon } from "./icons";
import { SimulationTraces } from "./simulation-workspace";

export type TraceTarget = { turnId: number; callId: string };

type TraceTurn = {
  id: number;
  message: string;
  status: "running" | "waiting" | "done" | "stopped" | "error";
  entries: (Call | AssistantText)[];
  error?: ProbeError;
};

function Status({ call, ended }: { call: Call; ended: boolean }) {
  const state = callState(call, ended);
  return (
    <span className="call-status" data-state={state}>
      <span>{statusText(call, ended)}</span>
      {call.durationMs !== undefined && <span className="duration">{formatDuration(call.durationMs)}</span>}
    </span>
  );
}

function DataBlock({ label, value }: { label: string; value: unknown }) {
  const [copyState, setCopyState] = useState<"" | "ok" | "fail">("");
  const content = typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? "");

  useEffect(() => {
    if (!copyState) return;
    const timer = window.setTimeout(() => setCopyState(""), 1_600);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  return (
    <div className="data-block">
      <div className="data-label">
        <span>{label}</span>
        <button type="button" className="icon-button copy-button" data-copied={copyState === "ok" || undefined}
          aria-label={`复制${label}`} title={`复制${label}`} onClick={async () => {
            try {
              await navigator.clipboard.writeText(content);
              setCopyState("ok");
            } catch {
              setCopyState("fail");
            }
          }}>
          {copyState === "ok" ? <><Icon name="check" size={14} /><span>已复制</span></>
            : copyState === "fail" ? <span>无法复制</span>
              : <Icon name="copy" size={15} />}
        </button>
      </div>
      <span className="visually-hidden" role="status">
        {copyState === "ok" ? "已复制" : copyState === "fail" ? "无法复制" : ""}
      </span>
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

function ModelOutput({ call }: { call: Call }) {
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

export function Inspector({ turns, selectedTurn, target, onSelect, onInspect, onClose, onShowQuestion, traces }: {
  turns: TraceTurn[];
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
    if (!container) return;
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
  }, [target, turn?.id]);

  return (
    <aside className="inspector" id="trace-panel" aria-label="调用轨迹">
      <div className="inspector-header">
        <div>
          <p className="panel-kicker">TRACE</p>
          <h2>调用轨迹</h2>
          {turn && <p className="panel-meta">{modelCount} 次模型请求 · {calls.length - modelCount} 次工具调用</p>}
        </div>
        <button type="button" className="icon-button" aria-label="关闭调用轨迹" title="关闭调用轨迹" onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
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
        {!calls.length && <div className="inspector-empty">
          <span className="empty-mark" aria-hidden="true"><Icon name="trace" size={20} /></span>
          <p>{turn?.status === "running" ? "正在等待模型请求…" : "发送一条消息后，这里会显示模型和工具调用。"}</p>
        </div>}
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
