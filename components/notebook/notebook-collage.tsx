"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { CanvasZoom } from "@/components/ui/canvas-zoom";
import { Icon } from "@/components/ui/icons";
import { useCanvasViewport } from "@/hooks/use-canvas-viewport";
import { canvasArrows, canvasScale, canvasToScreen, type CanvasSize } from "@/lib/client/canvas-viewport";
import { animateNotebookCard, type NotebookArrival } from "@/lib/client/notebook-source";
import {
  compareNotebookEdits, notebookGrid, notebookPieceHeight, notebookPieceSize, snapNotebookPoint,
  type NotebookPoint, type PlacedNotebookEntry,
} from "@/lib/notebook";
import { NotebookCard } from "./notebook-card";

type Draft = { id: string; point: NotebookPoint };
const emptySize: CanvasSize = { width: 0, height: 0 };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function readSize(node: HTMLElement): CanvasSize {
  return { width: node.offsetWidth, height: node.offsetHeight };
}

function NotebookTextDialog({ entry, onClose }: { entry: PlacedNotebookEntry; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => { if (node?.open) node.close(); };
  }, []);
  return <dialog ref={dialog} className="notebook-quote-dialog" aria-labelledby="notebook-quote-heading"
    onClose={(event) => { if (!event.currentTarget.open) onClose(); }}
    onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.close();
    }}>
    <header>
      <h2 id="notebook-quote-heading">{entry.kind === "quote" ? "摘录" : entry.title}</h2>
      <button type="button" className="icon-button" aria-label="关闭全文" onClick={() => dialog.current?.close()}>
        <Icon name="close" size={17} />
      </button>
    </header>
    <p>{entry.text}</p>
  </dialog>;
}

