import "server-only";
import { canvasRootId, isCanvasBranch, type CanvasNode, type CanvasRelation } from "@/lib/research-document";
import { ApiError, asRecord, requiredText } from "../http";
import type { Conversation } from "./conversations";

export const stableIdParameter = { type: "string", description: "稳定 ID，仅使用英文字母、数字、下划线或连字符。" };
const perspectives = ["experience", "opinion", "research", "inference"] as const;
const relationKinds = ["inspires", "challenges", "validates"] as const;
const ids = { type: "array", items: stableIdParameter, maxItems: 24 };

export const editCanvasTool = {
  type: "function" as const,
  function: {
    name: "edit_canvas",
    description: "一次提交当前 Idea 导图的一组改动。复用 ID 改写节点，用 parentId 移动。主枝 ID 为 goal、precedents、directions、validation。移动后再处理删除，删除会移除尚在该节点下的子树和相关连线。",
    parameters: {
      type: "object",
      properties: {
        revision: { type: "integer", description: "读取到的当前画布版本。" },
        title: { type: "string", description: "可选。把原始输入提炼为简洁的点子名称，保留原意，无需写成研究问题。" },
        nodes: { type: "array", maxItems: 24, items: {
          type: "object", additionalProperties: false, required: ["id"],
          properties: {
            id: stableIdParameter, parentId: stableIdParameter,
            title: { type: "string", description: "简短的节点名，新节点必填，尽量 8–18 字。" },
            body: { type: "string", description: "右栏详情。先例写清谁做了什么、结果及局限；没有依据的细节留空。" },
            perspective: { type: "string", enum: perspectives, description: "材料是亲历、观点、研究，还是你的推断。" },
            sourceIds: { type: "array", items: { type: "string" }, maxItems: 4,
              description: "引用已检索的 ref，省略时保留原引用。" },
          },
        } },
        removeNodeIds: ids,
        relations: { type: "array", maxItems: 24, items: {
          type: "object", additionalProperties: false, required: ["id", "from", "to", "kind", "reason"],
          properties: {
            id: stableIdParameter, from: stableIdParameter, to: stableIdParameter,
            kind: { type: "string", enum: relationKinds },
            reason: { type: "string", description: "一句话说明来源节点怎样启发、挑战或验证目标节点。" },
          },
        } },
        removeRelationIds: ids,
      },
      required: ["revision"],
      additionalProperties: false,
    },
  },
};

export function stableId(value: unknown, label: string) {
  const id = requiredText(value, 80, label);
  if (!/^[a-z0-9_-]+$/i.test(id)) {
    throw new ApiError(400, "invalid_input", `${label}只能包含英文字母、数字、下划线和连字符。`);
  }
  return id;
}

export function hasCanvasNode(conversation: Conversation, id: string) {
  return id === canvasRootId || isCanvasBranch(id) || conversation.canvas.nodes.some((node) => node.id === id);
}

function entries(value: unknown, label: string): unknown[] {
  if (value === undefined) return [];
  if (Array.isArray(value) && value.length <= 24) return value;
  throw new ApiError(400, "invalid_canvas", `${label}应为数组，每次最多 24 项。`);
}

function optionalText(value: unknown, max: number) {
  if (typeof value === "string" && !value.trim()) return "";
  return requiredText(value, max, "节点详情");
}

