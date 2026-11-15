import "server-only";
import { canvasRootId, type CanvasNode, type CanvasRelation, type ResearchCanvas } from "@/lib/research-document";
import { ApiError, asRecord, requiredText } from "../http";
import type { Conversation } from "./conversations";
import { sourceRef } from "./sources";

export const stableIdParameter = { type: "string", description: "稳定 ID，仅使用英文字母、数字、下划线或连字符。" };
const perspectives = ["experience", "opinion", "research", "inference"] as const;
const revision = { type: "integer", description: "当前画布版本，可从上下文或 read_canvas 获取。" };
const title = { type: "string", description: "简短、具体的标题。" };
const body = { type: "string", description: "节点正文，用换行分行。" };
const perspective = { type: "string", enum: perspectives };
const sourceIds = { type: "array", items: { type: "string" }, maxItems: 4, description: "引用已检索的 ref。" };
const relationFields = {
  from: stableIdParameter, to: stableIdParameter,
  kind: { type: "string", description: "简短的关系类型，例如支持、挑战、启发，可自定义。" },
  reason: { type: "string", description: "一句话说明起点与终点为什么相关。" },
};

const operationFields = {
  rename_canvas: ["title"],
  add_node: ["node_id", "parent_id", "title", "body", "perspective", "source_ids"],
  update_node: ["node_id", "title", "perspective", "source_ids"],
  move_node: ["node_id", "parent_id"],
  delete_node: ["node_id"],
  replace_lines: ["node_id", "start_line", "end_line", "text"],
  insert_lines: ["node_id", "after_line", "text"],
  delete_lines: ["node_id", "start_line", "end_line"],
  upsert_relation: ["relation_id", "from", "to", "kind", "reason"],
  delete_relation: ["relation_id"],
} as const;

export const readCanvasTool = {
  type: "function" as const,
  function: {
    name: "read_canvas",
    description: "读取当前画布。省略 node_id 或传 root，分页返回带节点 ID 的大纲。传研究节点 ID，返回标题、引用、连线和带行号的正文。",
    parameters: {
      type: "object",
      properties: {
        node_id: stableIdParameter,
        offset: { type: "integer", minimum: 1, description: "起始行，从 1 开始，默认 1。" },
        limit: { type: "integer", minimum: 1, maximum: 50, description: "最多返回多少行，默认 30。" },
      },
      additionalProperties: false,
    },
  },
};

export const editCanvasTool = {
  type: "function" as const,
  function: {
    name: "edit_canvas",
    description: [
      "建议先用 read_canvas 核对目标。在当前 revision 上批量编辑，全部有效才提交。",
      "add_node 提供 node_id、parent_id、title，可附 body、perspective、source_ids。顶层节点的 parent_id 是 root。",
      "update_node 用 node_id 更新 title、perspective 或 source_ids。rename_canvas 用 title 改根标题。",
      "move_node 用 node_id、parent_id 移动。delete_node 用 node_id 删除仍在其下的子树和关联连线，同批移动优先于删除。",
      "正文操作用 node_id。replace_lines 提供 start_line、end_line、text。delete_lines 只提供行范围。insert_lines 提供 after_line、text。",
      "所有行号基于编辑前的正文。起止行从 1 开始且都包含，after_line=0 表示在第一行前插入，也适用于空正文。不要重叠编辑。",
      "upsert_relation 提供 relation_id、from、to、kind、reason。同枝也可连线。delete_relation 提供 relation_id。",
    ].join(" "),
    parameters: {
      type: "object",
      properties: {
        revision,
        ops: {
          type: "array", minItems: 1, maxItems: 24,
          items: {
            type: "object", additionalProperties: false, required: ["op"],
            properties: {
              op: { type: "string", enum: Object.keys(operationFields) },
              node_id: stableIdParameter, parent_id: stableIdParameter,
              title, body, perspective, source_ids: sourceIds,
              start_line: { type: "integer", minimum: 1 }, end_line: { type: "integer", minimum: 1 },
              after_line: { type: "integer", minimum: 0 },
              text: { type: "string", description: "替换或插入的完整新行，用换行分隔。" },
              relation_id: stableIdParameter, ...relationFields,
            },
          },
        },
      },
      required: ["revision", "ops"],
      additionalProperties: false,
    },
  },
};

