"use client";

import { useLayoutEffect, useMemo, useState } from "react";
import { maxCanvasScale, minCanvasScale, type CanvasPoint } from "@/lib/canvas-viewport";
import { canvasBranches, canvasRootId, type CanvasNode, type ResearchCanvas } from "@/lib/research-document";
import { safeLink } from "./research-workspace";
import { useCanvasViewport } from "./use-canvas-viewport";

const labels = new Map<string, string>(canvasBranches.map(({ id, label }) => [id, label]));
const relationLabels = { inspires: "启发", challenges: "挑战", validates: "验证" };
const perspectiveLabels = { experience: "亲历", opinion: "观点", research: "研究", inference: "推断" };
const leftBranches = ["goal", "validation"];
const rightBranches = ["precedents", "directions"];
const nodeHeight = 36;
const rowHeight = 50;
const layoutWidth = 1000;
const layoutHeight = 740;

export function canvasNodeTitle(canvas: ResearchCanvas, id: string) {
  return id === canvasRootId ? canvas.idea : labels.get(id) ?? canvas.nodes.find((node) => node.id === id)?.title;
}

type Position = {
  id: string; title: string; x: number; y: number; w: number;
  node?: CanvasNode; parent?: string; expanded?: boolean; left?: boolean; root?: boolean; placeholder?: boolean;
};

function positionBounds(point: Position, origin: CanvasPoint) {
  return {
    left: point.x - origin.x,
    right: point.x + point.w + (point.expanded === undefined ? 0 : 21) - origin.x,
    top: point.y - nodeHeight / 2 - origin.y,
    bottom: point.y + nodeHeight / 2 - origin.y,
  };
}

function nodeWidth(title: string, extra = 0) {
  const length = Array.from(title).reduce((score, char) => score + (/^[\x00-\x7f]$/.test(char) ? 8 : 15), 0);
  return Math.min(247, Math.max(73, length + 26 + extra));
}

function getLayout(canvas: ResearchCanvas, width: number, height: number, collapsed: Set<string>, focused: Set<string>) {
  const list = new Map<string, CanvasNode[]>();
  const nodes = new Map(canvas.nodes.map((node) => [node.id, node]));
  const reveal = new Set<string>();
  for (const focus of focused) {
    for (let id = focus; nodes.has(id);) {
      id = nodes.get(id)!.parentId;
      reveal.add(id);
    }
  }
  for (const node of canvas.nodes) {
    const group = list.get(node.parentId) ?? [];
    group.push(node);
    list.set(node.parentId, group);
  }
  const visible = (id: string) => !collapsed.has(id) || reveal.has(id);
  const count = (id: string): number => 1 + (visible(id) ? (list.get(id) ?? []).reduce((total, node) => total + count(node.id), 0) : 0);
  const groups = [...leftBranches, ...rightBranches].map((id) => count(id) + Number(id === "goal" && !list.has(id) && visible(id)));
  const innerHeight = Math.max(height, 330, Math.max(groups[0] + groups[1], groups[2] + groups[3]) * rowHeight + 135);
  const center = width * .437;
  const middle = innerHeight * .5;
  const rootWidth = Math.min(width * .27, Math.max(188, nodeWidth(canvas.idea) + 38));
  const positions: Position[] = [{ id: canvasRootId, title: canvas.idea, x: center - rootWidth / 2, y: middle, w: rootWidth, root: true }];

  function placeSide(ids: string[], left: boolean, counts: number[]) {
    const span = Math.min(140, innerHeight * .18);
    const bottom = middle + span;
    const top = Math.min(middle - span, bottom - counts[0] * rowHeight - 44);
    const firstX = left ? Math.max(27, width * .078) : width * .588;
    let y = top;
    function add(id: string, depth: number, node?: CanvasNode, placeholder = false) {
      const title = node?.title ?? labels.get(id) ?? "待明确";
      const x = firstX + (left ? 13 : 18) * depth;
      const hasChildren = Boolean(list.get(id)?.length) || (id === "goal" && !list.has(id));
      const source = node?.sources.some(({ scope }) => scope === "zhihu");
      const w = Math.min(nodeWidth(title, source ? 43 : 0), (left ? center - rootWidth / 2 - 17 : width - 24) - x);
      positions.push({
        id, title, x, y, w, node, left, placeholder,
        parent: node?.parentId ?? (placeholder ? "goal" : canvasRootId),
        expanded: hasChildren ? visible(id) : undefined,
      });
      y += rowHeight;
      if (visible(id)) {
        for (const child of list.get(id) ?? []) add(child.id, depth + 1, child);
        if (id === "goal" && !list.has(id)) add("goal-placeholder", depth + 1, undefined, true);
      }
    }
    add(ids[0], 0);
    y = Math.max(bottom, y + 33);
    add(ids[1], 0);
  }

  placeSide(leftBranches, true, groups.slice(0, 2));
  placeSide(rightBranches, false, groups.slice(2));
  const origin = { x: center, y: middle };
  const boxes = positions.map((position) => positionBounds(position, origin));
  return {
    positions, origin,
    height: Math.max(innerHeight, ...positions.map(({ y }) => y + 52)),
    bounds: {
      left: Math.min(...boxes.map(({ left }) => left)), right: Math.max(...boxes.map(({ right }) => right)),
      top: Math.min(...boxes.map(({ top }) => top)), bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
    },
  };
}

