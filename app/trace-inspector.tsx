"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CanvasSubmission } from "@/lib/canvas-interactions";
import type { ContextBytes, ProbeError } from "@/lib/probe-events";
import { flashContextWindow, isDeepSeekFlash } from "@/lib/model-usage";
import { callState, formatDuration, record, responseMessage, statusText, thinkingText, toolLabel, toolQuery, type AssistantText, type Call, type ModelCall } from "./call-utils";
import { Disclosure } from "./disclosure";
import { Icon } from "./icons";
import { completedModelCalls, contextTokens, formatCost, formatHitRate, formatK, formatTokens, summarizeModelUsage, type UsageSummary } from "./usage-stats";

type TraceTurn = {
  id: number;
  message: string;
  canvasSubmission?: CanvasSubmission;
  status: "running" | "waiting" | "done" | "stopped" | "error";
  entries: (Call | AssistantText)[];
  error?: ProbeError;
};

const submissionKinds: Record<CanvasSubmission["type"], string> = {
  thought: "Thought",
  question: "问答",
  experiment: "实验",
  continuation: "继续",
};

function turnMessage(turn: TraceTurn) {
  const submission = turn.canvasSubmission;
  if (submission?.type === "question") return submission.question;
  if (submission?.type === "thought" || submission?.type === "experiment") return submission.title;
  if (submission?.type === "continuation") return submission.response || submission.invitation;
  return turn.message;
}

function oneLine(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

function Status({ call, ended }: { call: Call; ended: boolean }) {
  const state = callState(call, ended);
  return (
    <span className="call-status" data-state={state}>
      <span>{statusText(call, ended)}</span>
      {call.durationMs !== undefined && <span className="duration">{formatDuration(call.durationMs)}</span>}
    </span>
  );
}

// memo 避免流式事件频繁重渲染时反复序列化大对象（Agent 面板始终挂载）。
export const DataBlock = memo(function DataBlock({ label, value }: { label: string; value: unknown }) {
  const [copyState, setCopyState] = useState<"" | "ok" | "fail">("");
  const content = useMemo(() => typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? ""), [value]);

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
});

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

const contextLabels = {
  system: "系统提示词",
  history: "历史消息",
  user: "用户原文",
  workbench: "工作台状态",
  exchange: "本轮模型与工具消息",
  tools: "工具定义",
} satisfies Record<keyof ContextBytes, string>;
const contextKeys = Object.keys(contextLabels) as (keyof ContextBytes)[];
const percentFormat = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 1 });

function UsageNumbers({ usage }: { usage: UsageSummary }) {
  return <dl className="usage-numbers">
    <div><dt>输入</dt><dd>{formatTokens(usage.input)}</dd></div>
    <div><dt>输出</dt><dd>{formatTokens(usage.output)}</dd></div>
    <div><dt>命中</dt><dd>{formatHitRate(usage.hitRate)}</dd></div>
    <div><dt>费用</dt><dd>{formatCost(usage.cost)}</dd></div>
  </dl>;
}

function RequestContext({ call, position, ended }: { call: ModelCall; position: number; ended: boolean }) {
  const bytes = call.contextBytes;
  const total = bytes ? contextKeys.reduce((sum, key) => sum + bytes[key], 0) : 0;
  const segments = bytes ? contextKeys.filter((key) => bytes[key] > 0)
    .map((key) => ({ key, share: bytes[key] / total })) : [];
  const occupied = contextTokens(call);
  const model = record(call.output)?.model ?? call.name;

  return (
    <section className="agent-context" aria-labelledby="agent-context-heading">
      <div className="agent-context-heading">
        <h3 id="agent-context-heading">上下文构成</h3>
        <span className="agent-request-label">请求 {position} · {call.name}</span>
      </div>
      <p className="request-occupancy">上下文 {formatK(occupied)}{occupied !== undefined && isDeepSeekFlash(model) && ` / ${formatK(flashContextWindow)}`}</p>
      {!call.usage && <p className="context-meta">
        {!ended && call.durationMs === undefined ? "等待上下文占用" : "暂无上下文占用"}
      </p>}
      {bytes ? (
        <>
          <div className="context-bar request-context-bar" aria-hidden="true">
            {segments.map(({ key, share }) => <span key={key} data-part={key} style={{ flexBasis: `${share * 100}%` }} />)}
          </div>
          <ul className="context-legend" aria-label="上下文各部分的字节占比">
            {segments.map(({ key, share }) => (
              <li key={key} data-part={key} title={`${bytes[key].toLocaleString("zh-CN")} 字节`}>
                <span className="context-swatch" aria-hidden="true" />
                <span>{contextLabels[key]}</span>
                <span>{share < .001 ? "<0.1%" : percentFormat.format(share)}</span>
              </li>
            ))}
          </ul>
          <p className="context-meta">按消息及工具定义的 JSON 字节</p>
        </>
      ) : <p className="context-meta">这次请求没有可用的分段数据，完整正文见调用详情。</p>}
    </section>
  );
}

