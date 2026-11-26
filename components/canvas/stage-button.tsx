import { Icon } from "@/components/ui/icons";

export function StageButton({ label, staged, unchanged, disabled, submitting, className, onClick }: {
  label: string; staged: boolean; unchanged: boolean; disabled?: boolean; submitting?: boolean; className?: string; onClick?: () => void;
}) {
  return <button type={onClick ? "button" : "submit"} className={className} onClick={onClick}
    disabled={disabled || submitting || unchanged} data-staged={unchanged || undefined}>
    {submitting ? <><span className="spinner" aria-hidden="true" />发送中</>
      : <>{unchanged ? "已暂存" : staged ? "更新暂存" : label} <Icon name={unchanged ? "check" : "arrow"} size={14} /></>}
  </button>;
}
