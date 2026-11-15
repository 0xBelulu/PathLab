import "server-only";
import { canvasRootId, type CanvasNode, type CanvasRelation, type ResearchCanvas } from "@/lib/research-document";
import { ApiError, asRecord, requiredText } from "../http";
import type { Conversation } from "./conversations";
import { sourceRef } from "./sources";

export const stableIdParameter = { type: "string", description: "稳定 ID，仅使用英文字母、数字、下划线或连字符。" };
const perspectives = ["experience", "opinion", "research", "inference"] as const;
const revision = { type: "integer", description: "当前画布版本，可从上下文或 read_canvas 获取。按行修改时必填。" };
const title = { type: "string", description: "简短、具体的标题。" };
const body = { type: "string", description: "节点正文，用换行分行。" };
const perspective = { type: "string", enum: perspectives };
const sourceIds = { type: "array", items: { type: "string" }, maxItems: 4, description: "引用已检索的 ref。" };
const relationFields = {
  from: stableIdParameter, to: stableIdParameter,
  kind: { type: "string", description: "简短的关系类型，例如支持、挑战、启发，可自定义。" },
  reason: { type: "string", description: "一句话说明起点与终点为什么相关。" },
};

const operations = [
  "rename_canvas", "add_node", "update_node", "move_node", "delete_node",
  "replace_lines", "insert_lines", "delete_lines", "upsert_relation", "delete_relation",
] as const;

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
      "批量提交改动。可用的改动会先写入，跳过的内容会在 warnings 中返回。只需重试缺失的改动。",
      "add_node 提供 node_id、title，可附 parent_id、body、perspective、source_ids。parent_id 默认是 root。",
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
          type: "array", minItems: 1,
          items: {
            type: "object", additionalProperties: false, required: ["op"],
            properties: {
              op: { type: "string", enum: operations },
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
      required: ["ops"],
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
  if (typeof value !== "string") throw new ApiError(400, "invalid_canvas", `${label}须为字符串。`);
  return value.replace(/\r\n?/g, "\n");
}

type Warn = (code: string, message: string) => void;
type CanvasWarning = { index: number; code: string; message: string };

function nodeMetadata(entry: Record<string, unknown>, sources: Conversation["sources"], warn: Warn, previous?: CanvasNode) {
  const perspective = perspectives.find((value) => value === entry.perspective);
  if (entry.perspective != null && !perspective) warn("invalid_canvas", "已忽略不识别的 perspective。");
  const metadata = { perspective: perspective ?? previous?.perspective, sources: previous?.sources ?? [] };
  if (entry.source_ids == null) return metadata;
  const refs = Array.isArray(entry.source_ids) ? entry.source_ids : [entry.source_ids];
  const uniqueRefs = new Set(refs.map((ref: unknown) => typeof ref === "string" ? ref.trim() : ref));
  const matched = [...uniqueRefs].flatMap((ref) => {
    const source = typeof ref === "string" ? sources.get(ref) : undefined;
    return source ? [source] : [];
  });
  if (matched.length < uniqueRefs.size) warn("invalid_source", "已略过找不到的引用，请使用检索结果返回的 ref。");
  if (matched.length > 4) warn("source_limit", "已保留前四条有效引用。");
  if (matched.length || !refs.length) metadata.sources = matched.slice(0, 4);
  return metadata;
}

function createNode(id: string, entry: Record<string, unknown>, sources: Conversation["sources"], warn: Warn): CanvasNode {
  if (entry.body != null && typeof entry.body !== "string") warn("invalid_canvas", "已略过格式不正确的正文。");
  return {
    id, parentId: stableId(entry.parent_id ?? canvasRootId, "父节点 ID"), title: requiredText(entry.title, 120, "节点名"),
    body: typeof entry.body === "string" ? entry.body.replace(/\r\n?/g, "\n") : "", ...nodeMetadata(entry, sources, warn),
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

function addNode(graph: Graph, value: unknown, entry: Record<string, unknown>, sources: Conversation["sources"], warn: Warn) {
  const id = availableId(graph.nodes, value, "节点 ID");
  if (id === canvasRootId) throw new ApiError(400, "invalid_canvas", "root 已是画布根节点，请用它作为顶层节点的 parent_id。");
  graph.nodes.set(id, createNode(id, entry, sources, warn));
  return id;
}

class GraphError extends ApiError {
  constructor(message: string, readonly target: "node" | "parent" | "relation", readonly ids: string[]) {
    super(400, "invalid_canvas", message);
  }
}

function validateGraph(graph: Graph) {
  const { nodes, relations } = graph;
  if (nodes.size > 64) {
    throw new GraphError("画布最多保留 64 个研究节点。", "node", [...nodes.keys()].slice(64));
  }
  if (relations.size > 64) {
    throw new GraphError("画布最多保留 64 条连线。", "relation", [...relations.keys()].slice(64));
  }
  const checked = new Set([canvasRootId]);
  for (const node of nodes.values()) {
    let id = node.id;
    const trail = new Set<string>();
    while (!checked.has(id)) {
      if (trail.has(id)) {
        const path = [...trail];
        throw new GraphError(`节点 ${node.id} 的父链在 ${id} 处形成循环。`, "parent", path.slice(path.indexOf(id)));
      }
      const parent = nodes.get(id)?.parentId;
      if (!parent) {
        throw new GraphError(`节点 ${node.id} 的父链引用了不存在的节点 ${id}。`, "parent", [...trail].slice(-1));
      }
      trail.add(id);
      id = parent;
    }
    for (const visited of trail) checked.add(visited);
  }
  const links = new Map<string, string>();
  for (const { id, from, to, kind } of relations.values()) {
    if (from === to || !checked.has(from) || !checked.has(to)) {
      throw new GraphError(`连线 ${id}（${from} → ${to}）须连接两个不同的现有节点。`, "relation", [id]);
    }
    const key = JSON.stringify([from, to, kind]);
    const match = links.get(key);
    if (match) throw new GraphError(`连线 ${id} 和 ${match} 重复。`, "relation", [match, id]);
    links.set(key, id);
  }
}

type LineEdit = { start: number; end: number; lines: string[]; index: number };
type LineBatch = { original: string[]; edits: LineEdit[] };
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

function stageGraph(current: ResearchCanvas, ops: unknown[], revision: unknown, sources: Conversation["sources"],
  skipped: Set<number>, attachToRoot: Set<number>) {
  const original = new Map(current.nodes.map((node) => [node.id, node]));
  const graph = { idea: current.idea, nodes: new Map(original), relations: new Map(current.relations.map((link) => [link.id, link])) };
  const deleted = new Set<string>();
  const addedNodes = new Map<string, number>();
  const changedParents = new Map<string, number>();
  const changedLinks = new Map<string, number>();
  const lineEdits = new Map<string, LineBatch>();
  const warnings: CanvasWarning[] = [];
  for (const [position, item] of ops.entries()) {
    const index = position + 1;
    if (skipped.has(index)) continue;
    const warn: Warn = (code, message) => warnings.push({ index, code, message });
    try {
      const entry = asRecord(item);
      if (!entry) throw new ApiError(400, "invalid_canvas", "改动须为对象。");
      const name = typeof entry.op === "string" ? entry.op.trim() : "";
      const op = operations.find((operation) => operation === name);
      if (!op) {
        throw new ApiError(400, "invalid_canvas", "请提供工具支持的 op。");
      }
      if (op === "rename_canvas") {
        graph.idea = requiredText(entry.title, 100, "点子名称");
      } else if (op === "add_node") {
        const fields = attachToRoot.has(index) ? { ...entry, parent_id: canvasRootId } : entry;
        const id = addNode(graph, fields.node_id, fields, sources, warn);
        addedNodes.set(id, index);
        changedParents.set(id, index);
      } else if (op === "upsert_relation" || op === "delete_relation") {
        const id = stableId(entry.relation_id, "关系 ID");
        if (op === "upsert_relation") {
          graph.relations.set(id, createRelation(id, entry));
          changedLinks.set(id, index);
        } else if (!graph.relations.delete(id)) {
          throw new ApiError(400, "invalid_canvas", `找不到连线 ${id}。`);
        } else {
          changedLinks.delete(id);
        }
      } else {
        const id = stableId(entry.node_id, "节点 ID");
        const node = existingNode(graph.nodes, id);
        switch (op) {
          case "update_node":
            graph.nodes.set(id, { ...node, ...nodeMetadata(entry, sources, warn, node),
              title: entry.title == null ? node.title : requiredText(entry.title, 120, "节点名") });
            break;
          case "move_node":
            graph.nodes.set(id, { ...node, parentId: stableId(entry.parent_id, "父节点 ID") });
            changedParents.set(id, index);
            break;
          case "delete_node":
            deleted.add(id);
            break;
          default:
            if (revision !== current.revision) {
              throw new ApiError(409, "canvas_conflict", `当前画布版本为 ${current.revision}。请用 read_canvas 核对行号后重试这一项。`);
            }
            stageLines(lineEdits, original, id, op, entry, index);
        }
      }
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      warn(error.code, error.message);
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
    const node = graph.nodes.get(id);
    if (!node) continue;
    for (const edit of edits.sort((a, b) => b.start - a.start || b.end - a.end)) {
      lines.splice(edit.start, edit.end - edit.start, ...edit.lines);
    }
    graph.nodes.set(id, { ...node, body: lines.join("\n") });
  }
  return { graph, addedNodes, changedParents, changedLinks, warnings };
}

function editGraph(current: ResearchCanvas, input: Record<string, unknown>, sources: Conversation["sources"]) {
  const ops: unknown[] = Array.isArray(input.ops) ? input.ops : asRecord(input.ops) ? [input.ops] : [];
  if (!ops.length) throw new ApiError(400, "invalid_canvas", "ops 至少需要一项改动。");
  const skipped = new Set<number>();
  const attachToRoot = new Set<number>();
  const graphWarnings: CanvasWarning[] = [];
  // Rebuild after dropping an invalid graph edit so forward references and same-version line edits still work.
  for (;;) {
    const { graph, addedNodes, changedParents, changedLinks, warnings } =
      stageGraph(current, ops, input.revision, sources, skipped, attachToRoot);
    try {
      validateGraph(graph);
      return { graph, warnings: [...graphWarnings, ...warnings].sort((a, b) => a.index - b.index) };
    } catch (error) {
      if (!(error instanceof GraphError)) throw error;
      const changes = error.target === "parent" ? changedParents : error.target === "node" ? addedNodes : changedLinks;
      const index = Math.max(0, ...error.ids.map((id) => changes.get(id) ?? 0));
      if (!index) throw error;
      const op = asRecord(ops[index - 1])?.op;
      const useRoot = error.target === "parent" && typeof op === "string" && op.trim() === "add_node";
      if (useRoot) attachToRoot.add(index);
      else skipped.add(index);
      graphWarnings.push({ index, code: error.code, message: `${error.message}${useRoot ? "节点已挂到根下。" : "已跳过这一项。"}` });
    }
  }
}

function rewriteGraph(input: Record<string, unknown>, sources: Conversation["sources"]) {
  const graph: Graph = { idea: requiredText(input.title, 100, "点子名称"), nodes: new Map(), relations: new Map() };
  const warnings: CanvasWarning[] = [];
  for (const [position, entry] of canvasItems(input.nodes, 64, "nodes").entries()) {
    addNode(graph, entry.id, { ...entry, parent_id: entry.parentId, source_ids: entry.sourceIds }, sources,
      (code, message) => warnings.push({ index: position + 1, code, message }));
  }
  for (const entry of canvasItems(input.relations, 64, "relations")) {
    const id = availableId(graph.relations, entry.id, "关系 ID");
    graph.relations.set(id, createRelation(id, entry));
  }
  validateGraph(graph);
  return { graph, warnings };
}

export function updateCanvas(conversation: Conversation, input: Record<string, unknown> | undefined, rewrite = false) {
  const current = conversation.canvas;
  if (!input) throw new ApiError(400, "invalid_canvas", "请提供画布操作参数。");
  if (rewrite && input.revision !== current.revision) {
    throw new ApiError(409, "canvas_conflict", `当前画布版本为 ${current.revision}。请用 read_canvas 核对节点及行号后重试。`);
  }
  const { graph, warnings } = rewrite ? rewriteGraph(input, conversation.sources) : editGraph(current, input, conversation.sources);
  const nodes = [...graph.nodes.values()];
  const relations = [...graph.relations.values()];
  if (current.idea !== graph.idea || JSON.stringify(nodes) !== JSON.stringify(current.nodes) ||
    JSON.stringify(relations) !== JSON.stringify(current.relations)) {
    conversation.canvas = { idea: graph.idea, revision: current.revision + 1, nodes, relations };
  } else if (warnings.length) {
    const { index, code, message } = warnings[0];
    throw new ApiError(code === "canvas_conflict" ? 409 : 400, code, `第 ${index} 项改动：${message}`);
  }
  return { revision: conversation.canvas.revision, ...(warnings.length && { warnings }) };
}
