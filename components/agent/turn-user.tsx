"use client";

import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icons";

export function TurnUser({ actionsOpen, onToggleActions, children }: {
  actionsOpen?: boolean; onToggleActions?: () => void; children: ReactNode;
}) {
  return <div className="turn-user" data-actions-open={actionsOpen ? "true" : undefined}
    onPointerUp={onToggleActions && ((event) => {
      if (event.pointerType === "touch" && event.target instanceof Element && !event.target.closest(".turn-actions, .turn-edit")) {
        onToggleActions();
      }
    })}>
    {children}
  </div>;
}

export type TurnRevertProps = { enabled: boolean; hint?: string; onRevert: () => void };

export function TurnRevertButton({ enabled, hint = "撤回至此", onRevert }: TurnRevertProps) {
  return <button className="turn-revert" type="button" aria-haspopup="dialog" aria-label="撤回至此"
    aria-disabled={!enabled} aria-description={enabled ? undefined : hint} title={hint}
    onClick={enabled ? onRevert : undefined}><Icon name="undo" size={18} /></button>;
}
