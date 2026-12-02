"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { callState, elapsedLabel, modelThought, responseMessage, statusText, type ModelCall } from "@/lib/client/call-utils";
import { CallDisclosure } from "@/components/ui/disclosure";
import { DataBlock } from "@/components/agent/data-block";

const modelPhaseLabels = { answer: "正在生成回复", tool_arguments: "正在准备工具参数", finishing: "正在结束调用" };

export function ModelInlineCall({ call, ended, live, query, showReceipt = false }: {
  call: ModelCall; ended: boolean; live: boolean; query?: string; showReceipt?: boolean;
}) {
  const thought = modelThought(call);
  const running = live && !ended && call.durationMs === undefined;
  const thinking = running && Boolean(thought) && !call.streamPhase;
  const automaticOpen = thinking || (showReceipt && Boolean(call.error));
  const [disclosure, setDisclosure] = useState({ automaticOpen, open: automaticOpen });
  const open = automaticOpen === disclosure.automaticOpen ? disclosure.open : automaticOpen;
  if (automaticOpen !== disclosure.automaticOpen) setDisclosure({ automaticOpen, open });
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);

  useLayoutEffect(() => {
    if (open && follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [open, thought]);

  const liveStatus = showReceipt && running && call.streamPhase ? modelPhaseLabels[call.streamPhase] : undefined;
  const status = liveStatus ?? (thought && call.durationMs !== undefined && !call.error
    ? `耗时 ${elapsedLabel(call.durationMs)}` : statusText(call, ended));
  const response = showReceipt ? responseMessage(call.output) : undefined;
  const result = typeof response?.content === "string" && response.content.trim() ? response.content : undefined;
  const toolCalls = Array.isArray(response?.tool_calls) ? response.tool_calls.length : 0;
  const modelLabel = [call.name, call.reasoning?.label].filter(Boolean).join(" · ");
  const actionLabel = thinking ? "正在思考" : showReceipt ? "调用模型" : "思考";
  const title = call.error && (showReceipt || !thought) ? "模型调用异常" : actionLabel;
  return <>
    {(showReceipt || thought || call.error) && <CallDisclosure title={title}
      icon="thinking" query={query ?? (showReceipt ? modelLabel : undefined)} state={callState(call, ended)}
      status={!showReceipt && running && call.drafts ? undefined : status}
      open={open} onOpenChange={(expanded) => setDisclosure({ automaticOpen, open: expanded })}
      scrollRef={scroll} onScroll={(event) => {
        const element = event.currentTarget;
        follow.current = element.scrollHeight - element.scrollTop - element.clientHeight <= 8;
      }}>
      {thought && <p className="thinking-preview">{thought}</p>}
      {call.error && <p className="call-error"><code>{call.error.code} </code>{call.error.message}</p>}
      {result && <DataBlock label="模型回复" value={result} />}
      {toolCalls > 0 && <p className="tool-result-note">模型发起了 {toolCalls} 次工具调用。</p>}
      {showReceipt && !result && !toolCalls && !thought && !call.error && <p className="tool-result-note">
        {running ? "正在等待模型回复…" : call.durationMs === undefined ? "模型调用已中断。" : "已收到模型回复。"}
      </p>}
    </CallDisclosure>}
  </>;
}
