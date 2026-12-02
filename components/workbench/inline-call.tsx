"use client";

import type { ReactNode, Ref } from "react";
import { archivedContinuationTool, toolNames } from "@/lib/tool-names";
import { record, toolLabel, toolQuery, type ModelCall, type ToolCallView } from "@/lib/client/call-utils";
import { ExperienceToolPreview } from "@/components/experiences/experience-call";
import { ModelInlineCall } from "@/components/agent/model-call";
import { SearchToolCall } from "@/components/agent/search-tool-call";
import { AgentToolCall } from "@/components/agent/tool-call";

export function InlineCall({ call, ended, live = false, children, ref }: {
  call: ModelCall | ToolCallView; ended: boolean; live?: boolean; children?: ReactNode; ref?: Ref<HTMLDivElement>;
}) {
  if (call.kind === "model") return <ModelInlineCall call={call} ended={ended} live={live} />;
  const { name } = call;
  if (name.startsWith("search_")) return <SearchToolCall ref={ref} call={call} ended={ended} after={children} />;
  const canvasTool = name === toolNames.readCanvas || name === toolNames.editCanvas;
  const continuation = name === archivedContinuationTool;
  const offer = continuation ? record(call.output ?? call.input) : undefined;
  const query = toolQuery(call);
  const icon = canvasTool ? "document" : continuation ? "arrow" : "search";
  const result = canvasTool ? <ExperienceToolPreview call={call} ended={ended} />
    : continuation ? <p className="preview-query">{String(offer?.invitation ?? offer?.request ?? "")}</p>
      : undefined;
  return <AgentToolCall ref={ref} call={call} ended={ended} title={toolLabel(call)} icon={icon} query={query}
    after={children} hideErrorCode={canvasTool} result={result} />;
}