export function IdeaCanvas({ canvas, selected, questionNode, running, onSelect }: {
  canvas: ResearchCanvas; selected?: string; questionNode?: string; running: boolean;
  onSelect: (id: string) => void;
}) {
  const [collapsed, setCollapsed] = useState(() => new Set<string>());
  const graph = useMemo(() => {
    const activeRelations = canvas.relations.filter(({ from, to }) => from === selected || to === selected);
    const related = new Set(activeRelations.flatMap(({ from, to }) => [from, to]));
    const focused = new Set([...related, ...(selected ? [selected] : [])]);
    const layout = getLayout(canvas, layoutWidth, layoutHeight, collapsed, focused);
    return { ...layout, activeRelations, related, byId: new Map(layout.positions.map((node) => [node.id, node])) };
  }, [canvas, collapsed, selected]);
  const { positions, height, origin, bounds, activeRelations, related, byId } = graph;
  const viewport = useCanvasViewport(bounds);
  const { reveal } = viewport;

  useLayoutEffect(() => {
    const node = questionNode && selected === questionNode ? byId.get(questionNode) : undefined;
    if (node) reveal(positionBounds(node, origin));
  }, [questionNode, selected, byId, origin, reveal]);

  function toggle(id: string) {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <section className="idea-stage" ref={viewport.stage} aria-label="点子导图" tabIndex={0}
      data-dragging={viewport.dragging || undefined} {...viewport.events}>
      <div className="idea-world" ref={viewport.world}
        onFocus={(event) => {
          if (!(event.target instanceof Element) || !event.target.matches(":focus-visible")) return;
          const id = event.target.closest<HTMLElement>("[data-canvas-position]")?.dataset.canvasPosition;
          const node = id ? byId.get(id) : undefined;
          if (node) reveal(positionBounds(node, origin));
        }}>
        <div className="idea-map" style={{ width: layoutWidth, height, left: -origin.x, top: -origin.y }}>
          <svg className="idea-map-lines" width={layoutWidth} height={height} aria-hidden="true">
            <defs><marker id="idea-relation-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
              <path d="M0 0 6 3 0 6Z" fill="currentColor" />
            </marker></defs>
            {positions.map((node) => {
              const parent = node.parent ? byId.get(node.parent) : undefined;
              if (!parent) return null;
              if (parent.root) {
                const from = node.left ? parent.x : parent.x + parent.w;
                const to = node.left ? node.x + node.w : node.x;
                const bend = (from + to) / 2;
                return <path key={node.id} d={`M ${from} ${parent.y} C ${bend} ${parent.y}, ${bend} ${node.y}, ${to} ${node.y}`} />;
              }
              const x = parent.x + 10;
              return <path key={node.id} className={node.id === selected ? "is-active" : ""}
                d={`M ${x} ${parent.y + nodeHeight / 2} V ${node.y - 7} Q ${x} ${node.y} ${node.x} ${node.y}`} />;
            })}
            {activeRelations.map(({ id, from, to }) => {
              const a = byId.get(from), b = byId.get(to);
              if (!a || !b) return null;
              const x1 = a.x + a.w * .68, x2 = b.x + b.w * .68;
              const sign = Math.sign(b.y - a.y) || 1;
              const y1 = a.y + (nodeHeight / 2 + 1) * sign;
              const y2 = b.y - (nodeHeight / 2 + 5) * sign;
              const swing = Math.abs(x1 - x2) < 130 ? 48 : 0;
              return <path key={id} className="idea-cross-link" markerEnd="url(#idea-relation-arrow)"
                d={`M ${x1} ${y1} C ${x1 + swing} ${y1 + 58 * sign}, ${x2 + swing} ${y2 - 58 * sign}, ${x2} ${y2}`} />;
            })}
          </svg>
          {positions.map((point) => {
            const id = point.placeholder ? "goal" : point.id;
            const isSelected = point.id === selected;
            const hasZhihu = point.node?.sources.some(({ scope }) => scope === "zhihu");
            return <div className="idea-node-wrap" key={point.id} data-canvas-position={point.id}
              style={{ insetInlineStart: point.x, top: point.y - nodeHeight / 2, width: point.w }}>
              <button type="button" className={`idea-node ${point.root ? "idea-root" : !point.node ? "idea-branch" : "idea-leaf"}`}
                data-placeholder={point.placeholder || undefined}
                data-related={related.has(point.id) && !isSelected || undefined}
                data-question={point.id === questionNode || undefined}
                aria-pressed={isSelected} title={point.title} onClick={() => onSelect(id)}>
                <span>{point.title}</span>
                {hasZhihu && <small>知乎</small>}
              </button>
              {point.expanded !== undefined && !point.placeholder && <button className="idea-fold" type="button"
                aria-label={`${point.expanded ? "折叠" : "展开"}${point.title}`} aria-expanded={point.expanded}
                onClick={() => {
                  if (point.expanded) onSelect(point.id);
                  toggle(point.id);
                }}>{point.expanded ? "−" : "+"}</button>}
            </div>;
          })}
        </div>
      </div>
      <div className="idea-viewport-controls" role="group" aria-label="画布缩放" data-viewport-controls>
        <button type="button" aria-label="缩小画布" title="缩小画布" onClick={viewport.zoomOut}
          disabled={viewport.scale <= minCanvasScale}>−</button>
        <span aria-label="当前缩放比例">{Math.round(viewport.scale * 100)}%</span>
        <button type="button" aria-label="放大画布" title="放大画布" onClick={viewport.zoomIn}
          disabled={viewport.scale >= maxCanvasScale}>+</button>
        <button type="button" className="idea-fit" onClick={viewport.fit}>适应画布</button>
      </div>
      {running && <p className="idea-progress working" role="status"><span />正在探索</p>}
    </section>
  );
}

