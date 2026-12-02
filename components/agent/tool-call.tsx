"use client";

import type { ReactNode, Ref } from "react";
import { DataBlock } from "@/components/agent/data-block";
import { CallDisclosure } from "@/components/ui/disclosure";
import type { IconName } from "@/components/ui/icons";
import { callState, statusText, type ToolCallView } from "@/lib/client/call-utils";

export function AgentToolCall({ call, ended, title, icon = "document", query, result, after, hideErrorCode, ref }: {
  call: ToolCallView;
  ended: boolean;
  title?: string;
  icon?: IconName;
  query?: string;
  result?: ReactNode;
  after?: ReactNode;
  hideErrorCode?: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  return <CallDisclosure ref={ref} title={title ?? call.label ?? call.name} icon={icon} query={query}
    status={statusText(call, ended)} state={after ? "waiting" : callState(call, ended)} after={after}>
    {query && <p className="preview-query">{query}</p>}
    {call.error && <p className="call-error">{!hideErrorCode && <code>{call.error.code} </code>}{call.error.message}</p>}
    {result !== undefined ? result : <>
      {call.input !== undefined && <DataBlock label="调用参数" value={call.input} />}
      {call.output !== undefined && <DataBlock label="工具返回" value={call.output} />}
      {call.output === undefined && !call.error && <p className="tool-result-note">
        {call.durationMs === undefined ? ended ? "调用已中断，未收到工具结果。" : "正在等待工具结果…" : "工具未返回内容。"}
      </p>}
    </>}
  </CallDisclosure>;
}
