"use client";

import { useLayoutEffect, useMemo, useState } from "react";
import { maxCanvasScale, minCanvasScale, type CanvasPoint } from "@/lib/canvas-viewport";
import { canvasRootId, type CanvasNode, type ResearchCanvas } from "@/lib/research-document";
import { safeLink } from "./research-workspace";
import { useCanvasViewport } from "./use-canvas-viewport";
import { Icon } from "./icons";

const relationLabels = new Map([["inspires", "启发"], ["challenges", "挑战"], ["validates", "验证"], ["supports", "支持"]]);
const perspectiveLabels = { experience: "亲历", opinion: "观点", research: "研究", inference: "推断" };
const nodeHeight = 40;
const rootHeight = 144;
const rowHeight = 54;
const layoutWidth = 1020;
const layoutHeight = 760;

export function canvasNodeTitle(canvas: ResearchCanvas, id: string) {
  return id === canvasRootId ? canvas.idea : canvas.nodes.find((node) => node.id === id)?.title;
}

type Position = {
  id: string; title: string; x: number; y: number; w: number;
  node?: CanvasNode; parent?: string; expanded?: boolean; left?: boolean; root?: boolean;
};

function positionBounds(point: Position, origin: CanvasPoint) {
  const height = point.root ? rootHeight : nodeHeight;
  return {
    left: point.x - origin.x,
    right: point.x + point.w + (point.expanded === undefined ? 0 : 21) - origin.x,
    top: point.y - height / 2 - origin.y,
    bottom: point.y + height / 2 - origin.y,
  };
}

function nodeWidth(title: string, extra = 0) {
  const length = Array.from(title).reduce((score, char) => score + (/^[\x00-\x7f]$/.test(char) ? 8 : 16), 0);
  return Math.min(247, Math.max(73, length + 28 + extra));
}