export const rewriteCanvasTool = {
  type: "function" as const,
  function: {
    name: "rewrite_canvas",
    description: "仅在用户要求整体推翻重做时使用。提交完整的新画布。根 ID 为 root，顶层节点挂在 root 下。需保留的节点、连线和引用须重新提交。",
    parameters: {
      type: "object",
      properties: {
        revision, title,
        nodes: { type: "array", maxItems: 64, items: {
          type: "object", additionalProperties: false, required: ["id", "parentId", "title"],
          properties: { id: stableIdParameter, parentId: stableIdParameter, title, body, perspective, sourceIds },
        } },
        relations: { type: "array", maxItems: 64, items: {
          type: "object", additionalProperties: false, required: ["id", "from", "to", "kind", "reason"],
          properties: { id: stableIdParameter, ...relationFields },
        } },
      },
      required: ["revision", "title", "nodes", "relations"],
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
  return id === canvasRootId || conversation.canvas.nodes.some((node) => node.id === id);
}

function integer(value: unknown, min: number, max: number, label: string) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max) return value;
  throw new ApiError(400, "invalid_canvas", `${label}须为 ${min}–${max} 的整数。`);
}

function canvasItems(value: unknown, max: number, label: string) {
  if (Array.isArray(value) && value.length <= max) {
    return value.map((item, index) => {
      const fields = asRecord(item);
      if (!fields) throw new ApiError(400, "invalid_canvas", `${label}第 ${index + 1} 项须为对象。`);
      return fields;
    });
  }
  throw new ApiError(400, "invalid_canvas", `${label}须为数组，每次最多 ${max} 项。`);
}

function outline(nodes: CanvasNode[]) {
  const children = new Map<string, CanvasNode[]>();
  for (const node of nodes) {
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }
  const lines: string[] = [];
  function visit(parent: string, indent: string) {
    const siblings = children.get(parent) ?? [];
    for (const [index, node] of siblings.entries()) {
      const last = index === siblings.length - 1;
      lines.push(`${indent}${last ? "└─" : "├─"} [${node.id}] ${node.title.replace(/\s+/g, " ")}`);
      visit(node.id, indent + (last ? "   " : "│  "));
    }
  }
  visit(canvasRootId, "");
  return lines;
}

function readPage(lines: string[], offset: number, limit: number) {
  const start = offset - 1;
  const page = lines.slice(start, start + limit);
  return { page, offset, total: lines.length, next_offset: start + page.length < lines.length ? offset + page.length : null };
}

function bodyLines(body: string) {
  return body === "" ? [] : body.split("\n");
}

export function readCanvas({ canvas }: Conversation, input: Record<string, unknown> | undefined) {
  if (!input) throw new ApiError(400, "invalid_canvas", "请提供读取参数，读取大纲可用空对象。");
  const offset = integer(input.offset === undefined ? 1 : input.offset, 1, Number.MAX_SAFE_INTEGER, "offset");
  const limit = integer(input.limit === undefined ? 30 : input.limit, 1, 50, "limit");
  const id = input.node_id === undefined ? canvasRootId : stableId(input.node_id, "节点 ID");
  const related = canvas.relations.filter(({ from, to }) => from === id || to === id);
  if (id === canvasRootId) {
    const { page, ...pagination } = readPage(outline(canvas.nodes), offset, limit);
    return { revision: canvas.revision, id, title: canvas.idea, outline: page.join("\n"), relations: related, ...pagination };
  }

  const node = canvas.nodes.find((entry) => entry.id === id);
  if (!node) throw new ApiError(400, "canvas_node_missing", `找不到节点 ${id}。请用 read_canvas() 查看大纲。`);
  const { page, ...pagination } = readPage(bodyLines(node.body), offset, limit);
  return {
    revision: canvas.revision, id, parent_id: node.parentId, title: node.title, perspective: node.perspective,
    sources: node.sources.map((source) => ({ ...source, ref: sourceRef(source) })),
    relations: related, body: page.map((text, index) => `${offset + index}  ${text}`).join("\n"), ...pagination,
  };
}

function lineText(value: unknown, label: string) {
  if (typeof value !== "string" || value.length > 1200) {
    throw new ApiError(400, "invalid_canvas", `${label}须为不超过 1200 字符的字符串。`);
  }
  return value.replace(/\r\n?/g, "\n");
}

function nodeMetadata(entry: Record<string, unknown>, sources: Conversation["sources"], previous?: CanvasNode) {
  const perspective = entry.perspective === undefined ? previous?.perspective : entry.perspective as CanvasNode["perspective"];
  if (perspective !== undefined && !perspectives.includes(perspective)) {
    throw new ApiError(400, "invalid_canvas", "无效的 perspective。");
  }
  const refs = entry.source_ids;
  if (refs === undefined) return { perspective, sources: previous?.sources ?? [] };
  if (!Array.isArray(refs) || refs.length > 4) {
    throw new ApiError(400, "invalid_source", "source_ids 须为数组，每个节点最多引用四条检索来源。");
  }
  return {
    perspective,
    sources: [...new Set(refs)].map((ref) => {
      const source = typeof ref === "string" && sources.get(ref);
      if (!source) throw new ApiError(400, "invalid_source", "source_ids 只能使用检索结果返回的 ref。");
      return source;
    }),
  };
}

