import { Icon } from "@/components/ui/icons";
import { canvasScale } from "@/lib/client/canvas-viewport";

export function CanvasZoom({ label, scale, zoom, resetZoom, fit, canFit = true, className }: {
  label: string;
  scale: number;
  zoom: (direction: 1 | -1) => void;
  resetZoom?: () => void;
  fit?: () => void;
  canFit?: boolean;
  className?: string;
}) {
  const percent = `${Math.round(scale * 100)}%`;
  return <div className={className ? `canvas-zoom ${className}` : "canvas-zoom"} role="group" aria-label={`${label}视野`} data-canvas-ui>
    <button type="button" className="icon-button" aria-label={`缩小${label}`} title="缩小"
      disabled={scale <= canvasScale.min} onClick={() => zoom(-1)}><Icon name="minus" size={14} /></button>
    {resetZoom
      ? <button type="button" className="canvas-zoom-level" title="恢复 100%" aria-label={`当前倍率 ${percent}，恢复 100%`}
        onClick={resetZoom}>{percent}</button>
      : <span className="canvas-zoom-level" aria-label="当前倍率">{percent}</span>}
    <button type="button" className="icon-button" aria-label={`放大${label}`} title="放大"
      disabled={scale >= canvasScale.max} onClick={() => zoom(1)}><Icon name="plus" size={14} /></button>
    {fit && <button type="button" className="text-button" title={`放全${label}`} disabled={!canFit}
      onClick={fit}><Icon name="fit" size={14} />放全</button>}
  </div>;
}