function getLayout(canvas: ResearchCanvas, collapsed: Set<string>, focused: Set<string>) {
  const list = new Map<string, CanvasNode[]>();
  const nodes = new Map(canvas.nodes.map((node) => [node.id, node]));
  const reveal = new Set<string>();
  for (const focus of focused) {
    for (let id = focus; nodes.has(id);) {
      id = nodes.get(id)!.parentId;
      if (reveal.has(id)) break;
      reveal.add(id);
    }
  }
  for (const node of canvas.nodes) {
    const group = list.get(node.parentId) ?? [];
    group.push(node);
    list.set(node.parentId, group);
  }
  const visible = (id: string) => !collapsed.has(id) || reveal.has(id);
  const branches = list.get(canvasRootId) ?? [];
  const sides = [
    branches.filter((_, index) => index % 2 === 1),
    branches.filter((_, index) => index % 2 === 0),
  ].map((roots) => roots.flatMap((node, index) => {
    const rows: { node: CanvasNode; depth: number; gap: boolean }[] = [];
    function visit(node: CanvasNode, depth: number, gap = false) {
      rows.push({ node, depth, gap });
      if (visible(node.id)) for (const child of list.get(node.id) ?? []) visit(child, depth + 1);
    }
    visit(node, 0, index > 0);
    return rows;
  }));
  const extra = Math.max(0, ...sides.flatMap((rows) => rows.map(({ depth }) => depth - 2))) * 18;
  const center = layoutWidth / 2 + extra;
  const width = layoutWidth + 2 * extra;
  const sideHeight = (rows: typeof sides[number]) =>
    (rows.length - 1) * rowHeight + rows.filter(({ gap }) => gap).length * 22;
  const innerHeight = Math.max(layoutHeight, ...sides.map((rows) => sideHeight(rows) + 135));
  const middle = innerHeight * .5;
  const rootWidth = Math.min(layoutWidth * .3, Math.max(226, nodeWidth(canvas.idea) + 62));
  const positions: Position[] = [{ id: canvasRootId, title: canvas.idea, x: center - rootWidth / 2, y: middle, w: rootWidth, root: true }];

  sides.forEach((rows, side) => {
    const left = side === 0;
    const firstX = left ? 40 : center + rootWidth / 2 + 45;
    let y = middle - sideHeight(rows) / 2;
    for (const { node, depth, gap } of rows) {
      if (gap) y += 22;
      const { id, title } = node;
      const x = firstX + 18 * depth;
      const source = node.sources.some(({ scope }) => scope === "zhihu");
      const boundary = left ? center - rootWidth / 2 - 30 : width - 30;
      const w = Math.min(nodeWidth(title, source ? 43 : 0), boundary - x);
      positions.push({
        id, title, x, y, w, node, left, parent: node.parentId,
        expanded: list.has(id) ? visible(id) : undefined,
      });
      y += rowHeight;
    }
  });
  const origin = { x: center, y: middle };
  const boxes = positions.map((position) => positionBounds(position, origin));
  return {
    positions, origin, width, height: innerHeight,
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
    const layout = getLayout(canvas, collapsed, focused);
    return { ...layout, activeRelations, related, byId: new Map(layout.positions.map((node) => [node.id, node])) };
  }, [canvas, collapsed, selected]);
  const { positions, width, height, origin, bounds, activeRelations, related, byId } = graph;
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
        <div className="idea-map" style={{ width, height, left: -origin.x, top: -origin.y }}>
          <svg className="idea-map-lines" width={width} height={height} aria-hidden="true">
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
                return <path key={node.id} pathLength={1} d={`M ${from} ${parent.y} C ${bend} ${parent.y}, ${bend} ${node.y}, ${to} ${node.y}`} />;
              }
              const x = parent.x + 10;
              return <path key={node.id} pathLength={1} className={node.id === selected ? "is-active" : ""}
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
          {positions.map((point, index) => {
            const isSelected = point.id === selected;
            const hasZhihu = point.node?.sources.some(({ scope }) => scope === "zhihu");
            const height = point.root ? rootHeight : nodeHeight;
            return <div className="idea-node-wrap" key={point.id} data-canvas-position={point.id}
              style={{ insetInlineStart: point.x, top: point.y - height / 2, width: point.w, height, animationDelay: `${Math.min(index * 14, 260)}ms` }}>
              <button type="button" className={`idea-node ${point.root ? "idea-root" : point.parent === canvasRootId ? "idea-branch" : "idea-leaf"}`}
                data-related={related.has(point.id) && !isSelected || undefined}
                data-question={point.id === questionNode || undefined}
                aria-pressed={isSelected} title={point.title} onClick={() => onSelect(point.id)}>
                {point.root && <span className="idea-root-kicker">决策起点</span>}
                <span className={point.root ? "idea-root-title" : undefined}>{point.title}</span>
                {hasZhihu && <small>知乎</small>}
              </button>
              {point.expanded !== undefined && <button className="idea-fold" type="button"
                aria-label={`${point.expanded ? "折叠" : "展开"}${point.title}`} aria-expanded={point.expanded}
                onClick={() => {
                  if (point.expanded) onSelect(point.id);
                  toggle(point.id);
                }}>{point.expanded ? "−" : "+"}</button>}
            </div>;
          })}
        </div>
      </div>
      <p className="idea-hint">拖拽平移 · 滚轮缩放</p>
      <div className="idea-viewport-controls" role="group" aria-label="画布缩放" data-viewport-controls>
        <button type="button" aria-label="缩小画布" title="缩小画布" onClick={viewport.zoomOut}
          disabled={viewport.scale <= minCanvasScale}><Icon name="minus" size={14} /></button>
        <span aria-label="当前缩放比例">{Math.round(viewport.scale * 100)}%</span>
        <button type="button" aria-label="放大画布" title="放大画布" onClick={viewport.zoomIn}
          disabled={viewport.scale >= maxCanvasScale}><Icon name="plus" size={14} /></button>
        <button type="button" className="idea-fit" onClick={viewport.fit} title="适应画布">
          <Icon name="fit" size={13} /> 适应
        </button>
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
  const [firstSource, ...moreSources] = node?.sources ?? [];
  const href = safeLink(firstSource?.url);

  return (
    <aside className="idea-detail" aria-label="节点详情">
      <div className="idea-detail-head">
        <p className="panel-kicker">NODE DETAIL</p>
        <button className="icon-button idea-detail-close" type="button" aria-label="关闭节点详情" title="关闭节点详情"
          onClick={onClose}><Icon name="close" size={18} /></button>
      </div>
      <h2>{title}</h2>
      {node && (zhihu || node.perspective) && <p className="idea-detail-kicker">
        {[zhihu ? "知乎" : null, node.perspective ? perspectiveLabels[node.perspective] : null].filter(Boolean).join(" · ")}
      </p>}
      {node?.body && <p className="idea-detail-body">{node.body}</p>}
      {firstSource?.author && <p className="idea-source-credit">{firstSource.author}</p>}
      <div className="idea-detail-actions">
        {href && <a className="idea-source-link" href={href} target="_blank" rel="noreferrer" title={firstSource.title}>
          查看原文 <Icon name="external" size={13} />
        </a>}
        <button className="primary" type="button" disabled={busy} onClick={() => onFollow(selected, title)}>
          沿这条继续 <Icon name="arrow" size={14} />
        </button>
      </div>
      {moreSources.length > 0 && <ul className="idea-extra-sources" aria-label="其他来源">
        {moreSources.map((source) => {
          const url = safeLink(source.url);
          return url && <li key={url}><a href={url} target="_blank" rel="noreferrer">{source.title}</a></li>;
        })}
      </ul>}
      {relations.length > 0 && <div className="idea-related" aria-label="相关线索">
        <p className="idea-related-title">相关线索</p>
        {relations.map((relation) => {
          const other = relation.from === selected ? relation.to : relation.from;
          const label = relationLabels.get(relation.kind) ?? relation.kind;
          return <div key={relation.id}>
            <button type="button" className="idea-relation-link" onClick={() => onSelect(other)}>
              <span>{relation.from === selected ? label : `${label}来源`}</span>
              {canvasNodeTitle(canvas, other)}
            </button>
            <p>{relation.reason}</p>
          </div>;
        })}
      </div>}
    </aside>
  );
}
