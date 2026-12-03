"use client";

import { Icon } from "@/components/ui/icons";
import { useConsultationPopover } from "@/hooks/use-consultation-popover";

export function ConsultationDraftChange({ removed, added, diffId, expanded, onToggle, panelGroup }: {
  removed: number; added: number; diffId: string; expanded: boolean; onToggle: () => void; panelGroup: string;
}) {
  const { panel, preview, hoverProps } = useConsultationPopover();

  return <details className="consultation-draft-change" ref={panel} name={panelGroup} {...hoverProps}>
    <summary aria-label={`草稿改动，删除 ${removed} 字，新增 ${added} 字`}>
      <span className="consultation-diff-removed">−{removed}</span><span className="consultation-diff-added">+{added}</span>
    </summary>
    <div className="consultation-draft-change-popover" ref={preview}>
      <button type="button" className="icon-button" aria-label={expanded ? "返回正文" : "查看改动"}
        aria-controls={diffId} aria-expanded={expanded} onClick={onToggle}><Icon name="eye" size={16} /></button>
      <p>手动更改的内容会随本轮发送</p>
    </div>
  </details>;
}