export function CanvasDetail({ canvas, selected, busy, onClose, onSelect, onFollow }: {
  canvas: ResearchCanvas; selected: string; busy: boolean; onClose: () => void; onSelect: (id: string) => void;
  onFollow: (id: string, title: string) => void;
}) {
  const node = canvas.nodes.find(({ id }) => id === selected);
  const title = canvasNodeTitle(canvas, selected) ?? canvas.idea;
  const zhihu = node?.sources.some(({ scope }) => scope === "zhihu");
  const relations = canvas.relations.filter(({ from, to }) => from === selected || to === selected);
  const isEmptyBranch = labels.has(selected) && !canvas.nodes.some(({ parentId }) => parentId === selected);
  const [firstSource, ...moreSources] = node?.sources ?? [];
  const href = safeLink(firstSource?.url);

  return (
    <aside className="idea-detail" aria-label="节点详情">
      <button className="icon-button idea-detail-close" type="button" aria-label="关闭节点详情" onClick={onClose}>×</button>
      <h2>{title}</h2>
      {node && (zhihu || node.perspective) && <p className="idea-detail-kicker">
        {[zhihu ? "知乎" : null, node.perspective ? perspectiveLabels[node.perspective] : null].filter(Boolean).join(" · ")}
      </p>}
      {node?.body && <p className="idea-detail-body">{node.body}</p>}
      {isEmptyBranch && <p className="idea-detail-body muted">{selected === "goal" ? "目标待明确。" : "这条枝还没有线索。"}</p>}
      {firstSource?.author && <p className="idea-source-credit">{firstSource.author}</p>}
      <div className="idea-detail-actions">
        {href && <a className="idea-source-link" href={href} target="_blank" rel="noreferrer" title={firstSource.title}>查看原文 ↗</a>}
        <button type="button" disabled={busy} onClick={() => onFollow(selected, title)}>沿这条继续</button>
      </div>
      {moreSources.length > 0 && <ul className="idea-extra-sources" aria-label="其他来源">
        {moreSources.map((source) => {
          const url = safeLink(source.url);
          return url && <li key={url}><a href={url} target="_blank" rel="noreferrer">{source.title}</a></li>;
        })}
      </ul>}
      {relations.length > 0 && <div className="idea-related" aria-label="相关线索">
        {relations.map((relation) => {
          const other = relation.from === selected ? relation.to : relation.from;
          return <div key={relation.id}>
            <button type="button" className="idea-relation-link" onClick={() => onSelect(other)}>
              <span>{relation.from === selected ? relationLabels[relation.kind] : `${relationLabels[relation.kind]}来源`}</span>
              {canvasNodeTitle(canvas, other)}
            </button>
            <p>{relation.reason}</p>
          </div>;
        })}
      </div>}
    </aside>
  );
}