export function editCanvas(conversation: Conversation, input: Record<string, unknown> | undefined) {
  const current = conversation.canvas;
  if (input?.revision !== current.revision) {
    throw new ApiError(409, "canvas_conflict", `画布版本已变更为 ${current.revision}，请按最新上下文重新编辑。`);
  }
  const idea = input.title === undefined ? current.idea : requiredText(input.title, 100, "点子名称");
  const nodes = new Map(current.nodes.map((node) => [node.id, node]));
  for (const value of entries(input.nodes, "节点")) {
    const entry = asRecord(value);
    const id = stableId(entry?.id, "节点 ID");
    if (isCanvasBranch(id) || id === canvasRootId) throw new ApiError(400, "invalid_canvas", "主枝和根节点 ID 由工作台维护。");
    const previous = nodes.get(id);
    const parentId = entry?.parentId === undefined && previous ? previous.parentId : stableId(entry?.parentId, "父节点");
    const title = entry?.title === undefined && previous ? previous.title : requiredText(entry?.title, 120, "节点名");
    const body = entry?.body === undefined ? previous?.body ?? "" : optionalText(entry.body, 1200);
    const perspective = (entry?.perspective ?? previous?.perspective) as CanvasNode["perspective"];
    if (perspective !== undefined && !perspectives.includes(perspective)) {
      throw new ApiError(400, "invalid_canvas", "无效的观点类型。");
    }
    let sources = previous?.sources ?? [];
    if (entry?.sourceIds !== undefined) {
      if (!Array.isArray(entry.sourceIds) || entry.sourceIds.length > 4) {
        throw new ApiError(400, "invalid_source", "每个节点最多引用四条检索来源。");
      }
      sources = [...new Set(entry.sourceIds)].map((ref) => {
        const source = typeof ref === "string" && conversation.sources.get(ref);
        if (!source) throw new ApiError(400, "invalid_source", "仅可引用已检索到的 ref。");
        return source;
      });
    }
    nodes.set(id, { id, parentId, title, body, sources, perspective });
  }

  const removed = new Set(entries(input.removeNodeIds, "删除节点").map((id) => stableId(id, "节点 ID")));
  for (const id of removed) {
    if (!nodes.has(id)) throw new ApiError(400, "invalid_canvas", "找不到要删除的节点。");
    for (const node of nodes.values()) if (node.parentId === id) removed.add(node.id);
  }
  for (const id of removed) nodes.delete(id);

  function branchOf(id: string) {
    const seen = new Set<string>();
    while (!isCanvasBranch(id)) {
      const node = nodes.get(id);
      if (!node || seen.has(id) || seen.size >= 5) {
        throw new ApiError(400, "invalid_canvas", "节点应在四条主枝之一，层级最多五层，不能循环或悬空。");
      }
      if (node.perspective === "experience" && !node.sources.some((source) => source.scope === "zhihu")) {
        throw new ApiError(400, "invalid_source", "标记为亲历的节点需要引用知乎来源。");
      }
      seen.add(id);
      id = node.parentId;
    }
    return id;
  }

  if (nodes.size > 64) throw new ApiError(400, "invalid_canvas", "导图最多 64 个研究节点，请合并已重复的内容。");
  const branches = new Map([...nodes.keys()].map((id) => [id, branchOf(id)]));
  const relations = new Map(current.relations.filter((link) => !removed.has(link.from) && !removed.has(link.to))
    .map((link) => [link.id, link]));
  for (const value of entries(input.relations, "关系")) {
    const entry = asRecord(value);
    const id = stableId(entry?.id, "关系 ID");
    const from = stableId(entry?.from, "起点");
    const to = stableId(entry?.to, "终点");
    const kind = entry?.kind as CanvasRelation["kind"];
    if (!relationKinds.includes(kind)) throw new ApiError(400, "invalid_canvas", "无效的关系类型。");
    relations.set(id, { id, from, to, kind, reason: requiredText(entry?.reason, 300, "关系理由") });
  }
  for (const id of entries(input.removeRelationIds, "删除关系")) relations.delete(stableId(id, "关系 ID"));
  if (relations.size > 64) throw new ApiError(400, "invalid_canvas", "导图最多 64 条跨枝关系。");

  const existingRelations = new Set<string>();
  for (const { from, to, kind } of relations.values()) {
    if (!branches.has(from) || !branches.has(to) || branches.get(from) === branches.get(to)) {
      throw new ApiError(400, "invalid_canvas", "跨枝关系的两端须是不同主枝下的研究节点。移动节点时也可一并移除旧关系。");
    }
    if (kind === "inspires" && branches.get(from) === "precedents" && !nodes.get(from)?.sources.length) {
      throw new ApiError(400, "invalid_source", "启发方向的先例须有可追溯的来源。");
    }
    const key = JSON.stringify([from, to, kind]);
    if (existingRelations.has(key)) throw new ApiError(400, "invalid_canvas", "已有相同的跨枝关系，请复用原 ID。");
    existingRelations.add(key);
  }

  conversation.canvas = { idea, revision: current.revision + 1, nodes: [...nodes.values()], relations: [...relations.values()] };
  return { revision: conversation.canvas.revision };
}