function createNode(id: string, entry: Record<string, unknown>, sources: Conversation["sources"]): CanvasNode {
  return {
    id, parentId: stableId(entry.parent_id, "父节点 ID"), title: requiredText(entry.title, 120, "节点名"),
    body: entry.body === undefined ? "" : lineText(entry.body, `节点 ${id} 正文`), ...nodeMetadata(entry, sources),
  };
}

function createRelation(id: string, entry: Record<string, unknown>): CanvasRelation {
  return {
    id, from: stableId(entry.from, "起点 ID"), to: stableId(entry.to, "终点 ID"),
    kind: requiredText(entry.kind, 40, "关系类型"), reason: requiredText(entry.reason, 300, "关系理由"),
  };
}

type Graph = { idea: string; nodes: Map<string, CanvasNode>; relations: Map<string, CanvasRelation> };

function existingNode(nodes: Graph["nodes"], id: string): CanvasNode {
  const node = nodes.get(id);
  if (!node) throw new ApiError(400, "canvas_node_missing", `找不到研究节点 ${id}。请用 read_canvas() 核对节点 ID。`);
  return node;
}

function availableId<T>(items: Map<string, T>, value: unknown, label: string) {
  const id = stableId(value, label);
  if (items.has(id)) throw new ApiError(400, "invalid_canvas", `${label} ${id} 已存在。`);
  return id;
}

function addNode(graph: Graph, value: unknown, entry: Record<string, unknown>, sources: Conversation["sources"]) {
  const id = availableId(graph.nodes, value, "节点 ID");
  if (id === canvasRootId) throw new ApiError(400, "invalid_canvas", "root 已是画布根节点，请用它作为顶层节点的 parent_id。");
  graph.nodes.set(id, createNode(id, entry, sources));
}

function validateGraph(graph: Graph) {
  const { nodes, relations } = graph;
  if (nodes.size > 64 || relations.size > 64) {
    throw new ApiError(400, "invalid_canvas", "画布最多 64 个研究节点和 64 条连线。");
  }
  const checked = new Set([canvasRootId]);
  for (const node of nodes.values()) {
    let id = node.id;
    const trail = new Set<string>();
    while (!checked.has(id)) {
      if (trail.has(id)) throw new ApiError(400, "invalid_canvas", `节点 ${node.id} 的父链在 ${id} 处形成循环。`);
      const parent = nodes.get(id)?.parentId;
      if (!parent) throw new ApiError(400, "invalid_canvas", `节点 ${node.id} 的父链引用了不存在的节点 ${id}。请挂到 root 或已有节点。`);
      trail.add(id);
      id = parent;
    }
    for (const visited of trail) checked.add(visited);
  }
  const links = new Map<string, string>();
  for (const { id, from, to, kind } of relations.values()) {
    if (from === to || !checked.has(from) || !checked.has(to)) {
      throw new ApiError(400, "invalid_canvas", `连线 ${id}（${from} → ${to}）须连接两个不同的现有节点。`);
    }
    const key = JSON.stringify([from, to, kind]);
    const match = links.get(key);
    if (match) throw new ApiError(400, "invalid_canvas", `连线 ${id} 和 ${match} 重复，请复用同一个 relation_id。`);
    links.set(key, id);
  }
}

type LineEdit = { start: number; end: number; lines: string[]; index: number };
type LineBatch = { original: string[]; edits: LineEdit[] };
type Operation = keyof typeof operationFields;
type LineOperation = "insert_lines" | "replace_lines" | "delete_lines";

function stageLines(groups: Map<string, LineBatch>, original: Graph["nodes"], id: string,
  op: LineOperation, entry: Record<string, unknown>, index: number) {
  const group = groups.get(id) ?? { original: bodyLines(existingNode(original, id).body), edits: [] };
  const length = group.original.length;
  if (op !== "insert_lines" && length === 0) {
    throw new ApiError(400, "invalid_canvas", `节点 ${id} 正文为空。请用 insert_lines，after_line 设为 0。`);
  }
  const start = op === "insert_lines" ? integer(entry.after_line, 0, length, "after_line")
    : integer(entry.start_line, 1, length, "start_line") - 1;
  const end = op === "insert_lines" ? start : integer(entry.end_line, start + 1, length, "end_line");
  const conflict = group.edits.find((edit) => (edit.start < end && start < edit.end) ||
    (start === end && edit.start === edit.end && edit.start === start));
  if (conflict) {
    throw new ApiError(400, "canvas_line_overlap", `节点 ${id} 的行范围与第 ${conflict.index} 项重叠，请合并这两项。`);
  }
  const lines = op === "delete_lines" ? [] : lineText(entry.text, "text").split("\n");
  group.edits.push({ start, end, lines, index });
  groups.set(id, group);
}

