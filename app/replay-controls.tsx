import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { Icon } from "./icons";
import type { PlaybackStatus, replayPlayer } from "./replay-player";

type Point = { x: number; y: number };
const keyboardMoves: Record<string, Point> = {
  ArrowUp: { x: 0, y: -16 }, ArrowDown: { x: 0, y: 16 },
  ArrowLeft: { x: -16, y: 0 }, ArrowRight: { x: 16, y: 0 },
};

function dockPosition(panel: HTMLElement): Point {
  return { x: panel.parentElement!.clientWidth - panel.offsetLeft - panel.offsetWidth, y: panel.offsetTop };
}

function keepInCanvas(panel: HTMLElement, { x, y }: Point): Point {
  const container = panel.parentElement!;
  const clamp = (value: number, space: number) => {
    const margin = Math.min(12, Math.max(0, space / 2));
    return Math.max(margin, Math.min(value, space - margin));
  };
  return { x: clamp(x, container.clientWidth - panel.offsetWidth), y: clamp(y, container.clientHeight - panel.offsetHeight) };
}

function timeLabel(ms: number, tenths: boolean) {
  const seconds = Math.floor(ms / 1000);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return tenths ? clock + "." + Math.floor(ms % 1000 / 100) : clock;
}

export function ReplayControls({ session, entryRef, playButtonRef, loading, disabled, error, onOpen, onExit }: {
  session?: { player: ReturnType<typeof replayPlayer>; status: PlaybackStatus };
  entryRef: RefObject<HTMLButtonElement | null>; playButtonRef: RefObject<HTMLButtonElement | null>;
  loading: boolean; disabled: boolean; error: string; onOpen: () => void; onExit: () => void;
}) {
  const widget = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; start: Point; origin: Point; moved: boolean }>(undefined);
  const scrub = useRef<{ id: number; at: number; resume: boolean }>(undefined);
  const [collapsed, setCollapsed] = useState(false);
  const [offset, setOffset] = useState<Point>();
  const [position, setPosition] = useState(0);
  const { player, status } = session ?? {};
  const expanded = Boolean(player && !collapsed);

  useEffect(() => {
    if (!expanded || !player) return;
    let frame = 0;
    const update = () => {
      if (!scrub.current) setPosition(player.elapsed());
      if (status === "playing") frame = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [expanded, player, status]);

  useEffect(() => {
    if (!player) {
      scrub.current = undefined;
      setCollapsed(false);
    }
  }, [player]);

  useEffect(() => {
    const element = widget.current!;
    const resize = new ResizeObserver(() => {
      setOffset((previous) => {
        if (!previous) return previous;
        const next = keepInCanvas(element, previous);
        return next.x === previous.x && next.y === previous.y ? previous : next;
      });
    });
    resize.observe(element.parentElement!);
    resize.observe(element);
    return () => resize.disconnect();
  }, []);

  function finishScrub(event: PointerEvent<HTMLInputElement>, commit: boolean) {
    const move = scrub.current;
    if (!player || move?.id !== event.pointerId) return;
    scrub.current = undefined;
    if (commit) player.seek(move.at, move.resume);
    else if (move.resume) player.play();
    setPosition(player.elapsed());
  }

  function restart() {
    if (!player) return;
    player.restart();
    setPosition(player.elapsed());
  }

  function toggleCollapsed(next: boolean) {
    if (next && scrub.current) {
      if (scrub.current.resume) player?.play();
      scrub.current = undefined;
    }
    setCollapsed(next);
    requestAnimationFrame(() => (next ? entryRef.current : playButtonRef.current)?.focus());
  }

  function open() {
    if (player) toggleCollapsed(false);
    else if (!disabled && !loading) onOpen();
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id === event.pointerId) drag.current = undefined;
  }

  const handle = {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0 || drag.current || !widget.current) return;
      drag.current = { id: event.pointerId, start: { x: event.clientX, y: event.clientY },
        origin: dockPosition(widget.current), moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const grip = drag.current;
      if (grip?.id !== event.pointerId || !widget.current) return;
      const dx = event.clientX - grip.start.x;
      const dy = event.clientY - grip.start.y;
      if (!grip.moved && dx * dx + dy * dy < 25) return;
      grip.moved = true;
      setOffset(keepInCanvas(widget.current, { x: grip.origin.x - dx, y: grip.origin.y + dy }));
    },
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      const grip = drag.current;
      endDrag(event);
      if (!expanded && event.button === 0 && grip?.id === event.pointerId && !grip.moved) open();
    },
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
    onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
      const move = keyboardMoves[event.key];
      if (!move || !widget.current) return;
      event.preventDefault();
      const origin = dockPosition(widget.current);
      setOffset(keepInCanvas(widget.current, { x: origin.x - move.x, y: origin.y + move.y }));
    },
  };

  const duration = player?.duration ?? 0;
  const playLabel = status === "playing" ? "暂停" : status === "finished" ? "重新播放" : "继续播放";
  const elapsed = timeLabel(position, duration < 10_000);
  const total = timeLabel(duration, duration < 10_000);
  return <section className="replay-widget" aria-label="任务回放" ref={widget}
    style={offset && { right: offset.x, top: offset.y }}>
    {expanded && player ? <div className="replay-player">
      <div className="replay-heading">
        <button className="replay-handle" type="button" aria-label="移动回放控件" title="拖动或使用方向键移动回放控件" {...handle}>
          <Icon name="grip" size={13} />任务回放
        </button>
        <button className="replay-icon" type="button" aria-label="收起回放控件" title="收起回放控件" onClick={() => toggleCollapsed(true)}>
          <Icon name="minus" size={14} />
        </button>
        <button className="replay-icon" type="button" aria-label="退出回放" title="退出回放" onClick={onExit}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <div className="replay-controls">
        <button className="replay-icon replay-play" type="button" ref={playButtonRef} aria-label={playLabel} title={playLabel}
          onClick={() => {
            if (status === "playing") player.pause();
            else if (status === "finished") restart();
            else player.play();
          }}><Icon name={status === "playing" ? "pause" : "play"} size={15} /></button>
        <div className="replay-timeline">
          <input className="replay-progress" type="range" min={0} max={duration || 1} step="any" disabled={!duration}
            aria-label="回放进度" aria-valuetext={`${elapsed}，共 ${total}`}
            style={{ "--replay-fill": `${duration ? 100 * position / duration : 0}%` } as CSSProperties}
            value={position}
            onPointerDown={(event) => {
              if (event.button !== 0 || scrub.current) return;
              scrub.current = { id: event.pointerId, at: player.elapsed(), resume: status === "playing" };
              player.pause();
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onChange={(event) => {
              const at = event.currentTarget.valueAsNumber;
              if (scrub.current) scrub.current.at = at;
              else player.seek(at);
              setPosition(at);
            }}
            onPointerUp={(event) => finishScrub(event, true)}
            onLostPointerCapture={(event) => finishScrub(event, false)} />
          <div className="replay-time" aria-hidden="true"><span>{elapsed}</span><span>{total}</span></div>
        </div>
        <button className="replay-icon" type="button" aria-label="从头播放" title="从头播放" disabled={!duration} onClick={restart}>
          <Icon name="history" size={15} />
        </button>
      </div>
    </div> : <button className="replay-pill" type="button" ref={entryRef} aria-busy={loading}
      aria-disabled={!player && (disabled || loading)} aria-label={player ? "展开回放控件" : undefined}
      title="点击打开，拖动移动" {...handle} onClick={(event) => { if (event.detail === 0) open(); }}>
      <Icon name="grip" size={13} />{loading ? "加载回放…" : "任务回放"}
      <Icon name={player ? "chevron" : "play"} size={13} />
    </button>}
    {error && <p className="replay-error call-error" role="alert">{error}</p>}
    {player && <span className="visually-hidden" role="status">{status === "playing" ? "任务回放中" : status === "paused" ? "回放已暂停" : "回放已结束"}</span>}
  </section>;
}
