import { useEffect, useRef, useState } from "react";
import { quotaBusy, quotaExhausted, type DailyQuota } from "@/lib/daily-quota";

const hoverCloseDelayMs = 120;
const hoverRefreshCooldownMs = 3_000;

export function QuotaIndicator({ quota, connected, onOpen }: {
  quota?: DailyQuota;
  connected: boolean;
  onOpen: () => void;
}) {
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const lastRefresh = useRef(0);
  const open = pinned || hovered;
  const percent = quota?.remainingPercent;
  const low = percent !== undefined && percent <= 15;
  const note = !connected ? "联网后可查看剩余额度。"
    : !quota ? "暂未取得额度，请稍后再试。"
      : quota.status === "busy" ? quotaBusy
        : quota.status === "exhausted" ? quotaExhausted
          : "每日 00:00（北京时间）恢复。";

  function clearCloseTimer() {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = undefined;
  }

  function refresh(force = false) {
    const now = Date.now();
    if (!force && now - lastRefresh.current < hoverRefreshCooldownMs) return;
    lastRefresh.current = now;
    onOpen();
  }

  useEffect(() => () => clearCloseTimer(), []);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        clearCloseTimer();
        setPinned(false);
        setHovered(false);
      }
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  return <div className="daily-quota" ref={root}
    data-low={low || undefined}
    data-unavailable={percent === undefined || undefined}
    onPointerEnter={(event) => {
      if (event.pointerType !== "mouse") return;
      clearCloseTimer();
      if (!open) refresh();
      setHovered(true);
    }}
    onPointerLeave={(event) => {
      if (event.pointerType !== "mouse") return;
      clearCloseTimer();
      closeTimer.current = window.setTimeout(() => setHovered(false), hoverCloseDelayMs);
    }}
    onKeyDown={(event) => {
      if (event.key !== "Escape" || !open) return;
      event.stopPropagation();
      clearCloseTimer();
      setPinned(false);
      setHovered(false);
    }}
    onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setPinned(false);
    }}>
    <button type="button" className="daily-quota-trigger" aria-expanded={open} aria-controls="daily-quota-detail"
      aria-label={percent === undefined ? "查看今日额度" : `今日额度剩余 ${percent}%`}
      onClick={() => {
        clearCloseTimer();
        if (pinned) {
          setPinned(false);
          setHovered(false);
        } else {
          if (!open) refresh(true);
          setPinned(true);
        }
      }}>
      <span className="daily-quota-label" aria-hidden="true">额度</span>
      {percent !== undefined && <span className="daily-quota-value" aria-hidden="true">{percent}%</span>}
    </button>
    <div className="daily-quota-detail" id="daily-quota-detail" hidden={!open}>
      <p className="daily-quota-heading">公开版每日共享额度</p>
      {percent !== undefined && <div className="daily-quota-meter">
        <div className="daily-quota-meter-row">
          <span>今日剩余</span>
          <strong>{percent}%</strong>
        </div>
        <div className="daily-quota-bar" aria-hidden="true">
          <span style={{ width: `${percent}%` }} />
        </div>
      </div>}
      <p className="daily-quota-note">{note}</p>
    </div>
  </div>;
}
