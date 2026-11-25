import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icons";

export function TutorialNote({ step, title, children, actions, onClose, className }: {
  step?: 1 | 2 | 3;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  onClose?: () => void;
  className?: string;
}) {
  return <aside className={`tutorial-note ${className ?? ""}`} aria-label="新手教程">
    <div className="tutorial-copy" role="status" aria-atomic="true">
      <div className="tutorial-heading">
        {step && <span className="tutorial-step" aria-label={`第 ${step} 步，共 3 步`}>{step} / 3</span>}
        <strong>{title}</strong>
      </div>
      {children}
    </div>
    {onClose && <button className="icon-button tutorial-close" type="button" aria-label="关闭新手教程"
      onClick={onClose}><Icon name="close" size={16} /></button>}
    {actions && <div className="tutorial-actions">{actions}</div>}
  </aside>;
}