export function NotebookCollage({ entries, loading = false, cameraKey, baseScale, arranging, picking, arrival, onArrived, onMove, onOpen, onRemove }: {
  entries: PlacedNotebookEntry[];
  loading?: boolean;
  cameraKey?: string;
  baseScale: number;
  arranging: boolean;
  picking: boolean;
  arrival?: NotebookArrival;
  onArrived?: (id: string) => void;
  onMove: (id: string, point: NotebookPoint) => Promise<void>;
  onOpen: (entry: PlacedNotebookEntry) => void;
  onRemove: (id: string) => void;
}) {
  const actions = useRef<HTMLDivElement>(null);
  const pieces = useRef(new Map<string, HTMLElement>());
  const [selected, setSelected] = useState<string>();
  const [expanded, setExpanded] = useState<string>();
  const [selectedSize, setSelectedSize] = useState(emptySize);
  const [actionsSize, setActionsSize] = useState(emptySize);
  const [canRead, setCanRead] = useState(false);
  const preview = useRef<Draft | undefined>(undefined);
  const pending = useRef<Draft | undefined>(undefined);
  const lastNarrowCapture = useRef<string | undefined>(undefined);
  const [draft, setDraft] = useState<Draft>();
  const initialBatchCaptured = useRef(false);
  const [batchReady, setBatchReady] = useState(false);
  const [piecesReveal, setPiecesReveal] = useState<"pending" | "playing">("pending");
  const [entranceOrders, setEntranceOrders] = useState<ReadonlyMap<string, number>>(() => new Map());

  const dismissEntrance = useCallback((id: string) => {
    setEntranceOrders((current) => {
      if (!current.has(id)) return current;
      const next = new Map(current);
      next.delete(id);
      return next;
    });
  }, []);

  const layout = useMemo(() => {
    const byLayer = [...entries].sort((a, b) => compareNotebookEdits(a.placement, b.placement) || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    return {
      layers: new Map(byLayer.map(({ id }, index) => [id, index + 1])),
      pieces: [...entries].sort((a, b) => a.placement.y - b.placement.y || a.placement.x - b.placement.x),
    };
  }, [entries]);

  // 仅对当前这本手记最初载入的一批纸片播放入场动画，后续新收进来的卡片继续由飞卡动效接管。
  useEffect(() => {
    if (initialBatchCaptured.current) return;
    const reduced = typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (layout.pieces.length > 0) {
      initialBatchCaptured.current = true;
      if (!reduced) {
        setEntranceOrders(new Map(layout.pieces.map(({ id }, index) => [id, Math.min(index, 8)])));
      }
      setBatchReady(true);
    } else if (!loading) {
      initialBatchCaptured.current = true;
      setBatchReady(true);
    }
  }, [layout.pieces, loading]);

  useEffect(() => {
    if (!batchReady) return;
    if (typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setPiecesReveal("playing");
      return;
    }
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => setPiecesReveal("playing"));
    });
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, [batchReady]);
  const current = picking ? undefined : entries.find(({ id }) => id === selected);
  const reading = expanded && entries.find(({ id }) => id === expanded);

  const canvas = useCanvasViewport({
    storageKey: cameraKey, baseScale, remember: !picking, zoomEnabled: !picking,
    resolvePointer(target, pointerType) {
      if (target.closest("button, dialog, [data-canvas-ui]")) return;
      const piece = target.closest<HTMLElement>("[data-notebook-piece]");
      const entry = piece && entries.find(({ id }) => id === piece.dataset.notebookPiece);
      if (!entry) return { kind: "pan", tap: () => setSelected(undefined) };
      if (!canDragBody()) return pointerType === "touch" ? { kind: "pinch" } : undefined;
      const before = preview.current?.id === entry.id ? preview.current.point : entry.placement;
      let moving: Draft | undefined;
      return {
        kind: "item",
        press() {
          pieces.current.get(entry.id)?.focus({ preventScroll: true });
          setSelected(entry.id);
        },
        move(delta) {
          moving = { id: entry.id, point: snapNotebookPoint({ x: before.x + delta.x, y: before.y + delta.y }) };
          setPreview(moving);
        },
        finish(cancelled) {
          if (cancelled) setPreview(pending.current);
          else if (moving) save(moving);
        },
      };
    },
  });
  const { bounds, camera, view, interaction, isBusy, restore, setCamera, viewportProps } = canvas;
  const viewport = viewportProps.ref;
  const panning = interaction === "pan" || interaction === "pinch";

  useLayoutEffect(() => {
    if (!current) return;
    const piece = pieces.current.get(current.id);
    if (!piece) return;
    const body = current.kind === "quote" ? piece.querySelector(".notebook-quote") : piece.querySelector(".notebook-card-summary");
    const title = piece.querySelector(".notebook-card h2");
    const measure = () => {
      setSelectedSize(readSize(piece));
      setCanRead(Boolean((current.text && (!body || body.textContent !== current.text || body.scrollHeight > body.clientHeight + 1)) ||
        (title && (title.scrollHeight > title.clientHeight + 1))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(piece);
    let mounted = true;
    void document.fonts.ready.then(() => { if (mounted) measure(); });
    return () => { mounted = false; observer.disconnect(); };
  }, [current?.id, current?.text]);

  useLayoutEffect(() => {
    if (!actions.current) return;
    const { width, height } = readSize(actions.current);
    setActionsSize((old) => old.width === width && old.height === height ? old : { width, height });
  });

  // 平移只改变镜头，条目在纸面坐标系中的位置保持不变。
  function reveal(entry: PlacedNotebookEntry, node: HTMLElement, fitHeight = false) {
    const area = viewport.current;
    if (!area?.clientWidth || !area.clientHeight) return;
    const { clientWidth: width, clientHeight: height } = area;
    const { x, y } = entry.placement;
    const size = readSize(node);
    const old = camera.current;
    const scale = fitHeight ? clamp((height - 16) / Math.max(1, size.height), canvasScale.min * baseScale, old.scale) : old.scale;
    const { x: left, y: top } = canvasToScreen(entry.placement, old);
    if (scale === old.scale && left >= 8 && left + size.width * scale <= width - 8 &&
        top >= 8 && top + size.height * scale <= height - 8) return;
    const centeredTop = (height - size.height * scale) / 2;
    setCamera({
      x: width / 2 - (x + size.width / 2) * scale,
      y: (fitHeight ? Math.max(8, centeredTop) : centeredTop) - y * scale,
      scale,
    }, { save: !fitHeight });
  }

  useLayoutEffect(() => {
    if (!arrival) return;
    const entry = entries.find(({ id }) => id === arrival.id);
    const piece = pieces.current.get(arrival.id);
    const area = viewport.current;
    if (!entry || !piece || !area?.clientWidth || !area.clientHeight) return;
    const narrowPick = picking && window.matchMedia("(max-width: 850px)").matches;
    if (narrowPick) lastNarrowCapture.current = entry.id;
    reveal(entry, piece, narrowPick);
    const frame = requestAnimationFrame(() => {
      animateNotebookCard(arrival.origin, piece, entry.title);
      onArrived?.(arrival.id);
    });
    return () => cancelAnimationFrame(frame);
  }, [arrival, entries, onArrived, picking]);

  // 手机选卡时纸面暂时缩到窗口底部，完成后恢复浏览时的镜头。
  useLayoutEffect(() => {
    if (picking) return;
    restore();
    const id = lastNarrowCapture.current;
    if (!id) return;
    lastNarrowCapture.current = undefined;
    const entry = entries.find((piece) => piece.id === id);
    const piece = pieces.current.get(id);
    if (entry && piece) reveal(entry, piece);
  }, [restore, picking]);

  function setPreview(next?: Draft) {
    if (next) dismissEntrance(next.id);
    preview.current = next;
    setDraft(next);
  }

  function save(next: Draft) {
    pending.current = next;
    void onMove(next.id, next.point).finally(() => {
      if (pending.current === next) pending.current = undefined;
      if (preview.current === next) setPreview();
    });
  }

  function canDragBody() {
    return !picking;
  }

  function select(entry: PlacedNotebookEntry, node: HTMLElement) {
    const selection = document.getSelection();
    if (selection && !selection.isCollapsed && selection.containsNode(node, true)) return;
    setSelected(entry.id);
  }

  function keyboard(event: KeyboardEvent<HTMLElement>, entry?: PlacedNotebookEntry) {
    const direction = canvasArrows[event.key];
    if (event.key === "Escape" && current) {
      event.stopPropagation();
      setSelected(undefined);
      pieces.current.get(current.id)?.focus({ preventScroll: true });
      return;
    }
    if (isBusy()) return;
    if (!entry && event.target === viewport.current && canvas.onZoomKey(event)) return;
    if (entry && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      setSelected(entry.id);
      requestAnimationFrame(() => actions.current?.querySelector("button")?.focus({ preventScroll: true }));
    } else if (direction && (!entry || canDragBody() || current?.id === entry.id)) {
      event.preventDefault();
      if (entry) {
        const before = preview.current?.id === entry.id ? preview.current.point : entry.placement;
        const step = notebookGrid.step * (event.shiftKey ? 4 : 1);
        const point = snapNotebookPoint({ x: before.x + direction.x * step, y: before.y + direction.y * step });
        const next = { id: entry.id, point };
        setSelected(entry.id);
        const node = pieces.current.get(entry.id);
        if (node) {
          if (event.currentTarget !== node) node.focus({ preventScroll: true });
          reveal({ ...entry, placement: point }, node);
        }
        setPreview(next);
        save(next);
      } else {
        const step = event.shiftKey ? 32 : 8;
        canvas.panBy({ x: -direction.x * step, y: -direction.y * step });
      }
    }
  }

  function fit() {
    if (!entries.length || isBusy()) return;
    canvas.fit(entries.map((entry) => {
      const { x, y } = entry.placement;
      const node = pieces.current.get(entry.id);
      return { left: x, top: y, right: x + (node?.offsetWidth || notebookPieceSize.width),
        bottom: y + (node?.offsetHeight || notebookPieceHeight(entry)) };
    }), 40);
  }

  const positioned = current && (draft?.id === current.id ? draft.point : current.placement);
  const screen = positioned && canvasToScreen(positioned, view);
  const showActions = screen && !draft && !panning && screen.x + selectedSize.width * view.scale > 0 &&
    screen.x < bounds.width && screen.y + selectedSize.height * view.scale > 0 && screen.y < bounds.height;
  const near = screen && screen.y + selectedSize.height * view.scale + 5;
  const actionStyle = showActions && near !== undefined ? {
    left: clamp(screen.x, 6, Math.max(6, bounds.width - actionsSize.width - 6)),
    top: near + actionsSize.height + 5 <= bounds.height ? near : Math.max(6, screen.y - actionsSize.height - 5),
  } : undefined;
  const cell = notebookGrid.step * view.scale;
  const dotSpacing = cell * Math.max(1, Math.ceil(6 / cell));
  const dotOffset = notebookGrid.inset * view.scale - dotSpacing / 2;

  return <div {...viewportProps} className="notebook-paper" role="region" aria-label="手记纸面" tabIndex={picking ? -1 : 0}
    data-arranging={arranging || undefined} data-panning={panning || undefined} data-placing={Boolean(draft) || undefined}
    data-pieces-reveal={piecesReveal}
    onKeyDown={(event) => { if (event.target === event.currentTarget) keyboard(event); }}>
    <div className="notebook-paper-blank" aria-hidden="true" style={{ backgroundPosition: `${view.x + dotOffset}px ${view.y + dotOffset}px`,
      backgroundSize: `${dotSpacing}px ${dotSpacing}px` }} />
    <div className="notebook-world canvas-viewport-world">
      {layout.pieces.map((entry) => {
        const moving = draft?.id === entry.id;
        const point = moving ? draft.point : entry.placement;
        const enterOrder = entranceOrders.get(entry.id);
        const entering = enterOrder !== undefined;
        return <article key={entry.id} ref={(node) => { if (node) pieces.current.set(entry.id, node); else pieces.current.delete(entry.id); }}
          className="notebook-piece" data-notebook-piece={entry.id} data-kind={entry.kind}
          data-selected={current?.id === entry.id || undefined} data-movable={canDragBody() || undefined} data-moving={moving || undefined}
          data-entering={entering || undefined}
          style={{ left: point.x, top: point.y, zIndex: moving ? entries.length + 1 : layout.layers.get(entry.id),
            ...(entering ? { "--piece-index": enterOrder } : undefined),
            "--notebook-piece-width": `${notebookPieceSize.width}px`, "--notebook-piece-height": `${notebookPieceSize.height}px` } as CSSProperties}
          tabIndex={picking ? -1 : 0} aria-label={entry.kind === "card" ? entry.face?.name ?? entry.title : `摘录，${entry.text.slice(0, 32)}`}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget && event.animationName === "nb-piece-drop") dismissEntrance(entry.id);
          }}
          onClick={(event) => { if (!picking && !arranging) select(entry, event.currentTarget); }}
          onFocus={(event) => { if (!isBusy() && event.currentTarget.matches(":focus-visible")) reveal(entry, event.currentTarget); }}
          onKeyDown={(event) => keyboard(event, entry)}>
          {entry.kind === "card" ? <NotebookCard entry={entry} /> : <blockquote className="notebook-quote">{entry.text}</blockquote>}
        </article>;
      })}
    </div>
    {current && actionStyle && <div className="notebook-piece-actions" role="group" aria-label="手记条目操作" ref={actions} style={actionStyle} data-canvas-ui
      onKeyDown={(event) => keyboard(event)}>
      {canRead && <button type="button" className="text-button" onClick={() => setExpanded(current.id)}>查看全文</button>}
      <button type="button" className="text-button" title={current.exploration} onClick={() => onOpen(current)}>
        {current.kind === "card" ? "回到原卡" : "回到原处"}<Icon name="arrow" size={13} />
      </button>
      <button type="button" className="icon-button notebook-remove" aria-label="移除条目" title="移除条目" onClick={() => {
        setSelected(undefined);
        viewport.current?.focus({ preventScroll: true });
        onRemove(current.id);
      }}><Icon name="trash" size={14} /></button>
    </div>}
    {!picking && <CanvasZoom className="notebook-zoom" label="手记纸面" scale={canvas.zoomLevel}
      zoom={canvas.zoom} resetZoom={canvas.resetZoom} fit={fit} canFit={entries.length > 0} />}
    {reading && <NotebookTextDialog entry={reading} onClose={() => setExpanded(undefined)} />}
  </div>;
}