export function AgentStatus({ turns, modelUsage }: { turns: TraceTurn[]; modelUsage: UsageSummary }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [selectedTurn, setSelectedTurn] = useState<number | null>(null);
  const [inspectedCallId, setInspectedCallId] = useState<string | null>(null);
  const turn = turns.find((item) => item.id === selectedTurn) ?? turns.at(-1);
  const calls = turn?.entries.filter((entry): entry is Call => entry.kind !== "assistant") ?? [];
  const models = calls.filter((call): call is ModelCall => call.kind === "model");
  const selected = models.find((call) => call.id === inspectedCallId) ?? models.at(-1);
  const ended = turn?.status !== "running" && turn?.status !== "waiting";
  const missing = modelUsage.missingCost > 0 || modelUsage.missingUsage > 0;

  function inspect(turnId: number, callId: string) {
    setSelectedTurn(turnId);
    setInspectedCallId(callId);
  }

  function jumpToRequest(turnId: number, callId: string) {
    inspect(turnId, callId);
    window.requestAnimationFrame(() => {
      const container = scrollRef.current;
      const element = document.getElementById(`agent-call-${callId}`);
      if (!container || !element) return;
      container.scrollTop += element.getBoundingClientRect().top - container.getBoundingClientRect().top - 12;
      element.querySelector("summary")?.focus({ preventScroll: true });
    });
  }

  return (
    <div className="agent-status-scroll" ref={scrollRef}>
      {turn && <section className="agent-context" aria-labelledby="dialog-usage-heading">
        <div className="agent-context-heading">
          <h3 id="dialog-usage-heading">用量汇总</h3>
          {missing && <span className="context-meta">部分用量或费用缺失</span>}
        </div>
        <UsageNumbers usage={modelUsage} />
        <Disclosure label={<><span>消息用量明细</span><span className="usage-breakdown-count">{turns.length} 条</span></>}
          toggleClassName="usage-breakdown-toggle">
          <div className="usage-table-wrap">
            <table className="usage-table">
              <thead>
                <tr>
                  <th scope="col">消息</th>
                  <th scope="col">输入</th>
                  <th scope="col">输出</th>
                  <th scope="col">命中</th>
                  <th scope="col">费用</th>
                </tr>
              </thead>
              <tbody>
                {turns.map((item, index) => {
                  const usage = summarizeModelUsage(completedModelCalls(item));
                  const message = oneLine(turnMessage(item));
                  return <tr key={item.id}>
                    <th scope="row">
                      <span className="usage-message-cell">
                        <span className="usage-message-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                        {item.canvasSubmission && <span className="usage-message-kind" title="画布提交">{submissionKinds[item.canvasSubmission.type]}</span>}
                        <span className="usage-message-label" title={message}>{message}</span>
                      </span>
                    </th>
                    <td>{formatTokens(usage.input)}</td>
                    <td>{formatTokens(usage.output)}</td>
                    <td>{formatHitRate(usage.hitRate)}</td>
                    <td>{formatCost(usage.cost)}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        </Disclosure>
      </section>}
      {turn && (turns.length > 1 || selectedTurn !== null) && (
        <label className="turn-selector">
          <span className="visually-hidden">查看对话轮次</span>
          <select value={selectedTurn ?? "latest"} onChange={(event) => {
            setSelectedTurn(event.target.value === "latest" ? null : Number(event.target.value));
            setInspectedCallId(null);
          }}>
            <option value="latest">最新一轮</option>
            {turns.map((item, index) => <option key={item.id} value={item.id}>第 {index + 1} 轮 · {Array.from(item.message).slice(0, 40).join("")}</option>)}
          </select>
        </label>
      )}
      {selected && <RequestContext call={selected} position={calls.indexOf(selected) + 1} ended={ended} />}
      {!calls.length && <p className="agent-status-empty">
        {turn?.status === "running" ? "正在等待模型请求…" : "发送一条消息后，这里会显示模型和工具调用。"}
      </p>}
      {turn && calls.length > 0 && <section aria-labelledby="agent-trace-heading">
        <div className="agent-trace-heading">
          <h3 id="agent-trace-heading">调用轨迹</h3>
          <span>{models.length} 次模型请求 · {calls.length - models.length} 次工具调用</span>
        </div>
        {calls.map((call, index) => (
          <details className={selected?.id === call.id ? "trace-call selected" : "trace-call"}
            key={call.id} id={`agent-call-${call.id}`}
            open={call.kind === "model" ? inspectedCallId === call.id : undefined}>
            <summary onClick={call.kind === "model" ? (event) => {
              event.preventDefault();
              if (inspectedCallId === call.id) setInspectedCallId(null);
              else inspect(turn.id, call.id);
            } : undefined}>
              <span className="expand-icon"><Icon name="chevron" size={13} /></span>
              <span className="trace-name">
                <strong>{call.kind === "model" ? call.name : toolLabel(call)}</strong>
                {call.kind === "tool" && <span>{toolQuery(call)}</span>}
              </span>
              <span className="trace-index">{String(index + 1).padStart(2, "0")}</span>
              <Status call={call} ended={ended} />
            </summary>
            <div className="trace-body">
              <h3>输入</h3>
              {call.kind === "model" && call.reasoning && <p className="trace-wait">思考强度 · {call.reasoning.label}</p>}
              {call.kind === "model" ? inspectedCallId === call.id && <ModelInput input={call.input} /> : (
                <>
                  <div className="tool-origin">
                    <code title={call.callId}>{call.callId}</code>
                    <button type="button" className="text-button" onClick={() => jumpToRequest(turn.id, call.modelId)}>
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
                ? inspectedCallId === call.id && <ModelOutput call={call} /> : <DataBlock label="工具返回" value={call.output} />)}
              {call.error && <p className="call-error"><code>{call.error.code}</code> {call.error.message}</p>}
              {call.durationMs === undefined && <p className="trace-wait">{statusText(call, ended)}</p>}
            </div>
          </details>
        ))}
      </section>}
      {turn?.error && <p className="call-error trace-error"><code>{turn.error.code}</code> {turn.error.message}</p>}
    </div>
  );
}
