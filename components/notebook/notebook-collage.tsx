"use client";

import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Icon } from "@/components/ui/icons";
import { animateNotebookCard, type NotebookArrival } from "@/lib/client/notebook-source";
import {
  compareNotebookEdits, notebookGrid, notebookPieceHeight, notebookPieceSize, snapNotebookPoint,
  type NotebookPoint, type PlacedNotebookEntry,
} from "@/lib/notebook";
import { NotebookCard } from "./notebook-card";

type Camera = NotebookPoint & { scale: number };
type Size = { width: number; height: number };
type Draft = { id: string; point: NotebookPoint };
type Gesture = { pointerId: number; start: NotebookPoint; origin: Camera; moved: boolean;
  piece?: { id: string; start: NotebookPoint }; draft?: Draft; cleanup: () => void };

const initialCamera: Camera = { x: 0, y: 0, scale: 1 };
const emptySize: Size = { width: 0, height: 0 };
const arrows: Record<string, NotebookPoint> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function readCamera(key: string) {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null") as Camera | null;
    if (value && Number.isFinite(value.x) && Number.isFinite(value.y) && value.scale > 0 && value.scale <= 2) return value;
  } catch { /* 储存不可用时使用默认视野。 */ }
  return initialCamera;
}

function readSize(node: HTMLElement): Size {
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

export function NotebookCollage({ entries, cameraKey, arranging, picking, arrival, onArrived, onMove, onOpen, onRemove }: {
  entries: PlacedNotebookEntry[];
  cameraKey: string;
  arranging: boolean;
  picking: boolean;
  arrival?: NotebookArrival;
  onArrived?: (id: string) => void;
  onMove: (id: string, point: NotebookPoint) => Promise<void>;
  onOpen: (entry: PlacedNotebookEntry) => void;
  onRemove: (id: string) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const pieces = useRef(new Map<string, HTMLElement>());
  const camera = useRef(initialCamera);
  const [view, setView] = useState(initialCamera);
  const [bounds, setBounds] = useState(emptySize);
  const [selected, setSelected] = useState<string>();
  const [expanded, setExpanded] = useState<string>();
  const [selectedSize, setSelectedSize] = useState(emptySize);
  const [actionsSize, setActionsSize] = useState(emptySize);
  const [canRead, setCanRead] = useState(false);
  const gesture = useRef<Gesture | undefined>(undefined);
  const preview = useRef<Draft | undefined>(undefined);
  const lastNarrowCapture = useRef<string | undefined>(undefined);
  const [draft, setDraft] = useState<Draft>();
  const [panning, setPanning] = useState(false);

  const layout = useMemo(() => {
    const byLayer = [...entries].sort((a, b) => compareNotebookEdits(a.placement, b.placement) || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    return {
      layers: new Map(byLayer.map(({ id }, index) => [id, index + 1])),
      pieces: [...entries].sort((a, b) => a.placement.y - b.placement.y || a.placement.x - b.placement.x),
    };
  }, [entries]);
  const current = picking ? undefined : entries.find(({ id }) => id === selected);
  const reading = expanded && entries.find(({ id }) => id === expanded);

  function setCamera(next: Camera, remember = false) {
    camera.current = next;
    setView(next);
    if (remember) {
      try { localStorage.setItem(cameraKey, JSON.stringify(next)); } catch { /* 当前页面仍可平移和缩放。 */ }
    }
  }

  useLayoutEffect(() => {
    const node = viewport.current;
    setCamera(readCamera(cameraKey));
    if (!node) return;
    const measure = () => setBounds(readSize(node));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      observer.disconnect();
      gesture.current?.cleanup();
      gesture.current = undefined;
    };
  }, [cameraKey]);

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
    const scale = fitHeight ? Math.min(old.scale, Math.max(1, height - 16) / Math.max(1, size.height)) : old.scale;
    const left = x * old.scale + old.x;
    const top = y * old.scale + old.y;
    if (scale === old.scale && left >= 8 && left + size.width * scale <= width - 8 &&
        top >= 8 && top + size.height * scale <= height - 8) return;
    setCamera({
      x: width / 2 - (x + size.width / 2) * scale,
      y: height / 2 - (y + size.height / 2) * scale,
      scale,
    }, !fitHeight);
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
    setCamera(readCamera(cameraKey));
    const id = lastNarrowCapture.current;
    if (!id) return;
    lastNarrowCapture.current = undefined;
    const entry = entries.find((piece) => piece.id === id);
    const piece = pieces.current.get(id);
    if (entry && piece) reveal(entry, piece);
  }, [cameraKey, picking]);

  function setPreview(next?: Draft) {
    preview.current = next;
    setDraft(next);
  }

  function save(next: Draft) {
    void onMove(next.id, next.point).finally(() => {
      if (preview.current === next) setPreview();
    });
  }

  function canDragBody(entry: PlacedNotebookEntry) {
    return !picking && (entry.kind === "card" || arranging);
  }

  function start(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || gesture.current || !(event.target instanceof Element)) return;
    const grip = current?.kind === "quote" && event.target.closest(".notebook-quote-grip");
    if (!grip && event.target.closest("button, dialog, .notebook-piece-actions")) return;
    const piece = event.target.closest<HTMLElement>("[data-notebook-piece]");
    const entry = grip ? current : piece && entries.find(({ id }) => id === piece.dataset.notebookPiece);
    if (entry && !grip && !canDragBody(entry)) return;
    const target = event.currentTarget;
    const { pointerId, clientX, clientY } = event;
    const last = preview.current;
    event.preventDefault();
    gesture.current = {
      pointerId, start: { x: clientX, y: clientY }, origin: camera.current, moved: false, cleanup,
      ...(entry && { piece: { id: entry.id, start: last?.id === entry.id ? last.point : entry.placement } }),
    };
    if (entry) {
      pieces.current.get(entry.id)?.focus({ preventScroll: true });
      setSelected(entry.id);
    }
    // 拖出纸面时仍要接住松手，也不能依赖浏览器一直保留 pointer capture。
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", drop, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", cancel);
    target.setPointerCapture(pointerId);

    function drop(pointer: PointerEvent) {
      if (pointer.pointerId === pointerId) finish(false);
    }
    function cancel(pointer: Event) {
      if (!(pointer instanceof PointerEvent) || pointer.pointerId === pointerId) finish(true);
    }
    function escape(key: globalThis.KeyboardEvent) {
      if (key.key !== "Escape") return;
      key.preventDefault();
      key.stopPropagation();
      finish(true);
    }
    function cleanup() {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", drop, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", cancel);
      if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
    }
  }

  function move(event: PointerEvent) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (event.pointerType === "mouse" && event.buttons === 0) {
      finish(true);
      return;
    }
    const dx = event.clientX - active.start.x;
    const dy = event.clientY - active.start.y;
    if (!active.moved && Math.hypot(dx, dy) < 4) return;
    active.moved = true;
    const { scale, x, y } = active.origin;
    if (active.piece) {
      const point = snapNotebookPoint({ x: active.piece.start.x + dx / scale, y: active.piece.start.y + dy / scale });
      active.draft = { id: active.piece.id, point };
      setPreview(active.draft);
    } else {
      setPanning(true);
      setCamera({ scale, x: x + dx, y: y + dy });
    }
  }

  function finish(cancelled: boolean) {
    const active = gesture.current;
    if (!active) return;
    gesture.current = undefined;
    active.cleanup();
    if (active.draft) {
      if (cancelled) setPreview();
      else save(active.draft);
    } else if (!active.piece) {
      setPanning(false);
      if (cancelled) setCamera(active.origin);
      else if (active.moved) setCamera(camera.current, !picking);
      else setSelected(undefined);
    }
  }

  function select(entry: PlacedNotebookEntry, node: HTMLElement) {
    const selection = document.getSelection();
    if (selection && !selection.isCollapsed && selection.containsNode(node, true)) return;
    setSelected(entry.id);
  }

  function keyboard(event: KeyboardEvent<HTMLElement>, entry?: PlacedNotebookEntry) {
    const direction = arrows[event.key];
    if (event.key === "Escape" && current) {
      event.stopPropagation();
      setSelected(undefined);
      pieces.current.get(current.id)?.focus({ preventScroll: true });
      return;
    }
    if (gesture.current) return;
    if (entry && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      setSelected(entry.id);
      requestAnimationFrame(() => actions.current?.querySelector("button")?.focus({ preventScroll: true }));
    } else if (direction && (!entry || canDragBody(entry) || current?.id === entry.id)) {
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
        const { scale, x, y } = camera.current;
        setCamera({ scale, x: x - direction.x * step, y: y - direction.y * step }, true);
      }
    }
  }

  function zoom(multiplier: number) {
    if (gesture.current) return;
    const { x, y, scale } = camera.current;
    const next = clamp(scale * multiplier, Math.min(.1, scale), 2);
    const center = { x: bounds.width / 2, y: bounds.height / 2 };
    setCamera({ x: center.x - (center.x - x) * next / scale, y: center.y - (center.y - y) * next / scale, scale: next }, true);
  }

  function fit() {
    if (!entries.length || !bounds.width || !bounds.height || gesture.current) return;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const entry of entries) {
      const { x, y } = entry.placement;
      const node = pieces.current.get(entry.id);
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + (node?.offsetWidth || notebookPieceSize.width));
      bottom = Math.max(bottom, y + (node?.offsetHeight || notebookPieceHeight(entry)));
    }
    const width = right - left, height = bottom - top;
    const scale = Math.min(1, Math.max(1, bounds.width - 36) / width, Math.max(1, bounds.height - 62) / height);
    setCamera({ x: (bounds.width - width * scale) / 2 - left * scale,
      y: (bounds.height - 22 - height * scale) / 2 - top * scale, scale }, true);
  }

  const positioned = current && (draft?.id === current.id ? draft.point : current.placement);
  const screen = positioned && { x: positioned.x * view.scale + view.x, y: positioned.y * view.scale + view.y };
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

  return <div ref={viewport} className="notebook-paper" role="region" aria-label="手记纸面" tabIndex={picking ? -1 : 0}
    data-arranging={arranging || undefined} data-panning={panning || undefined} data-placing={Boolean(draft) || undefined}
    onPointerDown={start}
    onKeyDown={(event) => { if (event.target === event.currentTarget) keyboard(event); }}>
    <div className="notebook-paper-blank" aria-hidden="true" style={{ backgroundPosition: `${view.x + dotOffset}px ${view.y + dotOffset}px`,
      backgroundSize: `${dotSpacing}px ${dotSpacing}px` }} />
    <div className="notebook-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
      {layout.pieces.map((entry) => {
        const moving = draft?.id === entry.id;
        const point = moving ? draft.point : entry.placement;
        return <article key={entry.id} ref={(node) => { if (node) pieces.current.set(entry.id, node); else pieces.current.delete(entry.id); }}
          className="notebook-piece" data-notebook-piece={entry.id} data-kind={entry.kind}
          data-selected={current?.id === entry.id || undefined} data-movable={canDragBody(entry) || undefined} data-moving={moving || undefined}
          style={{ left: point.x, top: point.y, zIndex: moving ? entries.length + 1 : layout.layers.get(entry.id),
            "--notebook-piece-width": `${notebookPieceSize.width}px`, "--notebook-piece-height": `${notebookPieceSize.height}px` } as CSSProperties}
          tabIndex={picking ? -1 : 0} aria-label={entry.kind === "card" ? entry.face?.name ?? entry.title : `摘录，${entry.text.slice(0, 32)}`}
          onClick={(event) => { if (!picking && !arranging) select(entry, event.currentTarget); }}
          onFocus={(event) => { if (!gesture.current && event.currentTarget.matches(":focus-visible")) reveal(entry, event.currentTarget); }}
          onKeyDown={(event) => keyboard(event, entry)}>
          {entry.kind === "card" ? <NotebookCard entry={entry} /> : <blockquote className="notebook-quote">{entry.text}</blockquote>}
        </article>;
      })}
    </div>
    {current && actionStyle && <div className="notebook-piece-actions" role="group" aria-label="手记条目操作" ref={actions} style={actionStyle}
      onKeyDown={(event) => keyboard(event)}>
      {current.kind === "quote" && <button type="button" className="icon-button notebook-quote-grip" aria-label="拖动摘录"
        title="拖动摘录，也可用方向键移动" onClick={() => pieces.current.get(current.id)?.focus({ preventScroll: true })}
        onKeyDown={(event) => {
          if (!arrows[event.key]) return;
          event.stopPropagation();
          keyboard(event, current);
        }}><Icon name="grip" size={16} /></button>}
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
    {!picking && entries.length > 0 && <div className="notebook-zoom" role="group" aria-label="手记视野">
      <button type="button" className="icon-button" aria-label="缩小手记纸面" title="缩小" disabled={view.scale <= .1} onClick={() => zoom(1 / 1.25)}>
        <Icon name="minus" size={14} />
      </button>
      <button type="button" className="icon-button" aria-label="放大手记纸面" title="放大" disabled={view.scale >= 2} onClick={() => zoom(1.25)}>
        <Icon name="plus" size={14} />
      </button>
      <button type="button" className="text-button" title="放全手记纸面" onClick={fit}><Icon name="fit" size={14} />放全</button>
    </div>}
    {reading && <NotebookTextDialog entry={reading} onClose={() => setExpanded(undefined)} />}
  </div>;
}
