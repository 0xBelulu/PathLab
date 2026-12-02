"use client";

import type { ReactNode, Ref } from "react";
import { AgentToolCall } from "@/components/agent/tool-call";
import { record, resultItems, toolLabel, toolQuery, type ToolCallView } from "@/lib/client/call-utils";
import { safeLink } from "@/lib/client/safe-link";

export function SearchToolCall({ call, ended, after, ref }: {
  call: ToolCallView; ended: boolean; after?: ReactNode; ref?: Ref<HTMLDivElement>;
}) {
  const items = resultItems(call.output);
  return <AgentToolCall ref={ref} call={call} ended={ended} title={call.label ?? toolLabel(call)} icon="search"
    query={toolQuery(call)} after={after} result={<>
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
      {call.output === undefined && !call.error && <p className="tool-result-note">
        {call.durationMs === undefined && !ended ? "正在搜索…" : "未收到搜索结果。"}
      </p>}
    </>} />;
}
