"use client";

import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { canvasItemTitle, continuationResponseText, type CanvasSubmission } from "@/lib/canvas-interactions";
import type { ProbeError } from "@/lib/probe-events";
import { flashContextWindow, isDeepSeekFlash } from "@/lib/model-usage";
import { buildSnapshot, formatContextBytes, initialSnapshot, turnSnapshot, type ContextSegment, type ContextSnapshot } from "@/lib/client/context-assembly";
import { formatToolDiagnostics, record, type AssistantText, type Call } from "@/lib/client/call-utils";
import { Disclosure } from "@/components/ui/disclosure";
import { Icon } from "@/components/ui/icons";
import { completedModelCalls, contextTokens, formatCost, formatHitRate, formatK, formatTokens, summarizeModelUsage, type UsageSummary } from "@/lib/client/usage-stats";
import { useCopyFeedback } from "@/hooks/use-copy-feedback";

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
  questions: "问答",
  batch: "画布内容",
  experiment: "实验",
  continuation: "继续",
};

function turnMessage(turn: TraceTurn) {
  const submission = turn.canvasSubmission;
  if (submission?.type === "question") return canvasItemTitle(submission);
  if (submission?.type === "questions") return submission.message || submission.answers.map(canvasItemTitle).join("、");
  if (submission?.type === "batch") return submission.message || submission.items.map(canvasItemTitle).join("、");
  if (submission?.type === "thought" || submission?.type === "experiment") return submission.title;
  if (submission?.type === "continuation") return continuationResponseText(submission.response) || submission.invitation;
  return turn.message;
}

