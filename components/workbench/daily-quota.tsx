import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icons";
import { publicSearchExhausted, quotaBusy, quotaExhausted, sharedQuotaBusy, sharedQuotaExhausted,
  type DailyQuota } from "@/lib/daily-quota";

function QuotaMeter({ percent }: { percent: number }) {
  return <div className="daily-quota-meter">
    <div className="daily-quota-meter-row">
      <span>今日剩余</span>
      <strong>{percent}%</strong>
    </div>
    <div className="daily-quota-bar" aria-hidden="true">
      <span style={{ width: `${percent}%` }} />
    </div>
  </div>;
}

export function QuotaIndicator({ quota, connected, accountName, onOpen, onLogout }: {
  quota?: DailyQuota;
  connected: boolean;
  accountName?: string;
  onOpen: () => void;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const percent = quota?.remainingPercent;
  const shared = quota?.shared;
  const low = percent !== undefined && (percent <= 15 ||
    Boolean(shared && (shared.remainingPercent <= 15 || shared.searchExhausted)));
  const note = !connected ? "联网后可查看剩余额度。"
    : !quota ? "暂未取得额度，请稍后再试。"
      : quota.status === "busy" ? quotaBusy
        : quota.status === "exhausted" ? quotaExhausted
          : "每日 00:00（北京时间）恢复。";
  const sharedNote = shared?.status === "exhausted" ? sharedQuotaExhausted
    : shared?.searchExhausted ? publicSearchExhausted
      : shared?.status === "busy" ? sharedQuotaBusy : "知乎登录的访客共用，每日 00:00（北京时间）恢复。";

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  return <div className="daily-quota" ref={root}
    data-low={low || undefined}
    data-unavailable={percent === undefined || undefined}
    onKeyDown={(event) => {
      if (event.key !== "Escape" || !open) return;
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }}
    onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
    <button type="button" ref={trigger} className="daily-quota-trigger" aria-expanded={open}
      aria-haspopup="dialog" aria-controls="daily-quota-detail"
      aria-label={percent === undefined ? "账号与今日额度" : `账号与今日额度，剩余 ${percent}%`}
      onClick={() => {
        if (!open) onOpen();
        setOpen((current) => !current);
      }}>
      <Icon name="user" size={14} />
      <span className="daily-quota-label" aria-hidden="true">额度</span>
      {percent !== undefined && <span className="daily-quota-value" aria-hidden="true">{percent}%</span>}
    </button>
    <div className="daily-quota-detail" id="daily-quota-detail" role="dialog" aria-label="账号与每日额度" hidden={!open}>
      {accountName && <div className="account-quota-user">
        <span className="account-quota-avatar" aria-hidden="true"><Icon name="user" size={14} /></span>
        <div className="account-quota-identity">
          <span className="account-quota-role">当前账号</span>
          <strong className="account-quota-name" title={accountName}>{accountName}</strong>
        </div>
      </div>}
      <div className="account-quota-section">
        <p className="daily-quota-heading">账号每日额度</p>
        {percent !== undefined && <QuotaMeter percent={percent} />}
        <p className="daily-quota-note">{note}</p>
        {quota && !shared && <p className="daily-quota-note">额度独立计费，不受共享额度池限制。</p>}
      </div>
      {shared && <div className="account-quota-section">
        <p className="daily-quota-heading">公示共享额度</p>
        <QuotaMeter percent={shared.remainingPercent} />
        <p className="daily-quota-note">{sharedNote}</p>
        {(shared.status === "exhausted" || shared.searchExhausted) &&
          <a className="daily-quota-tutorial" href="/tutorial">免登录看流程</a>}
      </div>}
      <div className="account-quota-actions">
        <button type="button" className="account-quota-logout" onClick={() => {
          setOpen(false);
          onLogout();
        }}>
          <Icon name="logout" size={15} />
          <span>退出登录</span>
        </button>
      </div>
    </div>
  </div>;
}
