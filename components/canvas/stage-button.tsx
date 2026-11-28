import { Icon } from "@/components/ui/icons";

export function StageButton({ label, staged, unchanged, remove, disabled, submitting, className, onClick, highlighted }: {
  label: string; staged: boolean; unchanged: boolean; remove?: boolean; disabled?: boolean; submitting?: boolean; className?: string; onClick?: () => void;
  highlighted?: boolean;
}) {
  return <button type={onClick ? "button" : "submit"} className={className} onClick={onClick}
    disabled={disabled || submitting || unchanged}
    data-tutorial-highlight={highlighted ? "target" : undefined}
    data-staged={unchanged || undefined}
    data-remove-staged={remove || undefined}>
    {submitting ? <><span className="spinner" aria-hidden="true" />发送中</>
      : remove ? "移除暂存"
        : <>{unchanged ? "已暂存" : staged ? "更新暂存" : label} <Icon name={unchanged ? "check" : "arrow"} size={14} /></>}
  </button>;
}
