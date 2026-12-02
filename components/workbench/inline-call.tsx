"use client";

import type { ReactNode, Ref } from "react";
import { archivedContinuationTool, toolNames } from "@/lib/tool-names";
import { record, resultItems, toolLabel, toolQuery, type ModelCall, type ToolCallView } from "@/lib/client/call-utils";
import { ExperienceToolPreview } from "@/components/experiences/experience-call";
import { safeLink } from "@/lib/client/safe-link";
import { ModelInlineCall } from "@/components/agent/model-call";
import { AgentToolCall } from "@/components/agent/tool-call";

export function InlineCall({ call, ended, live = false, children, ref }: {
  call: ModelCall | ToolCallView; ended: boolean; live?: boolean; children?: ReactNode; ref?: Ref<HTMLDivElement>;
}) {
  if (call.kind === "model") return <ModelInlineCall call={call} ended={ended} live={live} />;
  const { name } = call;
  const canvasTool = name === toolNames.readCanvas || name === toolNames.editCanvas;
  const continuation = name === archivedContinuationTool;
  const offer = continuation ? record(call.output ?? call.input) : undefined;
  const search = call.name.startsWith("search_");
  const query = toolQuery(call);
  const items = search ? resultItems(call.output) : undefined;
  const icon = canvasTool ? "document" : continuation ? "arrow" : "search";
  const result = canvasTool ? <ExperienceToolPreview call={call} ended={ended} />
    : continuation ? <p className="preview-query">{String(offer?.invitation ?? offer?.request ?? "")}</p>
      : search ? <>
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
    </> : undefined;
  return <AgentToolCall ref={ref} call={call} ended={ended} title={toolLabel(call)} icon={icon} query={query}
    after={children} hideErrorCode={canvasTool} result={result} />;
}
