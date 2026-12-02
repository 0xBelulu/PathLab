import { agentContextSegments, buildAgentSnapshot, type ContextPresentation, type ContextSnapshot } from "@/lib/client/agent-context";
import { record, type ModelCall } from "@/lib/client/call-utils";
import { archivedContinuationTool, recordedToolName, toolNames } from "@/lib/tool-names";

export {
  diffSegments, formatContextBytes, initialSnapshot, snapshotMessages, turnSnapshot,
  type ContextSegment, type ContextSnapshot, type SegmentDiff, type SegmentKind,
} from "@/lib/client/agent-context";

const checkpointMark = "【画布状态】";

function checkpointRevision(content: unknown) {
  if (typeof content !== "string" || !content.startsWith(checkpointMark)) return;
  try {
    const revision = record(JSON.parse(content.slice(checkpointMark.length).trim()))?.revision;
    return typeof revision === "number" ? revision : undefined;
  } catch {
    return;
  }
}

const canvasPresentation: ContextPresentation = {
  toolName(rawName) {
    const name = recordedToolName(rawName);
    if (name === toolNames.searchZhihu) return "知乎搜索";
    if (name === toolNames.searchWeb) return "全网搜索";
    if (name === toolNames.readCanvas) return "读取画布";
    if (name === toolNames.editCanvas) return "整理画布";
    if (name === archivedContinuationTool) return "继续邀请";
    return name;
  },
  toolResultDetail(body) {
    if (Array.isArray(body.notes) && body.notes.length) {
      const people = Array.isArray(body.items) && body.items.length;
      return `${people ? `${people} 张人物卡片 · ` : ""}${body.notes.length} 份参考文档`;
    }
    if (Array.isArray(body.items)) return `${body.items.length} 条结果`;
    if (body.outcome === "rejected") return "整批未写入";
    if (body.outcome === "preview") return body.valid ? "校验通过" : "校验有提示";
    if (Array.isArray(body.changes)) return `写入 ${body.changes.length} 项`;
  },
  checkpoint(content) {
    const revision = checkpointRevision(content);
    if (revision !== undefined) return { label: "画布索引", detail: `v${revision}` };
  },
  isRuntimeNote: (content) => typeof content === "string" && content.startsWith("【"),
  splitUserSuffix(suffix) {
    const mark = suffix.indexOf(checkpointMark);
    const origin = (mark >= 0 ? suffix.slice(0, mark) : suffix).trim();
    const checkpoint = mark >= 0 ? suffix.slice(mark) : "";
    return [
      ...(origin ? [{ key: "origin", label: "继续邀请", content: origin, detail: "系统补入" }] : []),
      ...(checkpoint ? [{ key: "checkpoint:0", label: "画布索引", content: checkpoint,
        detail: `v${checkpointRevision(checkpoint) ?? "?"}` }] : []),
    ];
  },
};

export function contextSegments(call: ModelCall, turn?: Parameters<typeof agentContextSegments>[1]) {
  return agentContextSegments(call, turn, canvasPresentation);
}

export function buildSnapshot(call: ModelCall, turn: Parameters<typeof buildAgentSnapshot>[1], previous?: ContextSnapshot) {
  return buildAgentSnapshot(call, turn, previous, canvasPresentation);
}