function editGraph(current: ResearchCanvas, input: Record<string, unknown>, sources: Conversation["sources"]): Graph {
  const ops = canvasItems(input.ops, 24, "ops");
  if (!ops.length) throw new ApiError(400, "invalid_canvas", "ops 至少需要一项改动。");

  const original = new Map(current.nodes.map((node) => [node.id, node]));
  const graph = { idea: current.idea, nodes: new Map(original), relations: new Map(current.relations.map((link) => [link.id, link])) };
  const deleted = new Set<string>();
  const changedLinks = new Set<string>();
  const lineEdits = new Map<string, LineBatch>();
  for (const [position, entry] of ops.entries()) {
    const index = position + 1;
    try {
      const op = entry.op as Operation;
      if (typeof op !== "string" || !Object.hasOwn(operationFields, op)) {
        throw new ApiError(400, "invalid_canvas", "请提供工具支持的 op。");
      }
      const allowed: readonly string[] = operationFields[op];
      const extra = Object.keys(entry).find((key) => key !== "op" && !allowed.includes(key));
      if (extra) throw new ApiError(400, "invalid_canvas", `${op} 不接受 ${extra} 字段。`);
      if (op === "rename_canvas") {
        graph.idea = requiredText(entry.title, 100, "点子名称");
      } else if (op === "add_node") {
        addNode(graph, entry.node_id, entry, sources);
      } else if (op === "upsert_relation" || op === "delete_relation") {
        const id = stableId(entry.relation_id, "关系 ID");
        if (op === "upsert_relation") {
          graph.relations.set(id, createRelation(id, entry));
          changedLinks.add(id);
        } else if (!graph.relations.delete(id)) {
          throw new ApiError(400, "invalid_canvas", `找不到连线 ${id}。`);
        }
      } else {
        const id = stableId(entry.node_id, "节点 ID");
        const node = existingNode(graph.nodes, id);
        switch (op) {
          case "update_node":
            graph.nodes.set(id, { ...node, ...nodeMetadata(entry, sources, node),
              title: entry.title === undefined ? node.title : requiredText(entry.title, 120, "节点名") });
            break;
          case "move_node":
            graph.nodes.set(id, { ...node, parentId: stableId(entry.parent_id, "父节点 ID") });
            break;
          case "delete_node":
            deleted.add(id);
            break;
          default:
            stageLines(lineEdits, original, id, op, entry, index);
        }
      }
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      throw new ApiError(error.status, error.code, `第 ${index} 项改动：${error.message}`);
    }
  }

  for (const id of deleted) {
    for (const node of graph.nodes.values()) if (node.parentId === id) deleted.add(node.id);
    graph.nodes.delete(id);
  }
  for (const { id, from, to } of graph.relations.values()) {
    if (!changedLinks.has(id) && (deleted.has(from) || deleted.has(to))) graph.relations.delete(id);
  }
  for (const [id, { original: lines, edits }] of lineEdits) {
    const node = existingNode(graph.nodes, id);
    for (const edit of edits.sort((a, b) => b.start - a.start || b.end - a.end)) {
      lines.splice(edit.start, edit.end - edit.start, ...edit.lines);
    }
    graph.nodes.set(id, { ...node, body: lineText(lines.join("\n"), `节点 ${id} 编辑后的正文`) });
  }
  return graph;
}

function rewriteGraph(input: Record<string, unknown>, sources: Conversation["sources"]): Graph {
  const graph: Graph = { idea: requiredText(input.title, 100, "点子名称"), nodes: new Map(), relations: new Map() };
  for (const entry of canvasItems(input.nodes, 64, "nodes")) {
    addNode(graph, entry.id, { ...entry, parent_id: entry.parentId, source_ids: entry.sourceIds }, sources);
  }
  for (const entry of canvasItems(input.relations, 64, "relations")) {
    const id = availableId(graph.relations, entry.id, "关系 ID");
    graph.relations.set(id, createRelation(id, entry));
  }
  return graph;
}

export function updateCanvas(conversation: Conversation, input: Record<string, unknown> | undefined, rewrite = false) {
  const current = conversation.canvas;
  if (!input) throw new ApiError(400, "invalid_canvas", "请提供画布操作参数。");
  if (input.revision !== current.revision) {
    throw new ApiError(409, "canvas_conflict", `当前画布版本为 ${current.revision}。请用 read_canvas 核对节点及行号后重试。`);
  }
  const graph = rewrite ? rewriteGraph(input, conversation.sources) : editGraph(current, input, conversation.sources);
  validateGraph(graph);
  conversation.canvas = {
    idea: graph.idea, revision: current.revision + 1, nodes: [...graph.nodes.values()], relations: [...graph.relations.values()],
  };
  return { revision: conversation.canvas.revision };
}
