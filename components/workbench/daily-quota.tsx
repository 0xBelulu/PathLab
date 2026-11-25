import { useEffect, useRef, useState } from "react";
import { quotaBusy, type DailyQuota } from "@/lib/daily-quota";

export function QuotaIndicator({ quota, connected, onOpen }: {
  quota?: DailyQuota;
  connected: boolean;
  onOpen: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const percent = quota?.remainingPercent;
  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  return <div className="daily-quota" ref={root} data-low={percent !== undefined && percent <= 15}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button type="button" className="daily-quota-trigger" aria-expanded={open} aria-controls="daily-quota-detail"
      aria-label={percent === undefined ? "查看今日额度" : `今日额度剩余 ${percent}%`}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        setOpen(false);
      }} onClick={() => { if (!open) onOpen(); setOpen(!open); }}>
      <span className="daily-quota-track" aria-hidden="true">
        <span style={{ width: `${percent ?? 0}%` }} />
      </span>
      <span className="daily-quota-caption" aria-hidden="true">{percent === undefined ? "今日额度" : "今日额度剩余"}</span>
      <span className="daily-quota-short" aria-hidden="true">额度</span>
      {percent !== undefined && <span className="daily-quota-value" aria-hidden="true">{percent}%</span>}
    </button>
    <div className="daily-quota-detail" id="daily-quota-detail" hidden={!open}>
      <p className="daily-quota-heading">公开版每日共享额度</p>
      <p>{quota?.status === "busy" ? quotaBusy : quota ? "每日 00:00（北京时间）恢复。"
        : connected ? "暂未取得额度，请稍后再试。" : "联网后可查看剩余额度。"}</p>
    </div>
  </div>;
}
