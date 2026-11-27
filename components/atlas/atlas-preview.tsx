import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Icon } from "@/components/ui/icons";

/** 地点在地图上的排布：宽屏用百分比坐标，窄屏改成纵向像素坐标。 */
export const positions = [
  { x: 38, y: 37, narrowX: 29, narrowY: 76 },
  { x: 85, y: 20, narrowX: 73, narrowY: 148 },
  { x: 14, y: 74, narrowX: 24, narrowY: 220 },
  { x: 63, y: 67, narrowX: 70, narrowY: 292 },
  { x: 14, y: 22, narrowX: 29, narrowY: 364 },
  { x: 63, y: 24, narrowX: 74, narrowY: 436 },
  { x: 38, y: 84, narrowX: 23, narrowY: 508 },
  { x: 85, y: 59, narrowX: 68, narrowY: 580 },
];

export function placePosition(slot: number) {
  const { x, y, narrowX, narrowY } = positions[slot % positions.length];
  return {
    style: {
      "--atlas-x": `${x}%`, "--atlas-y": `${y}%`,
      "--atlas-narrow-x": narrowX, "--atlas-narrow-y": `${narrowY}px`,
    } as CSSProperties,
    "data-side": x >= 50 ? "left" : "right",
    "data-vertical": y >= 50 ? "above" : "below",
    "data-narrow-vertical": narrowY >= 364 ? "above" : "below",
  };
}

export type AtlasPreviewPhase = "enter" | "exit";

export type AtlasPreview = {
  /** 渲染键：换题时换新，动画借此重播一次。 */
  key: number;
  topic: string;
  slot: number;
  phase: AtlasPreviewPhase;
};

/** 退场时长，与 app/styles/atlas-preview.css 里的退场关键帧对齐。 */
const EXIT_MS = 200;

export function atlasPreviewConfirmId(key: number) {
  return `atlas-topic-confirm-${key}`;
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return reduced;
}

/**
 * 临时地点（待确认的问题）的出入场状态。
 * 出现、换题、收起都先把卡片留在地图上播完动画再撤走，
 * 换题时旧卡退场、新卡接上，两张卡短暂同框。
 */
export function useAtlasPreview(topic: string | undefined, slot: number): AtlasPreview[] {
  const [previews, setPreviews] = useState<AtlasPreview[]>([]);
  const sequence = useRef(0);
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    setPreviews((current) => {
      const active = current.find((item) => item.phase === "enter");
      if (topic === undefined) {
        if (!active) return current;
        return current.map((item) => item.phase === "enter" ? { ...item, phase: "exit" as const } : item);
      }
      if (active?.topic === topic) {
        return active.slot === slot ? current : current.map((item) => item === active ? { ...item, slot } : item);
      }
      sequence.current += 1;
      return [
        ...current.map((item) => item.phase === "enter" ? { ...item, phase: "exit" as const } : item),
        { key: sequence.current, topic, slot, phase: "enter" as const },
      ];
    });
  }, [topic, slot]);

  useEffect(() => {
    if (!previews.some((item) => item.phase === "exit")) return;
    const timer = window.setTimeout(() => {
      setPreviews((current) => current.filter((item) => item.phase !== "exit"));
    }, reduced ? 0 : EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [previews, reduced]);

  return previews;
}

/** 地图上的临时地点：坐标点、问题纸签和展开的确认卡。 */
export function AtlasPreview({ item, canvasId, offsetStyle, offline, opening, onStart, onCancel, labelRef }: {
  item: AtlasPreview;
  canvasId: string;
  offsetStyle?: CSSProperties;
  offline: boolean;
  opening: boolean;
  onStart: () => void;
  onCancel: () => void;
  labelRef: (node: HTMLButtonElement | null) => void;
}) {
  const confirmId = atlasPreviewConfirmId(item.key);
  const { style, ...position } = placePosition(item.slot);
  return <div className="atlas-place" {...position} style={{ ...style, ...offsetStyle }} data-canvas-item={canvasId} data-preview data-expanded
    data-phase={item.phase} inert={item.phase === "exit" || undefined}>
    <button className="atlas-place-label" type="button" ref={labelRef} disabled={opening}
      aria-label={`待探索：${item.topic}`} aria-expanded="true" aria-controls={confirmId} onClick={onCancel}>
      <span className="atlas-marker" aria-hidden="true"><i className="atlas-marker-ping" /></span>
      <span className="atlas-place-text">{item.topic}</span>
    </button>
    <section className="atlas-place-detail atlas-place-confirm" id={confirmId} aria-labelledby={`${confirmId}-title`} data-canvas-ui>
      <h2 id={`${confirmId}-title`}>从这里出发？</h2>
      {offline && <p>当前离线，问题会留在信纸里。</p>}
      <div className="atlas-confirm-actions">
        <button className="paper-action atlas-detail-open" type="button" disabled={opening} onClick={onStart}>
          开始探索<Icon name="arrow" />
        </button>
        <button className="paper-action" type="button" onClick={onCancel}>取消</button>
      </div>
    </section>
  </div>;
}
