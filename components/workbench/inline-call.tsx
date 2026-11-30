"use client";

import type { ReactNode, Ref } from "react";
import { canonicalToolName, toolNames } from "@/lib/tool-names";
import {
  callState, record, responseMessage, resultItems, statusText,
  toolLabel, toolQuery, type ModelCall, type ToolCallView,
} from "@/lib/client/call-utils";
import { Icon } from "@/components/ui/icons";
import { DataBlock } from "@/components/agent/trace-inspector";
import { ExperienceToolPreview } from "@/components/experiences/experience-call";
import { CallDisclosure } from "@/components/ui/disclosure";
import { safeLink } from "@/lib/client/safe-link";
import { ModelInlineCall } from "@/components/agent/model-call";

export function InlineCall({ call, ended, live = false, children, ref }: {
  call: ModelCall | ToolCallView; ended: boolean; live?: boolean; children?: ReactNode; ref?: Ref<HTMLDivElement>;
}) {
  if (call.kind === "model") return <ModelInlineCall call={call} ended={ended} live={live} />;
  const name = canonicalToolName(call.name);
  const canvasTool = name === toolNames.readCanvas || name === toolNames.editCanvas;
  const continuation = name === toolNames.offerContinuation;
  const offer = continuation ? record(call.output ?? call.input) : undefined;
  const search = call.name.startsWith("search_");
  const query = toolQuery(call);
  const items = search ? resultItems(call.output) : undefined;
  const icon = canvasTool ? "document" : continuation ? "arrow" : "search";
  const toolData = <>
    <DataBlock label="调用参数" value={call.input} />
    {call.output !== undefined && <DataBlock label="工具返回" value={call.output} />}
    {call.output === undefined && !call.error && <p className="tool-result-note">
      {call.durationMs === undefined ? ended ? "调用已中断，未收到工具结果。" : "正在等待工具结果…" : "工具未返回内容。"}
    </p>}
  </>;
  return (
    <CallDisclosure ref={ref} title={toolLabel(call)} icon={icon} query={query} status={statusText(call, ended)}
      state={children ? "waiting" : callState(call, ended)} after={children}>
      {query && <p className="preview-query">{query}</p>}
      {call.error && <p className="call-error">{!canvasTool && <code>{call.error.code} </code>}{call.error.message}</p>}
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
      {canvasTool ? <ExperienceToolPreview call={call} ended={ended} />
        : continuation ? <p className="preview-query">{String(offer?.invitation ?? offer?.request ?? "")}</p>
        : search ? call.output === undefined && !call.error && <p className="tool-result-note">{call.durationMs === undefined && !ended ? "正在搜索…" : "未收到搜索结果。"}</p> : toolData}
    </CallDisclosure>
  );
}