function oneLine(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

// memo 避免流式事件频繁重渲染时反复序列化大对象（Agent 面板始终挂载）。
export const DataBlock = memo(function DataBlock({ label, value }: { label: string; value: unknown }) {
  const { state: copyState, copy } = useCopyFeedback();
  const content = useMemo(() => typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? ""), [value]);

  return (
    <div className="data-block">
      <div className="data-label">
        <span>{label}</span>
        <button type="button" className="paper-action is-quiet icon-button copy-button" data-copied={copyState === "ok" || undefined}
          aria-label={`复制${label}`} title={`复制${label}`} onClick={() => void copy(content)}>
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

function UsageNumbers({ usage }: { usage: UsageSummary }) {
  return <dl className="usage-numbers">
    <div><dt>输入</dt><dd>{formatTokens(usage.input)}</dd></div>
    <div><dt>输出</dt><dd>{formatTokens(usage.output)}</dd></div>
    <div><dt>命中</dt><dd>{formatHitRate(usage.hitRate)}</dd></div>
    <div><dt>费用</dt><dd>{formatCost(usage.cost)}</dd></div>
  </dl>;
}

function ContextRowSummary({ label, detail, bytes, change }: { label: string; detail?: string; bytes: number; change?: string }) {
  return <summary className="context-row-summary">
    <span className="expand-icon"><Icon name="chevron" size={13} /></span>
    <span className="context-text">
      <span className="context-name">{label}</span>
      {detail && <span className="context-detail">{detail}</span>}
    </span>
    <span className="context-size">{formatContextBytes(bytes)}</span>
    <span className="context-marker" data-added={Boolean(change) || undefined}>
      {change && <span className="visually-hidden">{change}</span>}
    </span>
  </summary>;
}

function ContextRow({ segment }: { segment: ContextSegment }) {
  return (
    <details className="context-row">
      <ContextRowSummary label={segment.label} detail={segment.detail} bytes={segment.bytes}
        change={segment.diff === "added" ? "新增" : undefined} />
      <div className="context-body">
        <DataBlock label={segment.label} value={segment.content} />
      </div>
    </details>
  );
}

function ContextHistory({ segments }: { segments: ContextSegment[] }) {
  const added = segments.filter(({ diff }) => diff === "added").length;
  const bytes = segments.reduce((sum, segment) => sum + segment.bytes, 0);
  return (
    <details className="context-row">
      <ContextRowSummary label="之前轮次" detail={`${segments.length} 条消息`} bytes={bytes}
        change={added > 0 ? `新增 ${added} 段` : undefined} />
      <div className="context-history">
        {segments.map((segment) => <ContextRow key={segment.key} segment={segment} />)}
      </div>
    </details>
  );
}

function ContextChanges({ snapshot, index }: { snapshot: ContextSnapshot; index: number }) {
  const added = snapshot.segments.filter(({ diff }) => diff === "added");
  const addedBytes = added.reduce((sum, segment) => sum + segment.bytes, 0);
  const note = snapshot.rewritten ? "切换模型，历史被压缩" : snapshot.removed > 0 ? `${snapshot.removed} 段未保留` : undefined;
  if (!added.length && !note) return null;
  return <div className="assembly-summary" title={`相对第 ${index} 轮`}>
    {added.length > 0 && <span className="assembly-added">
      <span className="context-marker" data-added aria-hidden="true" />新增 {added.length} 段 · {formatContextBytes(addedBytes)}
    </span>}
    {note && <span>{note}</span>}
  </div>;
}

function ContextAssembly({ snapshot }: { snapshot: ContextSnapshot }) {
  if (!snapshot.segments.length) return <p className="agent-status-empty">本轮没有可用的上下文内容。</p>;
  const groups: (ContextSegment | ContextSegment[])[] = [];
  for (const segment of snapshot.segments) {
    const last = groups.at(-1);
    if (segment.kind === "history" && Array.isArray(last)) last.push(segment);
    else if (segment.kind === "history") groups.push([segment]);
    else groups.push(segment);
  }
  return <div className="context-stack">
    {groups.map((group, order) => Array.isArray(group)
      ? <ContextHistory key={`history-${order}`} segments={group} />
      : <ContextRow key={group.key} segment={group} />)}
  </div>;
}

function SnapshotState({ snapshot, calls, initial }: { snapshot: ContextSnapshot; calls: Call[]; initial: boolean }) {
  if (initial) return (
    <div className="snapshot-state">
      <span className="snapshot-model">{snapshot.call.name}</span>
      <span>初始配置</span>
    </div>
  );
  const occupied = contextTokens(snapshot.call);
  const model = record(snapshot.call.output)?.model ?? snapshot.call.name;
  const requests = calls.filter((call) => call.kind === "model").length;
  const tools = calls.length - requests;
  const revision = snapshot.segments.findLast((segment) => segment.kind === "injection" && segment.label === "画布索引")?.detail;
  return (
    <div className="snapshot-state">
      <span><span className="snapshot-model">{snapshot.call.name}</span>{snapshot.call.reasoning && ` · ${snapshot.call.reasoning.label}`}</span>
      <span>{requests} 次请求 · {tools} 次工具</span>
      {revision && <span>画布 {revision}</span>}
      <span>上下文 {formatK(occupied)}{occupied !== undefined && isDeepSeekFlash(model) && ` / ${formatK(flashContextWindow)}`}</span>
    </div>
  );
}

function TurnStepper({ turns, index, onSelect }: {
  turns: TraceTurn[];
  index: number;
  onSelect: (index: number | null) => void;
}) {
  if (!turns.length) return null;
  const latest = index >= turns.length - 1;
  return (
    <div className="turn-stepper">
      <button type="button" className="turn-step previous" aria-label="上一轮" disabled={index <= -1}
        onClick={() => onSelect(index - 1)}>
        <Icon name="chevron" size={14} />
      </button>
      <span className="turn-step-label" aria-label={`第 ${index < 0 ? 0 : index + 1} 轮，共 ${turns.length} 轮`}>
        {index < 0 ? 0 : index + 1}<span>/{turns.length}</span>
      </span>
      <button type="button" className="turn-step next" aria-label="下一轮" disabled={latest}
        onClick={() => onSelect(index + 1)}>
        <Icon name="chevron" size={14} />
      </button>
      {!latest && <button type="button" className="turn-step-latest" onClick={() => onSelect(null)}>最新</button>}
    </div>
  );
}

function ToolDiagnosticsCopy({ calls, turnNumber, ended }: { calls: Call[]; turnNumber: number; ended: boolean }) {
  const { state, copy } = useCopyFeedback();
  const feedback = state === "ok" ? "已复制" : state === "fail" ? "无法复制" : "";
  return <>
    <button type="button" className="paper-action is-quiet tool-diagnostics-copy" data-copied={state === "ok" || undefined}
      title="复制本轮工具调用的参数、回执和提示" onClick={() => void copy(formatToolDiagnostics(calls, turnNumber, ended))}>
      <Icon name={state === "ok" ? "check" : "copy"} size={15} />
      <span>{feedback || "复制工具诊断"}</span>
    </button>
    <span className="visually-hidden" role="status">{feedback}</span>
  </>;
}

export function AgentStatus({ turns, modelUsage, sampledUsage }: { turns: TraceTurn[]; modelUsage: UsageSummary; sampledUsage?: boolean }) {
  const [selected, setSelected] = useState<"initial" | number | null>(null);
  const turnContent = useRef<HTMLDivElement>(null);
  const slideOffset = useRef(0);
  const latest = Math.max(0, turns.length - 1);
  const found = typeof selected === "number" ? turns.findIndex((item) => item.id === selected) : -1;
  const index = selected === "initial" ? -1 : found >= 0 ? found : latest;
  const turn = index >= 0 ? turns[index] : undefined;
  const calls = (turn?.entries ?? []).filter((entry): entry is Call => entry.kind !== "assistant");
  const missing = modelUsage.missingCost > 0 || modelUsage.missingUsage > 0;
  const initial = useMemo(() => {
    const first = turns[0] ? turnSnapshot(turns[0]) : undefined;
    return first ? initialSnapshot(first) : undefined;
  }, [turns]);
  const previous = useMemo(() => {
    if (index <= -1) return undefined;
    if (index === 0) return initial;
    const prior = turns[index - 1];
    const call = prior && turnSnapshot(prior);
    return call ? buildSnapshot(call, prior) : initial;
  }, [index, turns, initial]);
  const snapshot = useMemo(() => {
    if (index < 0) return initial;
    if (!turn) return undefined;
    const call = turnSnapshot(turn);
    return call ? buildSnapshot(call, turn, previous) : undefined;
  }, [index, turn, initial, previous]);

  useLayoutEffect(() => {
    const content = turnContent.current;
    const offset = slideOffset.current;
    slideOffset.current = 0;
    if (!offset || typeof content?.animate !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = content.animate([
      { opacity: 0.4, transform: `translateX(${offset}px)` },
      { opacity: 1, transform: "translateX(0)" },
    ], { duration: 220, easing: "cubic-bezier(.22, 1, .36, 1)" });
    return () => animation.cancel();
  }, [index]);

  function selectTurn(next: number | null) {
    const target = next ?? latest;
    if (target === index) return;
    slideOffset.current = target < index ? -12 : 12;
    setSelected(next === null ? null : next < 0 ? "initial" : turns[next]?.id ?? null);
  }

  return (
    <div className="agent-status-scroll">
      {turns.length > 0 && <section className="agent-usage" aria-labelledby="dialog-usage-heading">
        <h3 id="dialog-usage-heading" className="agent-usage-heading">{sampledUsage ? "示例采样用量" : "用量汇总"}</h3>
        <UsageNumbers usage={modelUsage} />
        {(sampledUsage || missing) && <p className="usage-note">
          {[sampledUsage && "本次演示用量为零", missing && "部分用量或费用缺失"].filter(Boolean).join(" · ")}
        </p>}
        <Disclosure label="消息用量明细" toggleClassName="usage-breakdown-toggle">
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
                {turns.map((item, order) => {
                  const usage = summarizeModelUsage(completedModelCalls(item));
                  const message = oneLine(turnMessage(item));
                  return <tr key={item.id}>
                    <th scope="row">
                      <span className="usage-message-cell">
                        <span className="usage-message-index" aria-hidden="true">{String(order + 1).padStart(2, "0")}</span>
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
      <section className="agent-context" aria-labelledby="agent-context-heading">
        <div className="agent-context-heading">
          <h3 id="agent-context-heading">上下文装配</h3>
          {snapshot && index >= 0 && <ContextChanges snapshot={snapshot} index={index} />}
        </div>
        {turns.length > 0 && <div className="agent-turn-heading">
          <TurnStepper turns={turns} index={index} onSelect={selectTurn} />
          {turn && calls.some((call) => call.kind === "tool") &&
            <ToolDiagnosticsCopy key={turn.id} calls={calls} turnNumber={index + 1} ended={turn.status !== "running"} />}
        </div>}
        <div ref={turnContent} className="agent-turn-content">
          {snapshot && <SnapshotState snapshot={snapshot} calls={calls} initial={index < 0} />}
          {turn?.error && <p className="call-error trace-error"><code>{turn.error.code}</code> {turn.error.message}</p>}
          {snapshot ? <ContextAssembly snapshot={snapshot} /> : <p className="agent-status-empty">
            {turn?.status === "running" ? "正在等待模型请求…" : turns.length ? "本轮没有可用的上下文记录。" : "发送一条消息后，这里会显示上下文。"}
          </p>}
        </div>
      </section>
    </div>
  );
}
